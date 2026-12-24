// Mission-scoped rider location; only a current, consented GPS fix is retained.
// Coordinates are device-reported and are never proof of physical delivery.
import {NetworkError} from './network-engine.js';
export const TRACK_LOCATION_TTL_MS=90_000;
export const TRACK_MIN_INTERVAL_MS=15_000;
const trackErr=(status,message)=>{throw new NetworkError(status,message)};
const trackActive=m=>['accepted','picked-up'].includes(m.status);
const trackRole=(s,uid)=>s.members.find(m=>m.userId===uid);
const trackTime=(n)=>new Date(n).toISOString();
const trackPublicFix=(mission,now)=> {
  const fix=mission.tracking;
  if(!trackActive(mission)||!fix||!Number.isFinite(Date.parse(fix.receivedAt))||now-Date.parse(fix.receivedAt)>TRACK_LOCATION_TTL_MS||now<Date.parse(fix.receivedAt))return null;
  return {lat:fix.lat,lon:fix.lon,accuracyM:fix.accuracyM,capturedAt:fix.capturedAt,receivedAt:fix.receivedAt,expiresAt:trackTime(Date.parse(fix.receivedAt)+TRACK_LOCATION_TTL_MS)};
};
function trackAudit(s,member,action,reference,now){
  // Never copy GPS coordinates into the durable audit ledger.
  s.events.unshift({id:crypto.randomUUID(),time:trackTime(now),actorRole:member.role,actorMemberId:member.id,action,reference});
  if(s.events.length>500)s.events.length=500;
}
export function trackClear(s,missionId){
  const mission=s.missions.find(m=>m.id===missionId);
  if(mission)delete mission.tracking;
}
export function trackAction(s,uid,action,payload={},now=Date.now()){
  const member=trackRole(s,uid);
  if(!member)trackErr(403,'Workspace access is required.');
  const mission=s.missions.find(m=>m.id===payload.missionId);
  if(!mission)trackErr(404,'Mission not found.');
  if(action==='tracking.providerConfirm'){
    if(member.role!=='provider')trackErr(403,'Only the allocated provider can attest a handoff.');
    if(!trackActive(mission))trackErr(409,'Handoff attestation is only available during an accepted or collected mission.');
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
  if(!trackActive(mission))trackErr(409,'Only an accepted or collected mission can receive location updates.');
  if(payload.consent!==true)trackErr(400,'Explicit rider location-sharing consent is required.');
  const {lat,lon,accuracyM,capturedAt}=payload;
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<-90||lat>90||lon<-180||lon>180||!Number.isFinite(accuracyM)||accuracyM<0||accuracyM>2000)trackErr(400,'A valid GPS point with accuracy within 2 km is required.');
  const stamp=typeof capturedAt==='string'?Date.parse(capturedAt):NaN;
  if(!Number.isFinite(stamp)||stamp<now-60_000||stamp>now+15_000)trackErr(400,'Location must be a recent GPS fix.');
  const previous=mission.tracking;
  if(previous&&now-Date.parse(previous.receivedAt)<TRACK_MIN_INTERVAL_MS)trackErr(429,'Wait before sharing the next location fix.');
  if(previous&&stamp<Date.parse(previous.capturedAt))trackErr(400,'An older location fix cannot replace a newer point.');
  mission.tracking={lat,lon,accuracyM,capturedAt:trackTime(stamp),receivedAt:trackTime(now)};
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
    const related=role==='admin'||(role==='rider'&&m.riderId===member.entityId)||(role==='citizen'&&request?.requesterId===uid)||(role==='provider'&&allocations.some(a=>a.providerId===member.entityId))||(role==='sponsor'&&s.pledges.some(p=>p.missionId===m.id&&p.sponsorId===uid&&p.status==='pledged'));
    if(!related)continue;
    const fix=trackPublicFix(m,now),coarse=role==='sponsor';
    const handoffs=coarse?[]:allocations.filter(a=>role!=='provider'||a.providerId===member.entityId).map(a=>({allocationId:a.id,quantity:a.qty,category:a.category,providerName:s.providers.find(p=>p.id===a.providerId)?.name||'Allocated provider',confirmedAt:m.providerHandoffs?.[a.id]||null,canConfirm:role==='provider'&&trackActive(m)&&['accepted','picked-up'].includes(a.status)&&!m.providerHandoffs?.[a.id]}));
    missions.push({id:m.id,status:m.status,zone:request?.zone||null,category:request?.category||null,quantity:request?.quantity||null,publicHub:coarse?undefined:request?.publicHub,createdAt:m.createdAt,acceptedAt:m.acceptedAt||null,pickedUpAt:m.pickedUpAt||null,deliveredAt:m.deliveredAt||null,cancelledAt:m.cancelledAt||null,location:coarse?null:fix,sharing:coarse?undefined:!!fix,canShare:role==='rider'&&trackActive(m),handoffs,confirmedHandoffs:allocations.filter(a=>!!m.providerHandoffs?.[a.id]).length,totalHandoffs:allocations.length});
  }
  return {missions,aggregate:null,access:role==='sponsor'?'progress':'mission'};
}
