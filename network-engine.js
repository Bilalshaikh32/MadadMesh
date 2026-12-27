import {normalizedCapacity} from './storage/active-capacity.js';
// Live network domain: empty start, no sample organizations, no simulated payments.
import {requestPolicyFor,requestIsApproved,requestLimitViolation} from './request-policy.js';
import {ZONES,distance} from './geography.js';
import {redactPrivateDetails} from './intake.js';
import {onboardingAdmin,onboardingReview} from './onboarding.js';
import {donationAdmin,donationReview,donationPrune} from './donations.js';
import {trackAction,trackSummary,trackPrune,trackClear} from './tracking.js';
import {partialReceiptPlan,partialReceiptBinding,partialApplyReceipt} from './partial-delivery.js';
import {missionAssertNoIncident,missionAssertCancelable,missionAssertPickup,missionAssertOtpIssue,missionRecordOtpIssue,missionAssertOtpAttempt,missionRecordOtpAttempt,missionSafetyAction} from './mission-safety.js';
import {approvalOutboxAdmin,approvalOutboxRetry} from './approval-outbox.js';
import {pilotAction,pilotResolveHub,pilotProviderEligible,pilotStockEligible,pilotCommittedReady,pilotStockChange,pilotStockPickup,pilotView,pilotGuestIntake,pilotAllocationBatch,pilotAssertRequestHub,pilotAssertGuestReference,pilotGuestReferenceActive} from './pilot-safeguards.js';
export const LIVE_CATEGORIES=['ration packs','bottled water','hygiene kits','blankets','school kits'];
export const LIVE_ROLES=['admin','citizen','provider','rider','sponsor','observer'];
export class NetworkError extends Error{constructor(status,message){super(message);this.status=status;}}
const liveErr=(status,message)=>{throw new NetworkError(status,message)};
const liveId=()=>crypto.randomUUID();
const liveNow=()=>new Date().toISOString();
const liveHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const liveSecret=()=>liveHex(crypto.getRandomValues(new Uint8Array(16)));
async function liveHash(text){return liveHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))))}
function liveString(value,max,label){if(typeof value!=='string'||!value.trim()||value.trim().length>max)liveErr(400,`Enter ${label} (1–${max} characters).`);return redactPrivateDetails(value.trim());}
function liveQty(value,max=1000,min=1){if(!Number.isInteger(value)||value<min||value>max)liveErr(400,`Enter an integer between ${min} and ${max}.`);return value;}
function liveZone(value){if(!ZONES.includes(value))liveErr(400,'Choose a supported Karachi neighborhood.');return value;}
function liveCategory(value){if(!LIVE_CATEGORIES.includes(value))liveErr(400,'Choose a supported essential item.');return value;}
const liveFind=(arr,id,label)=>{const x=arr.find(v=>v.id===id);if(!x)liveErr(404,`${label} not found.`);return x;};
const liveMember=(s,uid)=>s.members.find(m=>m.userId===uid);
function liveRequire(s,uid,roles){const m=liveMember(s,uid);if(!m||!roles.includes(m.role))liveErr(403,'This role cannot perform the action.');return m;}
function liveAudit(s,m,action,reference){s.events.unshift({id:liveId(),time:liveNow(),actorRole:m.role,actorMemberId:m.id,action,reference});if(s.events.length>500)s.events.length=500;}
function liveCapacity(list,max,label){if(list.length>=max)liveErr(409,`${label} capacity reached for this pilot workspace.`);}
const liveMissionTerminal=m=>['cancelled','delivered','partially-delivered'].includes(m.status);
// A participant's entity may never be silently transferred. New records also
// carry the membership id, so historical visibility survives entity retirement.
export function liveAllocationBelongs(a,m){return m.role==='provider'&&a.providerId===m.entityId&&(!a.providerMemberId||a.providerMemberId===m.id);}
export function liveMissionBelongs(x,m){return m.role==='rider'&&x.riderId===m.entityId&&(!x.riderMemberId||x.riderMemberId===m.id);}
function liveAssertFreshEntity(s,role,id){
 const entity=liveFind(role==='provider'?s.providers:s.riders,id,role==='provider'?'Provider':'Rider');
 if(entity.retiredAt||!entity.active)liveErr(409,'This participant record is retired. Register a new participant record for the new representative.');
 if(s.members.some(m=>m.entityId===id))liveErr(409,'This participant already has a member account.');
 const used=role==='provider'
  ?s.allocations.some(a=>a.providerId===id)||!!entity.pilotVerification||!!entity.pilotVerificationHistory?.length||!!Object.keys(entity.pilotStockHistory||{}).length||!!Object.keys(entity.stockUpdatedAt||{}).length||!!Object.keys(entity.stock||{}).length
  :s.missions.some(x=>x.riderId===id||x.assignmentHistory?.some(h=>h.riderId===id));
 // Old unbound records may have lost the old membership before retirement was
 // implemented. Conservatively require a new record instead of guessing.
 if(used||entity.lastMemberId)liveErr(409,'A historical participant record cannot be reassigned. Create a new record and review the new representative.');
 return entity;
}

const liveReserved=a=>['reserved','accepted'].includes(a.status);
const liveActive=a=>a.status!=='declined'&&a.status!=='cancelled';
export function liveAvailable(s,pid,category){const p=s.providers.find(x=>x.id===pid);return Math.max(0,(p?.stock[category]||0)-s.allocations.filter(a=>a.providerId===pid&&a.category===category&&liveReserved(a)).reduce((n,a)=>n+a.qty,0));}
// Stock records are participant-reported. A 24-hour pilot freshness window is
// an operational policy, not independent verification of product quality.
export const LIVE_STOCK_FRESH_HOURS=24;
export const LIVE_DEADLINE_SOON_HOURS=2;
export function liveStockFreshness(p,category,now=Date.now()){
 const reported=Object.hasOwn(p.stock||{},category);
 const lastConfirmedAt=p.stockUpdatedAt?.[category]||null,at=Date.parse(lastConfirmedAt||'');
 const state=!reported?'unreported':!Number.isFinite(at)||at>now?'unknown':now-at>LIVE_STOCK_FRESH_HOURS*3600000?'stale':'fresh';
 return {status:state,lastConfirmedAt:Number.isFinite(at)&&at<=now?new Date(at).toISOString():null};
}
function livePilotCommittedReady(s,p,category,now=Date.now()){return !s.pilot?.enabled||((p.approved&&p.active)&&liveStockFreshness(p,category,now).status==='fresh'&&pilotCommittedReady(s,p,category,now));}
function liveEligibleProvider(s,p,now=Date.now()){return p.active&&p.approved&&pilotProviderEligible(s,p,now)&&s.members.some(m=>m.role==='provider'&&m.entityId===p.id);}
export function liveFreshAvailable(s,p,category,now=Date.now()){if(!liveEligibleProvider(s,p,now)||liveStockFreshness(p,category,now).status!=='fresh')return 0;const base=liveAvailable(s,p.id,category),safe=pilotStockEligible(s,p,category,now);return safe===null?base:Math.min(base,safe)}
export function liveDeadline(r,now=Date.now()){
 if(['delivered','cancelled'].includes(r.status))return 'closed';
 const at=Date.parse(r.neededBy||'');
 if(!Number.isFinite(at))return 'not-set';
 return at<=now?'overdue':at-now<=LIVE_DEADLINE_SOON_HOURS*3600000?'due-soon':'scheduled';
}
export function liveAllocated(s,rid){return s.allocations.filter(a=>a.requestId===rid&&liveActive(a)).reduce((n,a)=>n+a.qty,0)}
function liveDelivered(s,rid){return s.allocations.filter(a=>a.requestId===rid&&a.status==='delivered').reduce((n,a)=>n+a.qty,0)}
export function newLiveWorkspace(name,uid){if(typeof uid!=='string'||!uid)liveErr(401,'Sign in first.');return {schema:1,id:liveId(),name:liveString(name,80,'workspace name'),createdAt:liveNow(),members:[{id:liveId(),userId:uid,role:'admin',entityId:null}],providers:[],riders:[],requests:[],allocations:[],missions:[],pledges:[],invites:[],events:[],commands:[]};}
export function liveIsMember(s,uid){return !!liveMember(s,uid)}
export function liveWorkspaceSummary(s,uid){const m=liveMember(s,uid);if(!m)return null;return {id:s.id,name:s.name,role:m.role,entityId:m.entityId,createdAt:s.createdAt};}
function liveMatch(s,r,m,matchNow=Date.now()){if(!requestIsApproved(r))liveErr(409,'Coordinator approval is required before stock can be reserved.');if(r.status!=='open')liveErr(409,'Only open requests can be matched.');pilotAssertRequestHub(s,r);pilotAssertGuestReference(s,r);let left=r.quantity-liveAllocated(s,r.id);const rejected=new Set(s.allocations.filter(a=>a.requestId===r.id&&(a.status==='declined'||a.excludeFromRematch===true)).map(a=>a.providerId));const eligible=s.providers.filter(p=>!rejected.has(p.id)&&liveFreshAvailable(s,p,r.category,matchNow)>0).sort((a,b)=>distance(a.zone,r.zone)-distance(b.zone,r.zone)||a.id.localeCompare(b.id));const made=[];for(const p of eligible){if(left<=0)break;const qty=Math.min(left,liveFreshAvailable(s,p,r.category,matchNow));if(qty<=0)continue;const a={id:liveId(),requestId:r.id,providerId:p.id,providerMemberId:s.members.find(x=>x.role==='provider'&&x.entityId===p.id)?.id,category:r.category,qty,status:'reserved',createdAt:new Date(matchNow).toISOString(),respondBy:liveSlaDeadline(s,'provider',matchNow),...(s.pilot?.enabled?{batchId:pilotAllocationBatch(s,p,r.category)}:{})};s.allocations.push(a);made.push(a.id);left-=qty;liveAudit(s,m,'stock.reserved',a.id)}return {allocationIds:made,remaining:left,freshStockRequired:true};}
// Recovery changes only commitments that never entered physical custody. A mission
// with any actual collection (including legacy attestations) must use incident handling.
function liveRecoveryMission(s,rid){return s.missions.find(x=>x.requestId===rid&&!liveMissionTerminal(x))}
function liveRecoveryCanReleaseMission(s,mission){
 return !mission||(['offered','accepted','awaiting-reassignment'].includes(mission.status)&&mission.incident?.status!=='open'&&!Object.keys(mission.providerHandoffs||{}).length&&!mission.allocationIds.some(id=>s.allocations.some(a=>a.id===id&&(['picked-up','delivered'].includes(a.status)||a.custodyDebitedAt))));
}
// SLA deadlines are immutable per offer. Legacy offers without a recorded
// deadline require review rather than retroactive automatic release.
const LIVE_SLA_DEFAULTS={providerMinutes:30,riderMinutes:10};
function liveSlaPolicy(s){return {...LIVE_SLA_DEFAULTS,...s.slaPolicy}}
function liveSlaDeadline(s,kind,now=Date.now()){return new Date(now+liveSlaPolicy(s)[kind+'Minutes']*60000).toISOString()}
function liveSlaStatus(record,active,now=Date.now()){
 if(!active)return 'closed';
 const at=Date.parse(record.respondBy||'');
 return !Number.isFinite(at)?'review-required':at<=now?'overdue':'pending';
}
function liveSlaAssert(record,now=Date.now()){
 if(liveSlaStatus(record,true,now)==='overdue')liveErr(409,'Response deadline passed. Ask the coordinator to refresh or review the overdue offer.');
}
function liveSlaCanExpireAllocation(s,a){
 return a.status==='reserved'&&!a.custodyDebitedAt&&s.requests.some(r=>r.id===a.requestId&&r.status==='open')&&!liveRecoveryMission(s,a.requestId);
}
function liveSlaCanExpireMission(s,m){
 return m.status==='offered'&&!m.acceptedAt&&m.handoffRequired===true&&!m.incident&&!m.pickedUpAt&&!m.deliveredAt&&Array.isArray(m.allocationIds)&&m.allocationIds.length>0&&liveRecoveryCanReleaseMission(s,m)&&m.allocationIds.every(id=>s.allocations.some(a=>a.id===id&&a.status==='accepted'&&!a.custodyDebitedAt));
}
export function liveSweepSla(s,now=Date.now(),actor={id:null,role:'system'}){
 const stamp=new Date(now).toISOString(),requests=new Set();let reservationsExpired=0,offersExpired=0,rematched=0;
 for(const a of s.allocations){
  if(liveSlaStatus(a,a.status==='reserved',now)!=='overdue'||!liveSlaCanExpireAllocation(s,a))continue;
  a.status='cancelled';a.expiredAt=stamp;a.releaseReason='response-timeout';a.releasedAt=stamp;a.excludeFromRematch=true;
  requests.add(a.requestId);reservationsExpired++;liveAudit(s,actor,'allocation.response_timeout',a.id);
 }
 // Rematch only after all expired holds have been released. Never return the
 // same request to a provider that timed out, and never fabricate availability.
 for(const id of requests){
  const r=s.requests.find(r=>r.id===id);
  try{rematched+=liveMatch(s,r,actor,now).allocationIds.length}catch(e){if(!(e instanceof NetworkError)||e.status!==409)throw e;}
 }
 for(const mission of s.missions){
  if(liveSlaStatus(mission,mission.status==='offered',now)!=='overdue'||!liveSlaCanExpireMission(s,mission))continue;
  liveAssignmentRecord(mission,actor,'response-timeout',stamp);
  mission.riderId=null;mission.riderMemberId=null;mission.status='awaiting-reassignment';mission.offerExpiredAt=stamp;mission.assignmentChangedAt=stamp;mission.code=null;
  trackClear(s,mission.id);delete mission.trackingLastAt;offersExpired++;
  liveAudit(s,actor,'mission.response_timeout',mission.id);
 }
 return {reservationsExpired,offersExpired,rematched};
}
function liveRecoveryCancelMission(s,mission,m,reason,now){
 if(!mission)return;
 if(!liveRecoveryCanReleaseMission(s,mission))liveErr(409,'Physical custody or incident exists; reconcile through the incident workflow.');
 mission.status='cancelled';mission.cancelledAt=now;mission.cancelledReason=reason;trackClear(s,mission.id);
 for(const p of s.pledges.filter(p=>p.missionId===mission.id&&p.status==='pledged')){p.status='cancelled';p.cancelledAt=now;p.cancelledReason=reason;}
 const r=liveFind(s.requests,mission.requestId,'Request');r.status='open';liveAudit(s,m,'mission.cancelled_for_recovery',mission.id);
}
function liveRecoveryRelease(s,a,m,reason,now,confirmedNoPhysicalHandoff=false){
 if(!liveReserved(a)||a.custodyDebitedAt)liveErr(409,'Only an uncollected reservation can be released.');
 const mission=liveRecoveryMission(s,a.requestId);
 if(mission&&m.role!=='admin')liveErr(403,'Only the coordinator can release an active dispatched reservation; report actual stock and ask for recovery.');
 if((a.status==='accepted'||mission)&&confirmedNoPhysicalHandoff!==true)liveErr(400,'Explicitly confirm no physical handoff occurred before releasing accepted or dispatched stock.');
 if(mission&&!liveRecoveryCanReleaseMission(s,mission))liveErr(409,'Physical custody or incident exists; reconcile through the incident workflow.');
 liveRecoveryCancelMission(s,mission,m,reason,now);
 a.status='cancelled';a.releasedAt=now;a.releasedByMemberId=m.id;a.releaseReason=reason;
 // Explicit withdrawal must not send the same request straight back to the
 // unavailable provider. Fresh stock reductions may be rematched after re-count.
 if(['provider-unavailable','reassign-provider','other'].includes(reason))a.excludeFromRematch=true;
 liveAudit(s,m,'allocation.released',a.id);return mission?.id||null;
}
function liveRecoveryShortage(s,p,category,capacity,m,now){
 const committed=s.allocations.filter(a=>a.providerId===p.id&&a.category===category&&liveReserved(a));
 let deficit=Math.max(0,committed.reduce((n,a)=>n+a.qty,0)-capacity);
 const releasedAllocationIds=[],cancelledMissionIds=[];
 // Release only unaccepted reservations not attached to an active mission.
 // Accepted commitments require explicit physical-custody confirmation.
 const ordered=[...committed].sort((a,b)=>(a.status==='reserved'?0:1)-(b.status==='reserved'?0:1)||(b.createdAt||'').localeCompare(a.createdAt||'')||b.id.localeCompare(a.id));
 for(const a of ordered){if(deficit<=0)break;const mission=liveRecoveryMission(s,a.requestId);if(a.status!=='reserved'||mission||a.custodyDebitedAt)continue;const mid=liveRecoveryRelease(s,a,m,'stock-shortage',now);releasedAllocationIds.push(a.id);if(mid)cancelledMissionIds.push(mid);deficit-=a.qty;}
 // Inventory remains truthful even if a partly collected mission requires incident
 // review; its uncollected reservations remain outstanding and cannot be picked up.
 const blockedAllocationIds=deficit>0?committed.filter(a=>liveReserved(a)).map(a=>a.id):[];
 return {releasedAllocationIds,cancelledMissionIds,blockedAllocationIds};
}
function liveOwnRequest(s,r,uid,m){if(m.role!=='admin'&&r.requesterId!==uid)liveErr(403,'Request belongs to another member.');}
function liveRiderMission(s,id,m){const mission=liveFind(s.missions,id,'Mission');if(!liveMissionBelongs(mission,m))liveErr(403,'Mission belongs to another rider.');return mission;}
function liveRiderAssignable(s,id,exceptMissionId=null){
 const rider=liveFind(s.riders,id,'Rider'),member=s.members.find(x=>x.role==='rider'&&x.entityId===rider.id);
 if(!rider.active||rider.retiredAt||rider.available===false||!member||s.missions.some(x=>x.id!==exceptMissionId&&x.riderId===rider.id&&!liveMissionTerminal(x)))liveErr(409,'Choose an available registered rider with an active member account and no current mission.');
 return {rider,member};
}
function liveAssignmentRecord(mission,actor,reason,now){
 mission.assignmentHistory??=[];
 mission.assignmentHistory.push({riderId:mission.riderId||null,riderMemberId:mission.riderMemberId||null,status:mission.status,acceptedAt:mission.acceptedAt||null,offeredAt:mission.offeredAt||mission.createdAt||null,recordedAt:now,recordedByMemberId:actor.id,reason});
 if(mission.assignmentHistory.length>50)mission.assignmentHistory.shift();
}
function liveAssertPreCustody(s,mission,confirmed){
 if(!['offered','accepted','awaiting-reassignment'].includes(mission.status))liveErr(409,'Only a pre-custody mission can change rider assignment.');
 if(confirmed!==true)liveErr(400,'Explicitly confirm that no goods have physically changed custody.');
 missionAssertCancelable(mission);
 if(!liveRecoveryCanReleaseMission(s,mission))liveErr(409,'Physical custody or incident exists; reconcile through incident review.');
}

function liveSixDigit(){const a=new Uint32Array(1);const limit=Math.floor(2**32/900000)*900000;do{crypto.getRandomValues(a)}while(a[0]>=limit);return String(100000+a[0]%900000)}
function liveCodePepper(pepper){if(typeof pepper!=='string'||pepper.length<24)liveErr(503,'Secure delivery verification is not configured.');return pepper;}
async function liveIssueReceipt(s,mission,m,options={},payload={}){
 if(mission.status!=='picked-up')liveErr(409,'Receipt code is available after pickup.');
 missionAssertOtpIssue(mission);const plan=partialReceiptPlan(s,mission,payload);const pepper=liveCodePepper(options.pepper),code=liveSixDigit(),salt=liveSecret();const expiresAt=new Date(Date.now()+30*60000).toISOString();mission.code={hash:await liveHash(pepper+'|'+mission.id+'|'+salt+'|'+code+'|'+partialReceiptBinding(plan)),salt,expiresAt,attempts:0,receiptPlan:plan};missionRecordOtpIssue(mission);liveAudit(s,m,'delivery.issueCode',mission.id);return {deliveryCode:code,expiresAt,receiptQuantity:plan.total};
}
export async function applyGuestAssistedAction(s,payload,options={}){
 if(!payload||!['activate','status','issue-receipt'].includes(payload.action))liveErr(400,'Choose assisted request action.');
 const {intake,request}=await pilotGuestIntake(s,payload);
 if(!request){if(payload.action==='issue-receipt')liveErr(409,'First activate the assisted request.');return {status:'pending-recipient',category:intake.category,quantity:intake.quantity,expiresAt:intake.claimExpiresAt}}
 const mission=s.missions.find(m=>m.requestId===request.id&&!liveMissionTerminal(m));
 const result={status:request.status,approvalStatus:requestIsApproved(request)?'approved':'pending',category:request.category,quantity:request.quantity,zone:request.zone,publicHub:request.publicHub,allocated:liveAllocated(s,request.id),delivered:liveDelivered(s,request.id),missionStatus:mission?.status||null,canIssueCode:mission?.status==='picked-up'&&mission.incident?.status!=='open',receiptAllocations:mission?.status==='picked-up'&&mission.incident?.status!=='open'?s.allocations.filter(a=>mission.allocationIds.includes(a.id)&&a.status==='picked-up').map(a=>({allocationId:a.id,quantity:a.qty,providerName:s.providers.find(p=>p.id===a.providerId)?.name||'Provider'})):[],expiresAt:intake.claimExpiresAt};
 if(payload.action==='issue-receipt'){if(!mission||request.status==='delivered')liveErr(409,'No active pickup awaits your receipt.');Object.assign(result,await liveIssueReceipt(s,mission,{id:null,role:'guest-recipient'},options,payload))}
 return result;
}
export async function joinLiveWorkspace(s,uid,code){
 if(liveMember(s,uid))return {alreadyMember:true,role:liveMember(s,uid).role};
 if(typeof code!=='string'||!/^[a-f0-9]{32}$/.test(code))liveErr(403,'Invalid or expired invitation.');
 const hash=await liveHash(s.id+'|'+code);const invite=s.invites.find(x=>x.hash===hash&&!x.used&&Date.parse(x.expiresAt)>Date.now());if(!invite)liveErr(403,'Invalid or expired invitation.');
 if(invite.entityId)liveAssertFreshEntity(s,invite.role,invite.entityId);
 liveCapacity(s.members,100,'Member');const m={id:liveId(),userId:uid,role:invite.role,entityId:invite.entityId};s.members.push(m);if(invite.entityId){const entity=liveFind(invite.role==='provider'?s.providers:s.riders,invite.entityId,'Participant');entity.lastMemberId=m.id;}invite.used=true;liveAudit(s,m,'member.joined',m.id);return {role:m.role,entityId:m.entityId};
}
export async function applyLiveAction(s,uid,action,payload={},options={}){
 const m=liveRequire(s,uid,LIVE_ROLES);if(!payload||typeof payload!=='object'||Array.isArray(payload))liveErr(400,'Invalid action details.');
 const admin=()=>liveRequire(s,uid,['admin']);const now=liveNow();donationPrune(s);trackPrune(s);const pilotResult=await pilotAction(s,m,action,payload);if(pilotResult!==null)return pilotResult;
 switch(action){
 case 'sla.configure':{admin();const providerMinutes=liveQty(payload.providerMinutes,1440,5),riderMinutes=liveQty(payload.riderMinutes,120,2);s.slaPolicy={providerMinutes,riderMinutes};liveAudit(s,m,action,s.id);return {slaPolicy:liveSlaPolicy(s)};}
 case 'sla.sweep':{admin();return liveSweepSla(s,Date.now(),m);}
 case 'onboarding.notification.retry':return approvalOutboxRetry(s,uid,payload);
 case 'onboarding.public': case 'onboarding.review': return onboardingReview(s,uid,action,payload);
 case 'donation.review':return donationReview(s,uid,payload);
 case 'mission.incident':case 'mission.confirmReturn':case 'mission.reconcile':return missionSafetyAction(s,uid,action,payload);
 case 'tracking.location':case 'tracking.stop':case 'tracking.providerConfirm':case 'tracking.providerUnsafeHandoff':return trackAction(s,uid,action,payload);
 case 'provider.create':{admin();if(normalizedCapacity(s,'providers')>=50)liveErr(409,'Provider capacity reached for this pilot workspace.');const p={id:liveId(),name:liveString(payload.name,80,'provider name'),zone:liveZone(payload.zone),active:true,approved:true,stock:{},stockUpdatedAt:{}};s.providers.push(p);liveAudit(s,m,action,p.id);return {id:p.id};}
 case 'provider.approve':{admin();const p=liveFind(s.providers,payload.providerId,'Provider');if(typeof payload.approved!=='boolean')liveErr(400,'Choose approval status.');if(!payload.approved&&s.allocations.some(a=>a.providerId===p.id&&['reserved','accepted','picked-up'].includes(a.status)))liveErr(409,'Resolve active commitments before removing provider approval.');p.approved=payload.approved;liveAudit(s,m,action,p.id);return {id:p.id};}
 case 'rider.create':{admin();if(normalizedCapacity(s,'riders')>=50)liveErr(409,'Rider capacity reached for this pilot workspace.');const r={id:liveId(),name:liveString(payload.name,80,'rider display name'),zone:liveZone(payload.zone),active:true,available:true};s.riders.push(r);liveAudit(s,m,action,r.id);return {id:r.id};}
 case 'rider.availability':{liveRequire(s,uid,['rider']);const rider=liveFind(s.riders,m.entityId,'Rider');if(!rider.active||rider.retiredAt)liveErr(409,'Rider record is not active.');if(typeof payload.available!=='boolean')liveErr(400,'Choose available or off duty.');rider.available=payload.available;rider.availabilityUpdatedAt=now;liveAudit(s,m,action,rider.id);return {id:rider.id,available:rider.available,existingMissionUnchanged:true};}
 case 'member.invite':{admin();const role=payload.role;if(!['citizen','provider','rider','sponsor','observer'].includes(role))liveErr(400,'Choose a participant role.');let entityId=null;if(role==='provider')entityId=liveFind(s.providers,payload.entityId,'Provider').id;if(role==='rider')entityId=liveFind(s.riders,payload.entityId,'Rider').id;if(entityId)liveAssertFreshEntity(s,role,entityId);s.invites=s.invites.filter(x=>!x.used&&Date.parse(x.expiresAt)>Date.now());liveCapacity(s.invites,100,'Invitation');const inviteCode=liveSecret();const expiresAt=new Date(Date.now()+24*3600000).toISOString();const invite={id:liveId(),hash:await liveHash(s.id+'|'+inviteCode),role,entityId,expiresAt,used:false};s.invites.push(invite);liveAudit(s,m,action,invite.id);return {inviteCode,expiresAt,role,entityId};}
 case 'member.revoke':{admin();const target=liveFind(s.members,payload.memberId,'Member');if(target.role==='admin')liveErr(403,'The workspace owner cannot be removed.');if(target.role==='provider'&&s.allocations.some(a=>a.providerId===target.entityId&&['reserved','accepted','picked-up'].includes(a.status)))liveErr(409,'Resolve provider commitments before revoking membership.');if(target.role==='rider'&&s.missions.some(x=>x.riderId===target.entityId&&!liveMissionTerminal(x)))liveErr(409,'Resolve rider missions before revoking membership.');if(target.role==='citizen'&&s.requests.some(r=>r.requesterId===target.userId&&['open','dispatched'].includes(r.status)))liveErr(409,'Resolve outstanding member requests before revoking membership.');if(['provider','rider'].includes(target.role)){
 const entities=target.role==='provider'?s.providers:s.riders,entity=liveFind(entities,target.entityId,'Participant');
 // Keep old entity, evidence and operational history for the coordinator, but
 // never reactivate or transfer this record to a different signed-in account.
 entity.active=false;entity.retiredAt=now;entity.lastMemberId=target.id;
 if(target.role==='provider'){
  for(const a of s.allocations.filter(x=>x.providerId===target.entityId))a.providerMemberId??=target.id;
 }else{
  for(const x of s.missions.filter(x=>x.riderId===target.entityId))x.riderMemberId??=target.id;
 }
 s.invites=s.invites.filter(i=>i.entityId!==target.entityId);
 }
 s.members=s.members.filter(x=>x.id!==target.id);liveAudit(s,m,action,target.id);return {id:target.id};}
 case 'stock.set':{liveRequire(s,uid,['admin','provider']);const p=liveFind(s.providers,payload.providerId,'Provider');if(m.role==='provider'&&m.entityId!==p.id)liveErr(403,'Provider inventory belongs to another organization.');const category=liveCategory(payload.category),count=liveQty(payload.quantity,100000,0);const old=s.allocations.filter(a=>a.providerId===p.id&&a.category===category&&liveReserved(a));if(s.pilot?.enabled&&!payload.quality&&old.length)liveErr(400,'Physically confirm the actual batch and condition even when no safe units remain.');pilotStockChange(s,m,p,category,count,payload);p.stock[category]=count;p.stockUpdatedAt??={};p.stockUpdatedAt[category]=now;const safeCapacity=s.pilot?.enabled?Math.min(count,p.pilotStock?.[category]?.safeQuantity||0):count;const recovery=liveRecoveryShortage(s,p,category,safeCapacity,m,now);liveAudit(s,m,action,p.id);return {providerId:p.id,category,onHand:count,available:liveFreshAvailable(s,p,category),lastConfirmedAt:now,...recovery};}
 case 'request.create':{liveRequire(s,uid,['admin','citizen']);if(normalizedCapacity(s,'requests')>=200)liveErr(409,'Request capacity reached for this pilot workspace.');const neededBy=payload.neededBy||null;if(neededBy&&(typeof neededBy!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(neededBy)||!Number.isFinite(Date.parse(neededBy))||Date.parse(neededBy)<Date.now()-60000))liveErr(400,'Provide a valid future delivery deadline.');const hub=pilotResolveHub(s,payload);const r={id:liveId(),requesterId:uid,category:liveCategory(payload.category),quantity:liveQty(payload.quantity),zone:hub?.zone||liveZone(payload.zone),publicHub:hub?.publicHub||liveString(payload.publicHub,100,'public handoff location name'),...(hub?{hubId:hub.hubId}:{}),description:typeof payload.description==='string'?redactPrivateDetails(payload.description.slice(0,200)):'',neededBy:neededBy?new Date(neededBy).toISOString():null,status:'open',createdAt:now};const violation=requestLimitViolation(s,r);if(violation){if(m.role!=='admin'||typeof payload.exceptionReason!=='string'||payload.exceptionReason.trim().length<8)liveErr(409,violation);r.creationException={reason:liveString(payload.exceptionReason,200,'exception reason'),by:m.id,at:now};}s.requests.push(r);liveAudit(s,m,action,r.id);return {id:r.id};}
 case 'request.policy.configure':{admin();s.requestPolicy={activeRequests:liveQty(payload.activeRequests,20),outstandingUnitsPerCategory:liveQty(payload.outstandingUnitsPerCategory,1000)};liveAudit(s,m,action,s.id);return {requestPolicy:requestPolicyFor(s)};}
 case 'request.match':{admin();const r=liveFind(s.requests,payload.requestId,'Request');if(r.status!=='open')liveErr(409,'Only open requests can be matched.');pilotAssertRequestHub(s,r);pilotAssertGuestReference(s,r);
 if(!requestIsApproved(r)){const violation=requestLimitViolation(s,r);let exceptionReason;
 if(violation){if(typeof payload.exceptionReason!=='string'||payload.exceptionReason.trim().length<8)liveErr(409,violation+' Coordinator exception requires a documented reason (at least 8 characters).');exceptionReason=liveString(payload.exceptionReason,200,'exception reason');}
 r.approval={approvedAt:now,coordinatorMemberId:m.id,...(exceptionReason?{exceptionReason}:{})};liveAudit(s,m,'request.approved',r.id);}
 return liveMatch(s,r,m);}
 case 'request.reassignHub':{liveRequire(s,uid,['admin','citizen']);const r=liveFind(s.requests,payload.requestId,'Request');liveOwnRequest(s,r,uid,m);if(!['open','dispatched'].includes(r.status))liveErr(409,'Only an outstanding request can change hub.');if(!['hub-suspended','hub-unsafe','recipient-access','other'].includes(payload.reason))liveErr(400,'Choose a supported hub reassignment reason.');if(!payload.hubId||payload.hubId===r.hubId)liveErr(400,'Choose a different approved hub.');const hub=pilotResolveHub(s,{hubId:payload.hubId});if(!hub)liveErr(400,'Choose an approved handoff hub.');const mission=liveRecoveryMission(s,r.id);if(mission&&m.role!=='admin')liveErr(403,'Ask the coordinator to reassign a dispatched request.');if(mission&&payload.confirmedNoPhysicalHandoff!==true)liveErr(400,'Explicitly confirm no physical handoff occurred before changing a dispatched request hub.');liveRecoveryCancelMission(s,mission,m,'hub-reassigned',now);r.hubHistory??=[];r.hubHistory.push({hubId:r.hubId||null,publicHub:r.hubId?r.publicHub:undefined,zone:r.zone,reassignedAt:now,reassignedBy:m.id,reason:payload.reason});if(r.hubHistory.length>20)r.hubHistory.shift();Object.assign(r,hub,{hubReassignedAt:now});if(r.assistedIntakeId){const intake=s.pilot?.intakes?.find(i=>i.id===r.assistedIntakeId);if(intake)intake.hubId=hub.hubId;}liveAudit(s,m,action,r.id);return {id:r.id,hubId:r.hubId,cancelledMissionId:mission?.id||null};}
 case 'request.reschedule':{liveRequire(s,uid,['admin','citizen']);const r=liveFind(s.requests,payload.requestId,'Request');liveOwnRequest(s,r,uid,m);if(r.status!=='open')liveErr(409,'Only open requests can be rescheduled. Resolve any active mission first.');if(typeof payload.neededBy!=='string'||!Number.isFinite(Date.parse(payload.neededBy))||Date.parse(payload.neededBy)<=Date.now())liveErr(400,'Choose a future deadline.');r.neededBy=new Date(payload.neededBy).toISOString();r.rescheduledAt=now;liveAudit(s,m,action,r.id);return {id:r.id,neededBy:r.neededBy};}
 case 'request.cancel':{liveRequire(s,uid,['admin','citizen']);const r=liveFind(s.requests,payload.requestId,'Request');liveOwnRequest(s,r,uid,m);if(r.status!=='open')liveErr(409,'Only undispatched open requests can be cancelled.');if(s.pilot?.enabled&&s.allocations.some(a=>a.requestId===r.id&&a.status==='accepted')&&payload.confirmedNoPhysicalHandoff!==true)liveErr(400,'Explicitly confirm no physical handoff occurred before cancelling accepted stock.');for(const a of s.allocations.filter(x=>x.requestId===r.id&&liveReserved(x)))a.status='cancelled';r.status='cancelled';liveAudit(s,m,action,r.id);return {id:r.id};}
 case 'allocation.release':{liveRequire(s,uid,['admin','provider']);const a=liveFind(s.allocations,payload.allocationId,'Allocation');if(m.role==='provider'&&!liveAllocationBelongs(a,m))liveErr(403,'Allocation belongs to another provider.');if(!['stock-shortage','stock-unsafe','provider-unavailable','provider-verification','reassign-provider','other'].includes(payload.reason))liveErr(400,'Choose a supported reservation release reason.');const cancelledMissionId=liveRecoveryRelease(s,a,m,payload.reason,now,payload.confirmedNoPhysicalHandoff);return {id:a.id,status:a.status,cancelledMissionId,requestId:a.requestId};}
 case 'allocation.decide':{liveRequire(s,uid,['admin','provider']);const a=liveFind(s.allocations,payload.allocationId,'Allocation');if(m.role==='provider'&&!liveAllocationBelongs(a,m))liveErr(403,'Allocation belongs to another provider.');if(a.status!=='reserved')liveErr(409,'Allocation decision already recorded.');liveSlaAssert(a);if(typeof payload.accept!=='boolean')liveErr(400,'Choose accept or decline.');const provider=liveFind(s.providers,a.providerId,'Provider'),request=liveFind(s.requests,a.requestId,'Request');if(payload.accept){if(!requestIsApproved(request))liveErr(409,'Coordinator approval is required before accepting this reservation.');pilotAssertRequestHub(s,request);pilotAssertGuestReference(s,request);}if(payload.accept&&(!provider.approved||!provider.active||!livePilotCommittedReady(s,provider,a.category)))liveErr(409,'Provider or stock is not eligible; confirm safe stock and verification.');a.status=payload.accept?'accepted':'declined';a.decidedAt=now;liveAudit(s,m,payload.accept?'allocation.accepted':'allocation.declined',a.id);let fallback=null;if(!payload.accept){try{fallback=liveMatch(s,request,m)}catch(e){if(!(e instanceof NetworkError)||e.status!==409)throw e;fallback={allocationIds:[],remaining:Math.max(0,request.quantity-liveAllocated(s,request.id)),blocked:true};}}return {id:a.id,status:a.status,fallback};}
 case 'mission.dispatch':{admin();const r=liveFind(s.requests,payload.requestId,'Request');if(r.status!=='open'||s.missions.some(x=>x.requestId===r.id&&!liveMissionTerminal(x)))liveErr(409,'Request already dispatched or complete.');pilotAssertRequestHub(s,r);pilotAssertGuestReference(s,r);const accepted=s.allocations.filter(a=>a.requestId===r.id&&a.status==='accepted');if(s.pilot?.enabled){if(accepted.some(a=>!livePilotCommittedReady(s,liveFind(s.providers,a.providerId,'Provider'),a.category)))liveErr(409,'A provider verification or safe stock confirmation expired; resolve before dispatch.')}if(accepted.reduce((n,a)=>n+a.qty,0)!==r.quantity-liveDelivered(s,r.id))liveErr(409,'All requested stock must be confirmed before dispatch.');const {rider,member:riderMember}=liveRiderAssignable(s,payload.riderId);const mission={id:liveId(),requestId:r.id,riderId:rider.id,riderMemberId:riderMember.id,offeredAt:now,respondBy:liveSlaDeadline(s,'rider',Date.parse(now)),deliveryFeePkr:payload.deliveryFeePkr===undefined?0:liveQty(payload.deliveryFeePkr,100000,0),allocationIds:accepted.map(a=>a.id),quantity:accepted.reduce((n,a)=>n+a.qty,0),status:'offered',createdAt:now,code:null,handoffRequired:true};s.missions.push(mission);r.status='dispatched';liveAudit(s,m,action,mission.id);return {id:mission.id};}
 case 'mission.decline':{const mission=liveRiderMission(s,payload.missionId,m);if(mission.status!=='offered')liveErr(409,'Only an unaccepted offer can be declined; for an accepted mission ask the coordinator or report an incident.');liveAssertPreCustody(s,mission,payload.confirmedNoPhysicalHandoff);if(!['unavailable','schedule-conflict','other'].includes(payload.reason))liveErr(400,'Choose a supported decline reason.');liveAssignmentRecord(mission,m,'rider-declined:'+payload.reason,now);mission.riderId=null;mission.riderMemberId=null;mission.status='awaiting-reassignment';mission.declinedAt=now;mission.assignmentChangedAt=now;delete mission.acceptedAt;mission.code=null;trackClear(s,mission.id);liveAudit(s,m,action,mission.id);return {id:mission.id,status:mission.status,reservationsPreserved:true,pledgesPreserved:true};}
 case 'mission.reassign':{admin();const mission=liveFind(s.missions,payload.missionId,'Mission');liveAssertPreCustody(s,mission,payload.confirmedNoPhysicalHandoff);if(!['rider-declined','rider-unavailable','schedule-conflict','other'].includes(payload.reason))liveErr(400,'Choose a supported reassignment reason.');if(mission.riderId===payload.riderId)liveErr(400,'Choose a different rider.');const request=liveFind(s.requests,mission.requestId,'Request');pilotAssertRequestHub(s,request);pilotAssertGuestReference(s,request);const allocations=mission.allocationIds.map(id=>liveFind(s.allocations,id,'Allocation'));if(!allocations.length||allocations.some(a=>a.status!=='accepted'||a.custodyDebitedAt||!livePilotCommittedReady(s,liveFind(s.providers,a.providerId,'Provider'),a.category)))liveErr(409,'Accepted stock or verification changed; resolve reservations before reassignment.');const {rider,member:riderMember}=liveRiderAssignable(s,payload.riderId,mission.id);liveAssignmentRecord(mission,m,payload.reason,now);trackClear(s,mission.id);delete mission.trackingLastAt;delete mission.acceptedAt;mission.code=null;mission.status='offered';mission.riderId=rider.id;mission.riderMemberId=riderMember.id;mission.offeredAt=now;mission.respondBy=liveSlaDeadline(s,'rider',Date.parse(now));delete mission.offerExpiredAt;mission.assignmentChangedAt=now;liveAudit(s,m,action,mission.id);return {id:mission.id,status:mission.status,riderId:rider.id,reservationsPreserved:true,pledgesPreserved:true};}
 case 'mission.reschedule':{admin();const mission=liveFind(s.missions,payload.missionId,'Mission');if(!['offered','accepted','awaiting-reassignment'].includes(mission.status))liveErr(409,'Only missions before pickup may be rescheduled.');missionAssertCancelable(mission);if(!liveRecoveryCanReleaseMission(s,mission))liveErr(409,'Physical custody or incident exists; reconcile through incident review.');if(mission.status==='accepted'&&payload.confirmedNoPhysicalHandoff!==true)liveErr(400,'Explicitly confirm no physical handoff occurred before rescheduling an accepted mission.');const request=liveFind(s.requests,mission.requestId,'Request');pilotAssertRequestHub(s,request);pilotAssertGuestReference(s,request);if(typeof payload.pickupAt!=='string'||!Number.isFinite(Date.parse(payload.pickupAt))||Date.parse(payload.pickupAt)<=Date.now())liveErr(400,'Choose a future pickup time.');mission.scheduledPickupAt=new Date(payload.pickupAt).toISOString();mission.pickupScheduleEnforced=true;mission.rescheduledAt=now;liveAudit(s,m,action,mission.id);return {id:mission.id,scheduledPickupAt:mission.scheduledPickupAt,pickupScheduleEnforced:true};}
 case 'mission.cancel':{admin();const mission=liveFind(s.missions,payload.missionId,'Mission');if(!['offered','accepted','awaiting-reassignment'].includes(mission.status))liveErr(409,'Cannot cancel after pickup.');missionAssertCancelable(mission);if(mission.handoffRequired&&mission.status==='accepted'&&payload.confirmedNoPhysicalHandoff!==true)liveErr(400,'Explicitly confirm that no goods physically changed custody before cancellation.');mission.status='cancelled';mission.cancelledAt=now;trackClear(s,mission.id);for(const p of s.pledges.filter(p=>p.missionId===mission.id&&p.status==='pledged'))p.status='cancelled';const r=liveFind(s.requests,mission.requestId,'Request');r.status='open';liveAudit(s,m,action,mission.id);return {id:mission.id};}
 case 'sponsor.pledge':{liveRequire(s,uid,['sponsor']);const mission=liveFind(s.missions,payload.missionId,'Mission');if(liveMissionTerminal(mission)||mission.status==='awaiting-reassignment'||mission.incident?.status==='open'||!mission.deliveryFeePkr)liveErr(409,'This mission does not have an open delivery fee quote.');const amountPkr=liveQty(payload.amountPkr,100000);const pledged=s.pledges.filter(p=>p.missionId===mission.id&&p.status==='pledged').reduce((n,p)=>n+p.amountPkr,0);if(amountPkr>mission.deliveryFeePkr-pledged)liveErr(409,'Pledge exceeds the remaining delivery fee quote.');if(normalizedCapacity(s,'pledges')>=300)liveErr(409,'Pledge capacity reached for this pilot workspace.');const p={id:liveId(),missionId:mission.id,sponsorId:uid,amountPkr,status:'pledged',createdAt:now};s.pledges.push(p);liveAudit(s,m,action,p.id);return {id:p.id,status:p.status,amountPkr};}
 case 'sponsor.cancelPledge':{liveRequire(s,uid,['sponsor']);const p=liveFind(s.pledges,payload.pledgeId,'Pledge');if(p.sponsorId!==uid)liveErr(403,'Pledge belongs to another sponsor.');const mission=liveFind(s.missions,p.missionId,'Mission');if(p.status!=='pledged'||liveMissionTerminal(mission))liveErr(409,'Pledge is no longer cancellable.');p.status='cancelled';p.cancelledAt=now;liveAudit(s,m,action,p.id);return {id:p.id,status:p.status};}
 case 'mission.accept':{const mission=liveRiderMission(s,payload.missionId,m);if(mission.status!=='offered')liveErr(409,'Mission is not awaiting acceptance.');liveSlaAssert(mission);missionAssertNoIncident(mission);liveRiderAssignable(s,m.entityId,mission.id);const request=liveFind(s.requests,mission.requestId,'Request');pilotAssertRequestHub(s,request);pilotAssertGuestReference(s,request);mission.status='accepted';mission.acceptedAt=now;liveAudit(s,m,action,mission.id);return {id:mission.id};}
 case 'mission.pickup':{const mission=liveRiderMission(s,payload.missionId,m);if(mission.status!=='accepted')liveErr(409,'Accept the mission before pickup.');if(mission.pickupScheduleEnforced===true&&Date.parse(mission.scheduledPickupAt)>Date.now())liveErr(409,'Scheduled pickup time has not arrived. Do not collect goods early; report any actual early handoff through incident review.');missionAssertPickup(mission);const alloc=mission.allocationIds.map(id=>liveFind(s.allocations,id,'Allocation'));if(alloc.some(a=>!['accepted','picked-up'].includes(a.status)))liveErr(409,'One or more allocations are not confirmed.');const pending=alloc.filter(a=>a.status==='accepted');const grouped=new Map();for(const a of pending){const k=a.providerId+'|'+a.category;grouped.set(k,(grouped.get(k)||0)+a.qty)}for(const [k,qty] of grouped){const [pid,category]=k.split('|');const p=liveFind(s.providers,pid,'Provider');if((p.stock[category]||0)<qty||!livePilotCommittedReady(s,p,category))liveErr(409,'Legacy provider stock or safety verification changed; review before pickup.')}for(const [k,qty] of grouped){const [pid,category]=k.split('|');const p=liveFind(s.providers,pid,'Provider');pilotStockPickup(s,p,category,qty)}for(const a of pending){const p=liveFind(s.providers,a.providerId,'Provider');p.stock[a.category]-=a.qty;a.status='picked-up';a.custodyDebitedAt=now;a.custodyDebitQty=a.qty;a.custodyAccounting='legacy-pickup'}mission.status='picked-up';mission.pickedUpAt=now;liveAudit(s,m,action,mission.id);return {id:mission.id};}
 case 'delivery.issueCode':{liveRequire(s,uid,['admin','citizen']);const mission=liveFind(s.missions,payload.missionId,'Mission');const r=liveFind(s.requests,mission.requestId,'Request');if(r.requesterId!==uid||r.guestAssisted)liveErr(403,'Only the requesting member may issue the receipt code.');return liveIssueReceipt(s,mission,m,options,payload);}
 case 'delivery.verify':{const mission=liveRiderMission(s,payload.missionId,m);if(mission.status!=='picked-up')liveErr(409,'Mission is not awaiting receipt.');missionAssertOtpAttempt(mission);const code=mission.code;if(!code||Date.parse(code.expiresAt)<=Date.now()||code.attempts>=5)liveErr(409,'Ask recipient to issue a new receipt code.');if(typeof payload.code!=='string'||!/^\d{6}$/.test(payload.code))liveErr(400,'Enter the six-digit receipt code.');const hash=await liveHash(liveCodePepper(options.pepper)+'|'+mission.id+'|'+code.salt+'|'+payload.code+(code.receiptPlan?'|'+partialReceiptBinding(code.receiptPlan):''));let mismatch=0;for(let i=0;i<hash.length;i++)mismatch|=hash.charCodeAt(i)^code.hash.charCodeAt(i);if(mismatch){code.attempts++;missionRecordOtpAttempt(mission);liveAudit(s,m,'delivery.code_rejected',mission.id);return {error:{status:400,message:'Incorrect receipt code.',attemptsRemaining:5-code.attempts}};}const result=partialApplyReceipt(s,mission,code.receiptPlan,now);liveAudit(s,m,result.partial?'delivery.verify_partial':action,mission.id);return result;}
 default:liveErr(400,'Unsupported network action.');
 }
}
// Aggregate live demand vs fresh, unreserved supply. Each provider's stock is
// counted in exactly one zone and once in the network category total.
// Report physical counts, actual allocatable stock and verified receipt quantities
// separately. Canceling only a remainder must never erase recorded delivery.
export function liveNeedRadar(s,{includeAdminDetails=false,now=Date.now()}={}){
 const active=s.requests.filter(r=>!['cancelled','delivered'].includes(r.status));
 const commitmentBlocked=a=>{
  const p=s.providers.find(x=>x.id===a.providerId);
  return !p||!liveEligibleProvider(s,p,now)||(s.pilot?.enabled&&!livePilotCommittedReady(s,p,a.category,now));
 };
 const records=active.map(r=>{
  const allocated=liveAllocated(s,r.id),delivered=liveDelivered(s,r.id),unmatched=Math.max(0,r.quantity-allocated),outstanding=Math.max(0,r.quantity-delivered);
  const committed=s.allocations.filter(a=>a.requestId===r.id&&liveReserved(a));
  const pending=committed.filter(a=>a.status==='reserved').length, blockedCommitmentQty=committed.filter(commitmentBlocked).reduce((n,a)=>n+a.qty,0);
  const deadlineStatus=liveDeadline(r,now),mission=s.missions.find(m=>m.requestId===r.id&&!liveMissionTerminal(m));
  const hubBlocked=!!s.pilot?.enabled&&!s.pilot.hubs?.some(h=>h.id===r.hubId&&h.status==='approved'&&h.zone===r.zone);
  const guestReferenceBlocked=!!r.guestAssisted&&!pilotGuestReferenceActive(s,r,now);
  let action='review';
  if(mission?.incident?.status==='open')action='reconcile-incident';
  else if(hubBlocked)action='review-hub';
  else if(guestReferenceBlocked)action='recover-recipient-reference';
  else if(blockedCommitmentQty>0)action='resolve-unsafe-stock';
  else if(s.allocations.some(a=>a.requestId===r.id&&liveSlaStatus(a,a.status==='reserved',now)==='overdue'))action='reservation-overdue';
   else if(mission&&liveSlaStatus(mission,mission.status==='offered',now)==='overdue')action='rider-overdue';
   else if(r.status==='open'&&!requestIsApproved(r))action='approve-request';
   else if(r.status==='open')action=unmatched>0?'match-supply':pending>0?'confirm-providers':'dispatch-rider';
  else if(mission)action=mission.status==='awaiting-reassignment'?'reassign-rider':mission.status==='offered'?'rider-accept':mission.status==='accepted'?'confirm-pickup':mission.status==='picked-up'?'verify-receipt':'review';
  return {requestId:r.id,zone:r.zone,category:r.category,quantity:r.quantity,unmatched,outstanding,deadlineStatus,neededBy:r.neededBy,createdAt:r.createdAt,nextAction:action,blockedCommitmentQty,hubBlocked,guestReferenceBlocked};
 });
 const stock=[];
 for(const provider of s.providers)for(const category of LIVE_CATEGORIES){
  const f=liveStockFreshness(provider,category,now),reportedAvailable=liveAvailable(s,provider.id,category),reportedOnHand=provider.stock?.[category]||0;
  const commitments=s.allocations.filter(a=>a.providerId===provider.id&&a.category===category&&liveReserved(a));
  const committedQty=commitments.reduce((n,a)=>n+a.qty,0),blockedCommitmentQty=commitments.filter(commitmentBlocked).reduce((n,a)=>n+a.qty,0);
  const eligible=liveEligibleProvider(s,provider,now),freshUsable=liveFreshAvailable(s,provider,category,now);
  const blockedAvailable=Math.max(0,reportedAvailable-freshUsable);
  let reason=null;
  if(!eligible&&(reportedOnHand>0||committedQty>0))reason='provider-ineligible';
  else if(f.status!=='fresh'&&f.status!=='unreported'&&(eligible||committedQty>0))reason='stock-unconfirmed';
  else if(s.pilot?.enabled&&(blockedAvailable>0||blockedCommitmentQty>0))reason='safety-review';
  if(f.status!=='unreported'||committedQty>0)stock.push({providerId:provider.id,providerName:provider.name,zone:provider.zone,category,status:f.status,lastConfirmedAt:f.lastConfirmedAt,reportedAvailable,reportedOnHand,freshUsable,blockedAvailable,committedQty,blockedCommitmentQty,reason});
 }
 const rows=[];
 for(const category of LIVE_CATEGORIES)for(const zone of ZONES){
  const rr=records.filter(r=>r.category===category&&r.zone===zone),ss=stock.filter(p=>p.category===category&&p.zone===zone);
  const unmatched=rr.reduce((n,r)=>n+r.unmatched,0),outstanding=rr.reduce((n,r)=>n+r.outstanding,0);
  const freshAvailable=ss.reduce((n,p)=>n+p.freshUsable,0),unconfirmedAvailable=ss.reduce((n,p)=>n+p.blockedAvailable,0);
  rows.push({zone,category,activeRequests:rr.length,unmatched,outstanding,freshAvailable,unconfirmedAvailable,reportedAvailable:ss.reduce((n,p)=>n+p.reportedAvailable,0),blockedAvailable:unconfirmedAvailable,blockedCommitmentQty:ss.reduce((n,p)=>n+p.blockedCommitmentQty,0),localGap:Math.max(0,unmatched-freshAvailable),overdue:rr.filter(r=>r.deadlineStatus==='overdue').length,dueSoon:rr.filter(r=>r.deadlineStatus==='due-soon').length,unconfirmedListings:ss.filter(p=>p.reason).length});
 }
 const categories=LIVE_CATEGORIES.map(category=>{
  const rr=rows.filter(r=>r.category===category),sum=k=>rr.reduce((n,r)=>n+r[k],0);
  const unmatched=sum('unmatched'),freshAvailable=sum('freshAvailable');
  return {category,activeRequests:sum('activeRequests'),unmatched,outstanding:sum('outstanding'),freshAvailable,unconfirmedAvailable:sum('unconfirmedAvailable'),reportedAvailable:sum('reportedAvailable'),blockedAvailable:sum('blockedAvailable'),blockedCommitmentQty:sum('blockedCommitmentQty'),networkGap:Math.max(0,unmatched-freshAvailable),overdue:sum('overdue'),dueSoon:sum('dueSoon')};
 });
 const priority={overdue:0,'due-soon':1,scheduled:2,'not-set':3,closed:4};
 const openQueue=[...records].sort((a,b)=>priority[a.deadlineStatus]-priority[b.deadlineStatus]||(Date.parse(a.neededBy||'')||Infinity)-(Date.parse(b.neededBy||'')||Infinity)||a.createdAt.localeCompare(b.createdAt)||a.requestId.localeCompare(b.requestId));
 const stockAlerts=stock.filter(p=>p.reason).sort((a,b)=>b.blockedCommitmentQty-a.blockedCommitmentQty||b.reportedAvailable-a.reportedAvailable||a.zone.localeCompare(b.zone)||a.category.localeCompare(b.category));
 return {asOf:new Date(now).toISOString(),freshnessHours:LIVE_STOCK_FRESH_HOURS,deadlineSoonHours:LIVE_DEADLINE_SOON_HOURS,summary:{openRequests:records.length,unmatchedRequests:records.filter(r=>r.unmatched>0).length,overdueRequests:records.filter(r=>r.deadlineStatus==='overdue').length,dueSoonRequests:records.filter(r=>r.deadlineStatus==='due-soon').length,unconfirmedListings:stockAlerts.length,withoutDeadline:records.filter(r=>r.deadlineStatus==='not-set').length},categories,zones:rows,actions:includeAdminDetails?openQueue:[],stockAlerts:includeAdminDetails?stockAlerts:[]};
}
export function liveImpact(s,now=Date.now()){
 const categories=LIVE_CATEGORIES.map(category=>{
  const rr=s.requests.filter(r=>r.category===category);
  const received=r=>liveDelivered(s,r.id);
  const requested=rr.reduce((n,r)=>n+(r.status==='cancelled'?received(r):r.quantity),0);
  const allocated=rr.reduce((n,r)=>n+(r.status==='cancelled'?received(r):liveAllocated(s,r.id)),0);
  const delivered=rr.reduce((n,r)=>n+received(r),0);
  const reportedAvailable=s.providers.reduce((n,p)=>n+liveAvailable(s,p.id,category),0);
  const available=s.providers.reduce((n,p)=>n+liveFreshAvailable(s,p,category,now),0);
  return {category,requested,allocated,delivered,available,reportedAvailable,blockedAvailable:Math.max(0,reportedAvailable-available),originalRequested:rr.reduce((n,r)=>n+r.quantity,0),cancelledOutstanding:rr.filter(r=>r.status==='cancelled').reduce((n,r)=>n+Math.max(0,r.quantity-received(r)),0)};
 });
 return {workspaceId:s.id,requests:s.requests.filter(r=>r.status!=='cancelled'||liveDelivered(s,r.id)>0).length,cancelledRequests:s.requests.filter(r=>r.status==='cancelled').length,verifiedDeliveries:s.missions.filter(m=>m.status==='delivered').length,partialReceipts:s.missions.filter(m=>m.status!=='delivered'&&(m.receiptVerifiedQty||0)>0).length,deliveryFeesQuotedPkr:s.missions.filter(m=>m.status!=='cancelled').reduce((n,m)=>n+(m.deliveryFeePkr||0),0),sponsorshipPledgedPkr:s.pledges.filter(p=>p.status==='pledged').reduce((n,p)=>n+p.amountPkr,0),partialCommitmentReviewPkr:s.pledges.filter(p=>p.disposition==='partial-receipt-review').reduce((n,p)=>n+p.amountPkr,0),paymentProcessing:false,categories};
}

export function liveMissionQuantity(s,m){if(Number.isInteger(m.quantity)&&m.quantity>0)return m.quantity;return (m.allocationIds||[]).reduce((n,id)=>n+(s.allocations.find(a=>a.id===id)?.qty||0),0);}
// Read-only, coordinator-only operational indicators. They are not
// independent certification or permission to start field distribution.
export function livePilotReadiness(s,now=Date.now()){
 const strictEnabled=s.pilot?.enabled===true;
 const approvedHubs=(s.pilot?.hubs||[]).filter(h=>h.status==='approved').length;
 const verifiedProviders=strictEnabled?s.providers.filter(p=>liveEligibleProvider(s,p,now)):[];
 const providersWithSafeStock=verifiedProviders.filter(p=>LIVE_CATEGORIES.some(c=>liveFreshAvailable(s,p,c,now)>0)).length;
 const availableRiders=s.riders.filter(r=>r.active&&!r.retiredAt&&r.available!==false&&s.members.some(m=>m.role==='rider'&&m.entityId===r.id)&&!s.missions.some(m=>m.riderId===r.id&&!liveMissionTerminal(m))).length;
 const openIncidents=s.missions.filter(m=>m.incident?.status==='open').length;
 const overdueReservations=s.allocations.filter(a=>liveSlaStatus(a,a.status==='reserved',now)==='overdue').length;
 const overdueOffers=s.missions.filter(m=>liveSlaStatus(m,m.status==='offered',now)==='overdue').length;
 const legacyOffers=s.allocations.filter(a=>liveSlaStatus(a,a.status==='reserved',now)==='review-required').length+s.missions.filter(m=>liveSlaStatus(m,m.status==='offered',now)==='review-required').length;
 return {asOf:new Date(now).toISOString(),strictEnabled,approvedHubs,verifiedProviders:verifiedProviders.length,providersWithSafeStock,availableRiders,citizenMembers:s.members.filter(m=>m.role==='citizen').length,openIncidents,overdueReservations,overdueOffers,legacyOffers,fieldReadiness:'not-independently-verified',softwareSignalsSatisfied:strictEnabled&&approvedHubs>0&&providersWithSafeStock>0&&availableRiders>0&&!openIncidents&&!overdueReservations&&!overdueOffers&&!legacyOffers};
}
export function liveView(s,uid){const member=liveRequire(s,uid,LIVE_ROLES);const role=member.role,admin=role==='admin',ownRequests=s.requests.filter(r=>r.requesterId===uid),ids=new Set(ownRequests.map(r=>r.id));const allocations=admin?s.allocations:role==='citizen'?s.allocations.filter(a=>ids.has(a.requestId)):role==='provider'?s.allocations.filter(a=>liveAllocationBelongs(a,member)):role==='rider'?s.allocations.filter(a=>s.missions.some(m=>liveMissionBelongs(m,member)&&m.allocationIds.includes(a.id))):[];const requestIds=new Set(allocations.map(a=>a.requestId));const requestList=admin?s.requests:role==='citizen'?ownRequests:['provider','rider'].includes(role)?s.requests.filter(r=>requestIds.has(r.id)):[];const missions=admin?s.missions:role==='citizen'?s.missions.filter(m=>ids.has(m.requestId)):role==='rider'?s.missions.filter(m=>liveMissionBelongs(m,member)):[];const sponsorshipOptions=role==='sponsor'?s.missions.filter(x=>!liveMissionTerminal(x)&&x.status!=='awaiting-reassignment'&&x.incident?.status!=='open'&&x.deliveryFeePkr>0).map(x=>{const r=s.requests.find(r=>r.id===x.requestId);return {missionId:x.id,category:r.category,zone:r.zone,quantity:liveMissionQuantity(s,x),deliveryFeePkr:x.deliveryFeePkr,pledgedPkr:s.pledges.filter(p=>p.missionId===x.id&&p.status==='pledged').reduce((n,p)=>n+p.amountPkr,0)}}):[];const allowedProviderIds=new Set(allocations.map(a=>a.providerId));const providers=admin?s.providers:role==='provider'?s.providers.filter(p=>p.id===member.entityId):['rider','citizen'].includes(role)?s.providers.filter(p=>allowedProviderIds.has(p.id)):[];
 return {id:s.id,name:s.name,mode:'live',requestPolicy:requestPolicyFor(s),...(admin?{slaPolicy:liveSlaPolicy(s)}:{}),onboarding:admin?{...onboardingAdmin(s),notifications:approvalOutboxAdmin(s,uid)}:undefined,pilot:admin||['citizen','provider'].includes(role)||s.pilot?.workers?.includes(member.id)?{...pilotView(s,member),...(admin?{readiness:livePilotReadiness(s)}:{})}:undefined,donationIntents:admin?donationAdmin(s,uid):[],tracking:trackSummary(s,uid),member:{id:member.id,role,entityId:member.entityId},members:admin?s.members.map(({userId,...rest})=>rest):[],providers:providers.map(({pilotVerification,pilotVerificationHistory,pilotStockHistory,pilotStock,lastMemberId,...p})=>admin||role==='provider'?({...p,...(admin&&lastMemberId?{lastMemberId}:{}),available:Object.fromEntries(LIVE_CATEGORIES.map(c=>[c,liveAvailable(s,p.id,c)])),safeAvailable:Object.fromEntries(LIVE_CATEGORIES.map(c=>[c,liveFreshAvailable(s,s.providers.find(row=>row.id===p.id),c)])),stockFreshness:Object.fromEntries(LIVE_CATEGORIES.map(c=>[c,liveStockFreshness(p,c)]))}):({id:p.id,name:p.name,zone:p.zone})),riders:admin?s.riders:role==='rider'?s.riders.filter(r=>r.id===member.entityId).map(({lastMemberId,...r})=>r):[],requests:requestList.map(({requesterId,description,hubHistory,approval,creationException,...r})=>({...r,approvalStatus:requestIsApproved({approval})?'approved':'pending',...(admin&&approval?{approval}:{}),...(admin&&creationException?{creationException}:{}),...(admin&&hubHistory?{hubHistory}:{}),mine:requesterId===uid,description:admin||requesterId===uid?description:undefined,allocated:liveAllocated(s,r.id),delivered:liveDelivered(s,r.id),deadlineStatus:liveDeadline(r)})),allocations:allocations.map(({providerMemberId,...a})=>({...a,...(admin?{providerMemberId}:{}),responseStatus:liveSlaStatus(a,a.status==='reserved')})),missions:missions.map(({assignmentHistory,riderMemberId,code,tracking,trackingLastAt,_n2Tracking,providerHandoffs,incident,otpAttemptsTotal,otpIssuesTotal,otpLastIssuedAt,...mission})=>({...mission,responseStatus:liveSlaStatus(mission,mission.status==='offered'),quantity:liveMissionQuantity(s,mission),...(admin&&riderMemberId?{riderMemberId}:{}),...(admin&&assignmentHistory?{assignmentHistory}:{}),receiptPending:!!code&&Date.parse(code.expiresAt)>Date.now()&&code.attempts<5,canIssueCode:s.requests.some(r=>r.id===mission.requestId&&r.requesterId===uid)&&mission.status==='picked-up'&&incident?.status!=='open',incidentStatus:incident?.status||null})),pledges:(admin?s.pledges:role==='sponsor'?s.pledges.filter(p=>p.sponsorId===uid):role==='rider'?s.pledges.filter(p=>missions.some(m=>m.id===p.missionId)):[]).map(({sponsorId,...p})=>p),sponsorshipOptions,events:admin?s.events:[],impact:admin||['observer','sponsor'].includes(role)?liveImpact(s):null,radar:admin||['observer','sponsor'].includes(role)?liveNeedRadar(s,{includeAdminDetails:admin}):null,categories:LIVE_CATEGORIES,zones:ZONES};}

export function liveImpactCSV(s){const r=liveImpact(s),radar=liveNeedRadar(s);const rows=[['MadadMesh live network impact (recorded transactions; not audited external claims)'],['Metric','Value'],['Recorded requests (including cancelled remainder with verified receipt)',r.requests],['Requests with cancelled remainder or full cancellation',r.cancelledRequests],['Receipt-verified deliveries',r.verifiedDeliveries],['Partial receipts (not complete missions)',r.partialReceipts],['Delivery fee quotes PKR (not earnings)',r.deliveryFeesQuotedPkr],['Sponsor pledges PKR (not payments)',r.sponsorshipPledgedPkr],['Original unpaid pledge amounts requiring partial receipt review PKR (not fees earned)',r.partialCommitmentReviewPkr],[],['Category','Effective requested units','Allocated units','Delivered units','Fresh safe allocatable units','Reported unreserved units','Unavailable / unconfirmed free units','Original requested units','Cancelled outstanding units'],...r.categories.map(c=>[c.category,c.requested,c.allocated,c.delivered,c.available,c.reportedAvailable,c.blockedAvailable,c.originalRequested,c.cancelledOutstanding]),[],['Need Radar as of',radar.asOf],['Stock freshness window hours',radar.freshnessHours],['Deadline warning window hours',radar.deadlineSoonHours],['Open requests',radar.summary.openRequests],['Overdue requests',radar.summary.overdueRequests],['Due soon requests',radar.summary.dueSoonRequests],['Unconfirmed stock listings',radar.summary.unconfirmedListings],[],['Category','Outstanding units','Unallocated units','Fresh free stock','Unconfirmed free stock','Network minimum shortage','Overdue requests','Due soon requests'],...radar.categories.map(c=>[c.category,c.outstanding,c.unmatched,c.freshAvailable,c.unconfirmedAvailable,c.networkGap,c.overdue,c.dueSoon]),[],['Zone','Category','Outstanding units','Unallocated units','Fresh free local stock','Unconfirmed free local stock','Local coverage gap (not network shortage)','Overdue requests','Due soon requests'],...radar.zones.map(c=>[c.zone,c.category,c.outstanding,c.unmatched,c.freshAvailable,c.unconfirmedAvailable,c.localGap,c.overdue,c.dueSoon])];return rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n')+'\r\n';}
