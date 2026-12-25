// Mission-scoped rider location; only a current, consented GPS fix is retained.
// Coordinates are device-reported and are never proof of physical delivery.
import {NetworkError,liveStockFreshness,liveAllocationBelongs,liveMissionBelongs,liveMissionQuantity} from './network-engine.js';
import {pilotCommittedReady,pilotStockPickup,pilotResolveHub,pilotGuestReferenceActive} from './pilot-safeguards.js';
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
  if(['tracking.providerConfirm','tracking.providerUnsafeHandoff'].includes(action)){
    const unsafe=action==='tracking.providerUnsafeHandoff';
    if(member.role!=='provider')trackErr(403,'Only the allocated provider can attest a handoff.');
    const reassigned=!!mission.assignmentChangedAt;
    // A provider must identify the rider actually receiving custody after a
    // reassignment; a late report of transfer to a prior rider is incident-only.
    const actualRiderId=payload.actualRiderId||(!reassigned?mission.riderId:null);
    const prior=unsafe&&actualRiderId&&actualRiderId!==mission.riderId
      ?[...(mission.assignmentHistory||[])].reverse().find(h=>h.riderId===actualRiderId):null;
    if(reassigned&&!actualRiderId)trackErr(400,'Identify the rider who actually received the goods after assignment changed.');
    if(actualRiderId!==mission.riderId&&!prior)trackErr(409,'Rider assignment changed. Verify the actual receiving rider; use incident review for earlier custody.');
    if(unsafe?!(mission.status==='accepted'||(prior&&['offered','awaiting-reassignment'].includes(mission.status))):!trackShareable(mission))trackErr(409,'Handoff attestation is only available during an accepted or collected mission, or documented unsafe earlier custody.');
    const allocation=s.allocations.find(a=>a.id===payload.allocationId&&mission.allocationIds.includes(a.id));
    if(!allocation||!liveAllocationBelongs(allocation,member))trackErr(403,'This stock reservation belongs to another provider.');
    if(!['accepted','picked-up'].includes(allocation.status)||unsafe&&allocation.status!=='accepted')trackErr(409,'The reservation is no longer ready for pickup.');
    if(payload.confirmed!==true)trackErr(400,'Confirm that the physical handoff actually occurred.');
    if(unsafe&&payload.unsafeAcknowledged!==true)trackErr(400,'Explicitly acknowledge that an actual handoff occurred despite a safety or accounting issue.');
    if(mission.providerHandoffs?.[allocation.id])trackErr(409,'Provider handoff already recorded.');
    const p=s.providers.find(x=>x.id===allocation.providerId);
    if(!p)trackErr(409,'Provider stock record is missing; coordinator review required.');
    const category=allocation.category;
    const stamp=payload.physicalHandoffAt===undefined?now:typeof payload.physicalHandoffAt==='string'?Date.parse(payload.physicalHandoffAt):NaN;
    if(!Number.isFinite(stamp)||stamp>now||(!unsafe&&stamp<now-24*3600000)||(!prior&&mission.acceptedAt&&stamp<Date.parse(mission.acceptedAt)))trackErr(400,'Enter the actual recent handoff time after mission acceptance.');
    if(prior&&(payload.physicalHandoffAt===undefined||stamp<Date.parse(prior.acceptedAt||prior.offeredAt||mission.createdAt)||stamp>Date.parse(prior.recordedAt)))trackErr(400,'Enter the actual handoff time within the earlier rider assignment.');
    const alreadyCounted=payload.inventoryAlreadyCounted===true;
    if(alreadyCounted){
      const counted=Date.parse(p.stockUpdatedAt?.[category]||'');
      if(payload.physicalHandoffAt===undefined||!Number.isFinite(counted)||counted<stamp||counted>now)trackErr(409,'A physical count recorded after the handoff is required before claiming the transfer is already accounted for.');
      if(s.pilot?.enabled){const qstamp=Date.parse(p.pilotStock?.[category]?.confirmedAt||'');if(!Number.isFinite(qstamp)||qstamp<stamp||qstamp>now)trackErr(409,'Strict-pilot stock safety declaration must also postdate the physical handoff.');}
    }
    if(allocation.status==='accepted'){
      const onHand=p.stock?.[category]||0;
      // A verified recount after a physical handoff has already included this
      // allocation's removal. Check safety against remaining commitments only.
      const relevant=alreadyCounted?{...s,allocations:s.allocations.filter(a=>a.id!==allocation.id)}:s;
      const strictReady=!s.pilot?.enabled||(liveStockFreshness(p,category,now).status==='fresh'&&pilotCommittedReady(relevant,p,category,now)&&p.pilotStock?.[category]?.batchId===allocation.batchId);
      let hubReady=true;
      if(s.pilot?.enabled){const request=s.requests.find(r=>r.id===mission.requestId);try{if(!request)hubReady=false;else pilotResolveHub(s,{hubId:request.hubId,zone:request.zone})}catch(e){if(!(e instanceof NetworkError))throw e;hubReady=false}}
      const referenceReady=pilotGuestReferenceActive(s,s.requests.find(r=>r.id===mission.requestId),now);
      const scheduleReady=mission.pickupScheduleEnforced!==true||!Number.isFinite(Date.parse(mission.scheduledPickupAt))||stamp>=Date.parse(mission.scheduledPickupAt);
      if(!unsafe&&!scheduleReady)trackErr(409,'Scheduled pickup time has not arrived. Do not hand off early. If goods already changed custody, record the actual unsafe-handoff incident.');
      const normalReady=p.active&&p.approved&&strictReady&&hubReady&&referenceReady&&scheduleReady&&(alreadyCounted||onHand>=allocation.qty);
      if(!unsafe&&!normalReady)trackErr(409,'Provider or allocated stock is not eligible for normal handoff. Do not transfer unsafe goods. If physical transfer already occurred, record an unsafe-handoff incident.');
      const debit=alreadyCounted?0:unsafe?Math.min(onHand,allocation.qty):allocation.qty;
      if(unsafe){
        // Physical custody evidence must survive even when normal safety checks
        // fail. Unknown or stale safe counts must not remain matchable.
        if(p.stockUpdatedAt)delete p.stockUpdatedAt[category];
        const q=p.pilotStock?.[category];
        if(q){
          p.pilotStockHistory??={};p.pilotStockHistory[category]??=[];
          const hist=p.pilotStockHistory[category];hist.push({...q,event:'unsafe-handoff',allocationId:allocation.id,pickedUpQuantity:allocation.qty,custodyDebitQty:debit,onHand:Math.max(0,onHand-debit),recordedAt:trackTime(now)});if(hist.length>20)hist.shift();
          q.safeQuantity=0;q.confirmedAt=null;
        }
      }else if(!alreadyCounted)pilotStockPickup(s,p,category,debit,now);
      p.stock??={};p.stock[category]=onHand-debit;
      allocation.status='picked-up';
      allocation.custodyDebitedAt=trackTime(now);
      allocation.custodyDebitQty=debit;
      allocation.custodyAccounting=alreadyCounted?'already-counted':unsafe?'unsafe-handoff':'debit';
      allocation.physicalHandoffAt=trackTime(stamp);
      allocation.custodyRiderId=actualRiderId||mission.riderId;
      if(unsafe&&!alreadyCounted&&debit<allocation.qty)allocation.custodyAccountingDiscrepancy=allocation.qty-debit;
      if(s.pilot?.enabled){
        const q=p.pilotStock?.[category];
        allocation.custodySafety={batchId:allocation.batchId||null,expiryAt:q?.expiryAt||null,providerVerificationExpiresAt:p.pilotVerification?.expiresAt||null,checkedAt:trackTime(now),normalEligible:normalReady&&!unsafe};
      }
    }
    // Legacy aggregate pickups may receive a late provider attestation, but the
    // prior pickup already accounted for stock; do not debit that record twice.
    mission.providerHandoffs??={};
    mission.providerHandoffs[allocation.id]=trackTime(stamp);
    if(unsafe){
      mission.incident??={status:'open',reason:'unsafe-handoff',reportedAt:trackTime(now),returns:{}};
      mission.incident.unsafeHandoffs??={};
      mission.incident.unsafeHandoffs[allocation.id]={recordedAt:trackTime(now),physicalHandoffAt:trackTime(stamp),actualRiderId:actualRiderId||mission.riderId};
      mission.code=null;trackClear(s,mission.id);
    }
    trackAudit(s,member,action,allocation.id,now);
    return {id:mission.id,allocationId:allocation.id,confirmedAt:mission.providerHandoffs[allocation.id],custodyRecorded:allocation.status==='picked-up',...(unsafe?{status:'incident-open',stockRecountRequired:true}:{})};
  }
  if(!['tracking.location','tracking.stop'].includes(action))trackErr(400,'Unsupported tracking action.');
  if(!liveMissionBelongs(mission,member))trackErr(403,'Only the assigned rider can share or stop mission location.');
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
    const related=role==='admin'||liveMissionBelongs(m,member)||(role==='citizen'&&request?.requesterId===uid)||(role==='provider'&&allocations.some(a=>liveAllocationBelongs(a,member)))||(role==='sponsor'&&s.pledges.some(p=>p.missionId===m.id&&p.sponsorId===uid&&(p.status==='pledged'||(p.cancelledReason==='incident-resolved'&&m.incident?.status==='resolved'))));
    if(!related)continue;
    const providerPending=role!=='provider'||(m.status==='accepted'&&allocations.some(a=>liveAllocationBelongs(a,member)&&a.status==='accepted'&&!m.providerHandoffs?.[a.id]));
    const fix=providerPending?trackPublicFix(m,now):null,coarse=role==='sponsor';
    const handoffs=coarse?[]:allocations.filter(a=>role!=='provider'||liveAllocationBelongs(a,member)).map(a=>({allocationId:a.id,quantity:a.qty,category:a.category,providerName:s.providers.find(p=>p.id===a.providerId)?.name||'Allocated provider',confirmedAt:m.providerHandoffs?.[a.id]||null,custodyRecorded:!!a.custodyDebitedAt||a.status==='picked-up'||a.status==='delivered',canConfirmUnsafe:role==='provider'&&(m.status==='accepted'||(['offered','awaiting-reassignment'].includes(m.status)&&!!m.assignmentHistory?.some(h=>h.riderId)))&&a.status==='accepted'&&!m.providerHandoffs?.[a.id],canConfirm:role==='provider'&&trackShareable(m)&&(!(m.pickupScheduleEnforced===true)||Date.parse(m.scheduledPickupAt)<=now)&&['accepted','picked-up'].includes(a.status)&&!m.providerHandoffs?.[a.id]}));
    const incident=m.incident?{status:m.incident.status,reportedAt:m.incident.reportedAt,resolvedAt:m.incident.resolvedAt||null,reason:['admin','rider'].includes(role)?m.incident.reason:undefined,canReconcile:role==='admin'&&m.incident.status==='open',allocations:coarse||role==='citizen'?[]:allocations.filter(a=>(!m.incident.residualAllocationIds||m.incident.residualAllocationIds.includes(a.id))&&(role!=='provider'||liveAllocationBelongs(a,member))).map(a=>({allocationId:a.id,quantity:a.qty,category:a.category,providerName:s.providers.find(p=>p.id===a.providerId)?.name||'Allocated provider',collected:m.status==='picked-up'||!!m.providerHandoffs?.[a.id]||!!m.incident.outcomes?.find(x=>x.allocationId===a.id)?.collected,returnConfirmed:m.incident.returns?.[a.id]?.quantity||0,canConfirmReturn:role==='provider'&&m.incident.status==='open'&&(m.status==='picked-up'||!!m.providerHandoffs?.[a.id])&&!m.incident.returns?.[a.id],outcome:m.incident.outcomes?.find(x=>x.allocationId===a.id)||null}))}:null;
    const currentRider=s.riders.find(r=>r.id===m.riderId);
    const riderChoices=role==='provider'?[...(currentRider?[{id:currentRider.id,name:currentRider.name,current:true}]:[]),...(m.assignmentHistory||[]).filter(h=>h.riderId&&h.riderId!==m.riderId).filter((h,i,all)=>all.findIndex(x=>x.riderId===h.riderId)===i).map(h=>({id:h.riderId,name:s.riders.find(r=>r.id===h.riderId)?.name||'Prior assigned rider',current:false}))]:undefined;
    missions.push({incident,assignedRider:role==='provider'&&currentRider?{id:currentRider.id,name:currentRider.name}:undefined,riderChoices,assignmentChanged:!!m.assignmentChangedAt,scheduledPickupAt:m.scheduledPickupAt||null,pickupScheduleEnforced:m.pickupScheduleEnforced===true,canIssueReceipt:['admin','citizen'].includes(role)&&request?.requesterId===uid&&!request.guestAssisted&&m.status==='picked-up'&&!m.incident,receiptVerifiedQty:m.receiptVerifiedQty||0,receiptVerifiedAt:m.receiptVerifiedAt||null,partialResolvedAt:m.partialResolvedAt||null,handoffRequired:m.handoffRequired===true,locationAuthorized:!coarse&&providerPending,canReportIncident:['admin','rider'].includes(role)&&trackActive(m)&&!m.incident,id:m.id,status:m.status,zone:request?.zone||null,category:request?.category||null,quantity:liveMissionQuantity(s,m)||null,publicHub:coarse?undefined:request?.publicHub,createdAt:m.createdAt,acceptedAt:m.acceptedAt||null,pickedUpAt:m.pickedUpAt||null,deliveredAt:m.deliveredAt||null,cancelledAt:m.cancelledAt||null,location:coarse?null:fix,sharing:coarse?undefined:!!fix,canShare:role==='rider'&&trackShareable(m),handoffs,confirmedHandoffs:allocations.filter(a=>!!m.providerHandoffs?.[a.id]).length,totalHandoffs:allocations.length});
  }
  return {missions,aggregate:null,access:role==='sponsor'?'progress':'mission'};
}
