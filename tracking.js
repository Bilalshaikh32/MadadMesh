// Mission-scoped rider location; only a current, consented GPS fix is retained.
// Coordinates are device-reported and are never proof of physical delivery.
import {NetworkError} from './network-engine.js';
export const TRACK_LOCATION_TTL_MS=90_000;
export const TRACK_MIN_INTERVAL_MS=15_000;
const trackErr=(status,message)=>{throw new NetworkError(status,message)};
const trackActive=m=>['accepted','picked-up'].includes(m.status);
const trackShareable=m=>trackActive(m)&&m.incident?.status!=='open';
const trackRole=(s,uid)=>s.members.find(m=>m.userId===uid);
const trackTime=(n)=>new Date(n).toISOString();
const trackPublicFix=(mission,now)=> {
  const fix=mission.tracking;
  if(!trackShareable(mission)||!fix)return null;
  const captured=Date.parse(fix.capturedAt),received=Date.parse(fix.receivedAt);
  const expires=Math.min(captured,received)+TRACK_LOCATION_TTL_MS;
  if(!Number.isFinite(expires)||now>=expires||now<received)return null;
  return {lat:fix.lat,lon:fix.lon,accuracyM:fix.accuracyM,capturedAt:fix.capturedAt,receivedAt:fix.receivedAt,expiresAt:trackTime(expires)};
};
// Prune stale coordinates from the next persisted snapshot on any successful
// mutation. A scheduled/DB TTL purge is still needed for dormant workspaces.
export function trackPrune(s,now=Date.now()){
  for(const m of s.missions||[]){
    if(m.tracking&&!trackPublicFix(m,now)){
      const at=Date.parse(m.tracking.receivedAt);
      if(Number.isFinite(at)&&!m.trackingLastAt)m.trackingLastAt=m.tracking.receivedAt;
      delete m.tracking;
    }
    if(!trackActive(m))delete m.trackingLastAt;
  }
}
function trackAudit(s,member,action,reference,now){
  // Never copy GPS coordinates into the durable audit ledger.
  s.events.unshift({id:crypto.randomUUID(),time:trackTime(now),actorRole:member.role,actorMemberId:member.id,action,reference});
  if(s.events.length>500)s.events.length=500;
}
export function trackClear(s,missionId){
  const mission=s.missions.find(m=>m.id===missionId);
  if(mission){if(mission.tracking&&!mission.trackingLastAt)mission.trackingLastAt=mission.tracking.receivedAt;delete mission.tracking;if(!trackActive(mission))delete mission.trackingLastAt;}
}
export function trackAction(s,uid,action,payload={},now=Date.now()){
  const member=trackRole(s,uid);
  if(!member)trackErr(403,'Workspace access is required.');
  const mission=s.missions.find(m=>m.id===payload.missionId);
  if(!mission)trackErr(404,'Mission not found.');
  if(action==='tracking.providerConfirm'){
    if(member.role!=='provider')trackErr(403,'Only the allocated provider can attest a handoff.');
    if(!trackShareable(mission))trackErr(409,'Handoff attestation is only available during an accepted or collected mission.');
    const allocation=s.allocations.find(a=>a.id===payload.allocationId&&mission.allocationIds.includes(a.id));
    if(!allocation||allocation.providerId!==member.entityId)trackErr(403,'This stock reservation belongs to another provider.');
    if(!['accepted','picked-up'].includes(allocation.status))trackErr(409,'The reservation is no longer ready for pickup.');
    if(payload.confirmed!==true)trackErr(400,'Confirm that the physical handoff actually occurred.');
    mission.providerHandoffs??={};
    if(mission.providerHandoffs[allocation.id])trackErr(409,'Provider handoff already recorded.');
    mission.providerHandoffs[allocation.id]=trackTime(now);
    trackAudit(s,member,action,allocation.id,now);
    return {id:mission.id,allocationId:allocation.id,confirmedAt:mission.providerHandoffs[allocation.id]};
  }
  if(!['tracking.location','tracking.stop'].includes(action))trackErr(400,'Unsupported tracking action.');
  if(member.role!=='rider'||member.entityId!==mission.riderId)trackErr(403,'Only the assigned rider can share or stop mission location.');
  if(action==='tracking.stop'){
    const hadFix=!!mission.tracking;
    trackClear(s,mission.id);
    if(hadFix)trackAudit(s,member,action,mission.id,now);
    return {id:mission.id,sharing:false};
  }
  if(!trackShareable(mission))trackErr(409,'Only an accepted or collected mission can receive location updates.');
  if(payload.consent!==true)trackErr(400,'Explicit rider location-sharing consent is required.');
  const {lat,lon,accuracyM,capturedAt}=payload;
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<-90||lat>90||lon<-180||lon>180||!Number.isFinite(accuracyM)||accuracyM<0||accuracyM>2000)trackErr(400,'A valid GPS point with accuracy within 2 km is required.');
  const stamp=typeof capturedAt==='string'?Date.parse(capturedAt):NaN;
  if(!Number.isFinite(stamp)||stamp<now-60_000||stamp>now+15_000)trackErr(400,'Location must be a recent GPS fix.');
  const previous=mission.tracking;
  const lastUpdate=Date.parse(mission.trackingLastAt||previous?.receivedAt||'');
  if(Number.isFinite(lastUpdate)&&now-lastUpdate<TRACK_MIN_INTERVAL_MS)trackErr(429,'Wait before sharing the next location fix.');
  if(previous&&stamp<Date.parse(previous.capturedAt))trackErr(400,'An older location fix cannot replace a newer point.');
  mission.tracking={lat,lon,accuracyM,capturedAt:trackTime(stamp),receivedAt:trackTime(now)};
  mission.trackingLastAt=trackTime(now);
  // Record a sharing session start only, never each coordinate.
  if(!previous||now-Date.parse(previous.receivedAt)>TRACK_LOCATION_TTL_MS)trackAudit(s,member,'tracking.started',mission.id,now);
  return {id:mission.id,sharing:true,receivedAt:mission.tracking.receivedAt};
}
export function trackSummary(s,uid,now=Date.now()){
  const member=trackRole(s,uid);
  if(!member)trackErr(403,'Workspace access is required.');
  const role=member.role;
  if(role==='observer'){
    return {missions:[],aggregate:{activeMissions:s.missions.filter(trackActive).length,currentlySharing:s.missions.filter(m=>!!trackPublicFix(m,now)).length,pickedUp:s.missions.filter(m=>m.status==='picked-up').length,verifiedDelivered:s.missions.filter(m=>m.status==='delivered').length},access:'aggregate'};
  }
  const missions=[];
  for(const m of s.missions){
    const request=s.requests.find(r=>r.id===m.requestId);
    const allocations=s.allocations.filter(a=>m.allocationIds.includes(a.id));
    const related=role==='admin'||(role==='rider'&&m.riderId===member.entityId)||(role==='citizen'&&request?.requesterId===uid)||(role==='provider'&&allocations.some(a=>a.providerId===member.entityId))||(role==='sponsor'&&s.pledges.some(p=>p.missionId===m.id&&p.sponsorId===uid&&(p.status==='pledged'||(p.cancelledReason==='incident-resolved'&&m.incident?.status==='resolved'))));
    if(!related)continue;
    const providerPending=role!=='provider'||(m.status==='accepted'&&allocations.some(a=>a.providerId===member.entityId&&a.status==='accepted'&&!m.providerHandoffs?.[a.id]));
    const fix=providerPending?trackPublicFix(m,now):null,coarse=role==='sponsor';
    const handoffs=coarse?[]:allocations.filter(a=>role!=='provider'||a.providerId===member.entityId).map(a=>({allocationId:a.id,quantity:a.qty,category:a.category,providerName:s.providers.find(p=>p.id===a.providerId)?.name||'Allocated provider',confirmedAt:m.providerHandoffs?.[a.id]||null,canConfirm:role==='provider'&&trackShareable(m)&&['accepted','picked-up'].includes(a.status)&&!m.providerHandoffs?.[a.id]}));
    const incident=m.incident?{status:m.incident.status,reportedAt:m.incident.reportedAt,resolvedAt:m.incident.resolvedAt||null,reason:['admin','rider'].includes(role)?m.incident.reason:undefined,canReconcile:role==='admin'&&m.incident.status==='open',allocations:coarse||role==='citizen'?[]:allocations.filter(a=>(!m.incident.residualAllocationIds||m.incident.residualAllocationIds.includes(a.id))&&(role!=='provider'||a.providerId===member.entityId)).map(a=>({allocationId:a.id,quantity:a.qty,category:a.category,providerName:s.providers.find(p=>p.id===a.providerId)?.name||'Allocated provider',collected:m.status==='picked-up'||!!m.providerHandoffs?.[a.id]||!!m.incident.outcomes?.find(x=>x.allocationId===a.id)?.collected,returnConfirmed:m.incident.returns?.[a.id]?.quantity||0,canConfirmReturn:role==='provider'&&m.incident.status==='open'&&(m.status==='picked-up'||!!m.providerHandoffs?.[a.id])&&!m.incident.returns?.[a.id],outcome:m.incident.outcomes?.find(x=>x.allocationId===a.id)||null}))}:null;
    missions.push({incident,canIssueReceipt:['admin','citizen'].includes(role)&&request?.requesterId===uid&&!request.guestAssisted&&m.status==='picked-up'&&!m.incident,receiptVerifiedQty:m.receiptVerifiedQty||0,receiptVerifiedAt:m.receiptVerifiedAt||null,partialResolvedAt:m.partialResolvedAt||null,handoffRequired:m.handoffRequired===true,locationAuthorized:!coarse&&providerPending,canReportIncident:['admin','rider'].includes(role)&&trackActive(m)&&!m.incident,id:m.id,status:m.status,zone:request?.zone||null,category:request?.category||null,quantity:request?.quantity||null,publicHub:coarse?undefined:request?.publicHub,createdAt:m.createdAt,acceptedAt:m.acceptedAt||null,pickedUpAt:m.pickedUpAt||null,deliveredAt:m.deliveredAt||null,cancelledAt:m.cancelledAt||null,location:coarse?null:fix,sharing:coarse?undefined:!!fix,canShare:role==='rider'&&trackShareable(m),handoffs,confirmedHandoffs:allocations.filter(a=>!!m.providerHandoffs?.[a.id]).length,totalHandoffs:allocations.length});
  }
  return {missions,aggregate:null,access:role==='sponsor'?'progress':'mission'};
}
