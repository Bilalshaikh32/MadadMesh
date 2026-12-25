// Mission safety policy. No incident resolution is a verified delivery.
import {NetworkError,liveMissionBelongs,liveAllocationBelongs} from './network-engine.js';
import {trackClear} from './tracking.js';
export const MISSION_OTP_COOLDOWN_MS=60_000;
export const MISSION_OTP_ATTEMPT_LIMIT=10;
export const MISSION_OTP_ISSUE_LIMIT=5;
export const MISSION_INCIDENT_REASONS=['recipient-unavailable','rider-unavailable','unsafe-handoff','goods-damaged-or-lost','handoff-dispute','other'];
const missionSafetyError=(status,message)=>{throw new NetworkError(status,message);};
const missionSafetyNow=()=>new Date().toISOString();
const missionSafetyAudit=(s,member,action,reference)=>{s.events.unshift({id:crypto.randomUUID(),time:missionSafetyNow(),actorRole:member.role,actorMemberId:member.id,action,reference});if(s.events.length>500)s.events.length=500;};
const missionSafetyCollected=(mission,allocation)=>mission.status==='picked-up'||!!mission.providerHandoffs?.[allocation.id];

export function missionAssertNoIncident(mission){
  if(mission.incident?.status==='open')missionSafetyError(409,'Resolve the open delivery incident before proceeding.');
}
export function missionAssertCancelable(mission){
  missionAssertNoIncident(mission);
  if(Object.keys(mission.providerHandoffs||{}).length)missionSafetyError(409,'Provider handoff already recorded. Report and reconcile a delivery incident before releasing stock.');
}
export function missionAssertPickup(mission){
  missionAssertNoIncident(mission);
  // New missions require actual provider confirmation; older persisted missions
  // have no such flag and must not acquire fabricated attestations.
  if(mission.handoffRequired===true&&!mission.allocationIds.every(id=>!!mission.providerHandoffs?.[id]))missionSafetyError(409,'Every allocated provider must confirm its physical handoff before pickup.');
}
export function missionAssertOtpIssue(mission,now=Date.now()){
  missionAssertNoIncident(mission);
  if((mission.otpAttemptsTotal||0)>=MISSION_OTP_ATTEMPT_LIMIT||(mission.otpIssuesTotal||0)>=MISSION_OTP_ISSUE_LIMIT)missionSafetyError(409,'Receipt verification limit reached. Report a delivery incident; do not mark delivery complete without verified receipt.');
  const last=Date.parse(mission.otpLastIssuedAt||'');
  if(Number.isFinite(last)&&now-last<MISSION_OTP_COOLDOWN_MS)missionSafetyError(429,'Wait 60 seconds before requesting another receipt code.');
}
export function missionRecordOtpIssue(mission,now=Date.now()){
  mission.otpIssuesTotal=(mission.otpIssuesTotal||0)+1;
  mission.otpLastIssuedAt=new Date(now).toISOString();
}
export function missionAssertOtpAttempt(mission){
  missionAssertNoIncident(mission);
  if((mission.otpAttemptsTotal||0)>=MISSION_OTP_ATTEMPT_LIMIT)missionSafetyError(409,'Mission receipt verification attempt limit reached. Report a delivery incident.');
}
export function missionRecordOtpAttempt(mission){
  mission.otpAttemptsTotal=(mission.otpAttemptsTotal||0)+1;
}
export function missionSafetyAction(s,uid,action,payload={}){
  const member=s.members.find(m=>m.userId===uid);
  if(!member)missionSafetyError(403,'Workspace membership required.');
  const mission=s.missions.find(m=>m.id===payload.missionId);
  if(!mission)missionSafetyError(404,'Mission not found.');
  const admin=member.role==='admin';
  const assignedRider=liveMissionBelongs(mission,member);
  const incidentIds=mission.incident?.residualAllocationIds||mission.allocationIds;
  const allocations=incidentIds.map(id=>s.allocations.find(a=>a.id===id));
  if(allocations.some(a=>!a))missionSafetyError(409,'Mission stock records require review.');
  if(action==='mission.incident'){
    if(!admin&&!assignedRider)missionSafetyError(403,'Only coordinator or assigned rider can report a delivery incident.');
    if(!['accepted','picked-up'].includes(mission.status))missionSafetyError(409,'Only accepted or collected missions can enter incident review.');
    if(mission.incident)missionSafetyError(409,'An incident already exists for this mission.');
    if(!MISSION_INCIDENT_REASONS.includes(payload.reason))missionSafetyError(400,'Choose a supported delivery incident reason.');
    mission.incident={status:'open',reason:payload.reason,reportedAt:missionSafetyNow(),returns:{}};
    delete mission.code;trackClear(s,mission.id);
    missionSafetyAudit(s,member,action,mission.id);return {id:mission.id,status:'incident-open'};
  }
  if(action==='mission.confirmReturn'){
    if(member.role!=='provider')missionSafetyError(403,'Only the original allocated provider can attest a physical return.');
    if(mission.incident?.status!=='open')missionSafetyError(409,'No open incident to reconcile.');
    const a=allocations.find(a=>a.id===payload.allocationId&&liveAllocationBelongs(a,member));
    if(!a||!missionSafetyCollected(mission,a))missionSafetyError(403,'No collected allocation belongs to this provider.');
    if(payload.confirmed!==true||!Number.isInteger(payload.quantity)||payload.quantity<1||payload.quantity>a.qty)missionSafetyError(400,'Confirm the actual physical quantity returned (1–allocated quantity).');
    if(mission.incident.returns[a.id])missionSafetyError(409,'A provider return is already recorded. Resolve discrepancies with the coordinator.');
    mission.incident.returns[a.id]={quantity:payload.quantity,confirmedAt:missionSafetyNow()};
    missionSafetyAudit(s,member,action,a.id);return {id:mission.id,allocationId:a.id,quantity:payload.quantity};
  }
  if(action==='mission.reconcile'){
    if(!admin)missionSafetyError(403,'Only the coordinator can reconcile an incident.');
    if(mission.incident?.status!=='open'||(!['accepted','picked-up'].includes(mission.status)&&!(['offered','awaiting-reassignment'].includes(mission.status)&&Object.keys(mission.incident.unsafeHandoffs||{}).length)))missionSafetyError(409,'No active incident to resolve.');
    if(payload.confirmed!==true||!Array.isArray(payload.outcomes)||payload.outcomes.length!==allocations.length)missionSafetyError(400,'Explicitly confirm an outcome for every allocated quantity.');
    const seen=new Set(),adjust=new Map(),outcomes=[];
    for(const entry of payload.outcomes){
      if(!entry||typeof entry!=='object'||seen.has(entry.allocationId))missionSafetyError(400,'Allocation outcomes must be unique.');
      const a=allocations.find(a=>a.id===entry.allocationId);
      if(!a)missionSafetyError(400,'Outcome refers to an unknown allocation.');
      seen.add(a.id);
      const {returned,lost}=entry,physicallyCollected=missionSafetyCollected(mission,a),expected=physicallyCollected?a.qty:0;
      if(!Number.isInteger(returned)||!Number.isInteger(lost)||returned<0||lost<0||returned+lost!==expected)missionSafetyError(400,'Returned and lost quantities must exactly reconcile the collected amount.');
      const attested=mission.incident.returns[a.id]?.quantity||0;
      if(returned!==attested)missionSafetyError(409,'Return must exactly match the original provider’s physical return confirmation.');
      {
        const provider=s.providers.find(p=>p.id===a.providerId);
        if(!provider)missionSafetyError(409,'Provider record is missing; manual inventory review required.');
        const key=provider.id+'|'+a.category,group=adjust.get(key)||{provider,category:a.category,qty:0};
        if(physicallyCollected&&mission.status==='accepted'&&!a.custodyDebitedAt&&a.status!=='picked-up')group.qty+=a.qty;
        adjust.set(key,group);
      }
      outcomes.push({allocationId:a.id,returned,lost,collected:expected});
    }
    // Preflight before changing inventory. Never restore a returned count
    // automatically: a provider may already have included it in a physical count.
    for(const x of adjust.values())if((x.provider.stock[x.category]||0)<x.qty)missionSafetyError(409,'Stock count changed unexpectedly; review actual inventory before reconciliation.');
    for(const x of adjust.values()){
      if(x.qty)x.provider.stock[x.category]-=x.qty;
      if(x.provider.stockUpdatedAt)delete x.provider.stockUpdatedAt[x.category];
    }
    for(const a of allocations){a.status='cancelled';a.incidentResolvedAt=missionSafetyNow();}
    mission.incident={...mission.incident,status:'resolved',resolvedAt:missionSafetyNow(),outcomes};
    if(mission.receiptVerifiedQty>0){mission.status='partially-delivered';mission.partialResolvedAt=missionSafetyNow();}else{mission.status='cancelled';mission.cancelledAt=missionSafetyNow();}delete mission.code;trackClear(s,mission.id);
    const request=s.requests.find(r=>r.id===mission.requestId);
    if(request)request.status='open';
    for(const p of s.pledges.filter(p=>p.missionId===mission.id&&p.status==='pledged')){p.status='cancelled';p.cancelledAt=missionSafetyNow();p.cancelledReason='incident-resolved';if((mission.receiptVerifiedQty||0)>0){p.disposition='partial-receipt-review';p.partialReceiptQty=mission.receiptVerifiedQty;}}
    missionSafetyAudit(s,member,action,mission.id);return {id:mission.id,status:'incident-resolved',stockRecountRequired:adjust.size>0};
  }
  missionSafetyError(400,'Unsupported mission safety action.');
}
