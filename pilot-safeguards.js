import {normalizedCapacity} from './storage/active-capacity.js';
import {requestLimitViolation} from './request-policy.js';
// Pilot-specific policy. Legacy workspaces do not acquire invented approvals.
import {NetworkError,LIVE_CATEGORIES} from './network-engine.js';
import {ZONES} from './geography.js';
import {redactPrivateDetails} from './intake.js';

const pilotFail=(status,message)=>{throw new NetworkError(status,message)};
const pilotId=()=>crypto.randomUUID();
const pilotTime=n=>typeof n==='number'?n:Date.parse(n);
const pilotISO=n=>new Date(pilotTime(n)).toISOString();
const pilotFuture=(v,n)=>Number.isFinite(Date.parse(v))&&Date.parse(v)>pilotTime(n);
const pilotAdmin=m=>{if(m.role!=='admin')pilotFail(403,'Only the workspace administrator may do this.')};
const pilotData=s=>s.pilot??={enabled:false,hubs:[],intakes:[],workers:[]};
const pilotAudit=(s,m,action,reference,n)=>{
  s.events??=[];s.events.unshift({id:pilotId(),time:pilotISO(n),actorRole:m.role,actorMemberId:m.id,action,reference});
  if(s.events.length>500)s.events.length=500;
};
function pilotText(v,max,label,optional=false){
  if(optional&&(v===undefined||v===''))return '';
  if(typeof v!=='string'||!v.trim()||v.trim().length>max||redactPrivateDetails(v.trim())!==v.trim())pilotFail(400,`Enter ${label} without private details (1–${max} characters).`);
  return v.trim();
}
function pilotReference(v,label='an internal evidence reference'){
  if(typeof v!=='string'||!/^[-A-Za-z0-9_.]{3,80}$/.test(v)||/^\d{5,}$/.test(v)||redactPrivateDetails(v)!==v||/\d{13}|\d{5}[-_.]\d{7}[-_.]\d|(?:^|[^0-9])(?:92[-_.]?)?0?3\d{2}[-_.]?\d{7}(?:$|[^0-9])/.test(v))pilotFail(400,`Enter ${label}, not identity numbers, uploaded documents, or personal contact details.`);
  return v;
}
function pilotCount(v,max=1000,min=1){if(!Number.isInteger(v)||v<min||v>max)pilotFail(400,`Enter an integer between ${min} and ${max}.`);return v;}
function pilotCategory(v){if(!LIVE_CATEGORIES.includes(v))pilotFail(400,'Choose a supported essential item.');return v;}
function pilotZone(v){if(!ZONES.includes(v))pilotFail(400,'Choose a supported Karachi neighborhood.');return v;}
function pilotProvider(s,m,id){
  const p=s.providers.find(x=>x.id===id);
  if(!p)pilotFail(404,'Provider not found.');
  if(m.role!=='admin'&&(m.role!=='provider'||m.entityId!==id))pilotFail(403,'Provider belongs to another organization.');
  return p;
}
function pilotHub(s,id){const h=s.pilot?.hubs?.find(x=>x.id===id);if(!h)pilotFail(404,'Public handoff hub not found.');return h;}
function pilotApprovedHub(s,id){const h=pilotHub(s,id);if(h.status!=='approved')pilotFail(409,'Choose an approved public handoff hub.');return h}
export function pilotAssertRequestHub(s,request){
  if(!request)pilotFail(409,'Request record is missing.');
  if(s.pilot?.enabled||request.hubId)pilotResolveHub(s,{hubId:request.hubId,zone:request.zone});
}
export function pilotGuestReferenceActive(s,request,now=Date.now()){
  if(!request?.guestAssisted)return true;
  const t=s.pilot?.intakes?.find(i=>i.id===request.assistedIntakeId&&i.requestId===request.id&&i.status==='guest-claimed');
  return !!t?.claimHash&&pilotFuture(t.claimExpiresAt,now)&&!t.claimRevokedAt;
}
export function pilotAssertGuestReference(s,request,now=Date.now()){
  if(!pilotGuestReferenceActive(s,request,now))pilotFail(409,'Recipient reference expired or revoked; arrange supervised recipient recovery before a new dispatch or handoff.');
}
export function pilotResolveHub(s,p){
  if(!p.hubId){
    if(s.pilot?.enabled)pilotFail(400,'Choose an approved public handoff hub; private addresses are not accepted.');
    return null;
  }
  const h=pilotApprovedHub(s,p.hubId);
  if(p.zone&&p.zone!==h.zone)pilotFail(400,'Pickup neighborhood must match the approved hub.');
  return {hubId:h.id,publicHub:h.name,zone:h.zone};
}
export function pilotProviderEligible(s,p,now=Date.now()){
  if(!s.pilot?.enabled)return true;
  const v=p.pilotVerification;
  return v?.status==='approved'&&(!v.submittedBy||s.members.some(m=>m.role==='provider'&&m.entityId===p.id&&m.id===v.submittedBy))&&!!v.contactName&&!!v.contactEmail&&!!v.reviewedBy&&!!v.reviewReference&&pilotFuture(v.expiresAt,now);
}
function pilotCommittedAllocations(s,p,category){
  return (s.allocations||[]).filter(a=>a.providerId===p.id&&a.category===category&&['reserved','accepted'].includes(a.status));
}
function pilotReservedQuantity(s,p,category){
  return pilotCommittedAllocations(s,p,category).reduce((n,a)=>n+a.qty,0);
}
function pilotSameBatch(s,p,category,q){
  return pilotCommittedAllocations(s,p,category).every(a=>a.batchId===q.batchId);
}
function pilotRememberStock(p,category,entry){
  p.pilotStockHistory??={};p.pilotStockHistory[category]??=[];
  const history=p.pilotStockHistory[category];history.push(entry);if(history.length>20)history.shift();
}
export function pilotAllocationBatch(s,p,category){
  return s.pilot?.enabled?p.pilotStock?.[category]?.batchId:undefined;
}
// One active, explicitly declared batch per provider/item category; not multi-batch genealogy.
// Provider attestation only: never displayed as independent inspection.
function pilotFreshDeclaration(p,category,now){
  const q=p.pilotStock?.[category];
  if(!q||q.condition!=='intact'||!q.confirmedBy||!q.reference||!q.batchId||!q.sourceReference||!Number.isFinite(Date.parse(q.confirmedAt))||pilotTime(now)-Date.parse(q.confirmedAt)>24*3600000||Date.parse(q.confirmedAt)>pilotTime(now)||((['ration packs','bottled water'].includes(category)||q.expiryAt)&&!pilotFuture(q.expiryAt,now)))return null;
  return q;
}
export function pilotStockEligible(s,p,category,now=Date.now()){
  if(!s.pilot?.enabled)return null;
  const q=pilotFreshDeclaration(p,category,now);
  if(!q||!pilotSameBatch(s,p,category,q))return 0;
  return Math.max(0,Math.min(p.stock?.[category]||0,q.safeQuantity)-pilotReservedQuantity(s,p,category));
}
export function pilotCommittedReady(s,p,category,now=Date.now()){
  if(!s.pilot?.enabled)return true;
  const q=pilotFreshDeclaration(p,category,now);
  return !!q&&pilotSameBatch(s,p,category,q)&&pilotProviderEligible(s,p,now)&&Math.min(p.stock?.[category]||0,q.safeQuantity)>=pilotReservedQuantity(s,p,category);
}
export function pilotStockChange(s,m,p,category,count,payload,now=Date.now()){
  if(!s.pilot?.enabled&&!payload.quality)return;
  if(!payload.quality){
    if(count!==0)pilotFail(400,'Confirm inventory safety and physical count.');
    p.pilotStock??={};
    const previous=p.pilotStock[category];
    if(pilotReservedQuantity(s,p,category)>0)pilotFail(409,'Resolve reservations before clearing a batch declaration.');
    if(previous)pilotRememberStock(p,category,{...previous,event:'cleared',recordedAt:pilotISO(now)});
    delete p.pilotStock[category];return;
  }
  const q=payload.quality;
  if(typeof q!=='object'||Array.isArray(q)||!['intact','damaged','unknown'].includes(q.condition)||q.physicallyConfirmed!==true)pilotFail(400,'Physically confirm stock and packaging condition.');
  const safeQuantity=pilotCount(q.safeQuantity,count,0);
  if(q.condition!=='intact'&&safeQuantity!==0)pilotFail(400,'Damaged or unknown condition stock cannot be declared safe.');
  let expiryAt=null;
  if(q.expiryAt){if(typeof q.expiryAt!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(q.expiryAt)||!Number.isFinite(Date.parse(q.expiryAt)))pilotFail(400,'Enter a valid expiry date.');expiryAt=new Date(q.expiryAt).toISOString();}
  if(safeQuantity>0&&(['ration packs','bottled water'].includes(category)||expiryAt)&&!pilotFuture(expiryAt,now))pilotFail(400,'Safe consumable stock needs a future expiry date.');
  // Always permit truthful quarantine reports, even below reservations.
  // Commitment readiness blocks accept/dispatch/pickup until reconciled.
  const reference=pilotReference(q.reference,'a stock declaration reference'),batchId=pilotReference(q.batchId,'a batch identifier'),sourceReference=pilotReference(q.sourceReference,'a stock source reference');
  p.pilotStock??={};const previous=p.pilotStock[category];
  if(pilotReservedQuantity(s,p,category)>0&&(!previous||previous.batchId!==batchId||previous.sourceReference!==sourceReference))pilotFail(409,'Resolve active reservations before changing batch identity or source.');
  if(previous?.batchId===batchId&&previous.sourceReference!==sourceReference)pilotFail(409,'A batch identifier cannot be reassigned to another source.');
  if(previous?.batchId===batchId&&previous.expiryAt&&(!expiryAt||Date.parse(expiryAt)>Date.parse(previous.expiryAt)))pilotFail(409,'Keep the earliest recorded expiry for this batch.');
  if(previous&&previous.batchId!==batchId&&(p.stock?.[category]||0)>0)pilotFail(409,'Reconcile the current batch to zero on-hand before recording another batch for this item.');
  if((!previous||previous.batchId!==batchId)&&((s.allocations||[]).some(a=>a.providerId===p.id&&a.category===category&&a.batchId===batchId)||(p.pilotStockHistory?.[category]||[]).some(q=>q.batchId===batchId)))pilotFail(409,'Use a new batch identifier; previously retired identifiers cannot be reused.');
  p.pilotStock[category]={batchId,sourceReference,condition:q.condition,safeQuantity,expiryAt,reference,confirmedAt:pilotISO(now),confirmedBy:m.id};
  pilotRememberStock(p,category,{...p.pilotStock[category],event:'declaration',onHand:count,recordedAt:pilotISO(now)});
}
export function pilotStockPickup(s,p,category,qty,now=Date.now()){
  if(!s.pilot?.enabled)return;
  const q=pilotFreshDeclaration(p,category,now);
  // Reservations subtract from matching availability, but pickup consumes stock already reserved.
  if(!q||q.safeQuantity<qty)pilotFail(409,'Stock safety or freshness changed; resolve before pickup.');
  q.safeQuantity-=qty;
  pilotRememberStock(p,category,{...q,event:'pickup',pickedUpQuantity:qty,onHand:Math.max(0,(p.stock?.[category]||0)-qty),recordedAt:pilotISO(now)});
}
const pilotWorker=(s,m)=>m.role==='admin'||!!s.pilot?.workers?.includes(m.id);
async function pilotHash(v){const a=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));return Array.from(a,b=>b.toString(16).padStart(2,'0')).join('')}
function pilotIntake(s,id){const t=s.pilot?.intakes?.find(x=>x.id===id);if(!t)pilotFail(404,'Intake not found.');return t;}
const PILOT_RECOVERY_TTL=24*60*60000;
function pilotRecoverableIntake(s,t,now){
  if(!['pending-recipient','guest-claimed'].includes(t.status))pilotFail(409,'Only an active accountless or unclaimed intake can be recovered.');
  if(t.status==='pending-recipient'&&t.neededBy&&!pilotFuture(t.neededBy,now))pilotFail(409,'The pending intake deadline passed. Create a new request after reviewing the actual need.');
  if(t.status==='guest-claimed'){
    const r=s.requests.find(r=>r.id===t.requestId&&r.guestAssisted);
    if(!r||!['open','dispatched'].includes(r.status))pilotFail(409,'The assisted request is no longer active.');
  }
}
function pilotInvalidateIntakeReceipt(s,t){
  for(const mission of s.missions||[])if(mission.requestId===t.requestId&&!['cancelled','delivered','partially-delivered'].includes(mission.status))delete mission.code;
}
function pilotRecordRecovery(t,event){
  t.recoveryHistory??=[];t.recoveryHistory.push(event);if(t.recoveryHistory.length>20)t.recoveryHistory.shift();
}
function pilotReferenceState(t,now){
  if(!['pending-recipient','guest-claimed'].includes(t.status))return 'not-applicable';
  if(t.claimRevokedAt||!t.claimHash)return 'revoked';
  return pilotFuture(t.claimExpiresAt,now)?'active':'expired';
}
export async function pilotAction(s,m,action,p={},now=Date.now()){
  if(!action.startsWith('pilot.'))return null;
  const date=pilotISO(now);
  switch(action){
    case 'pilot.enable':{
      pilotAdmin(m);
      if(s.pilot?.enabled)return {enabled:true};
      if(s.requests.some(r=>['open','dispatched'].includes(r.status))||s.allocations.some(a=>['reserved','accepted','picked-up'].includes(a.status)))pilotFail(409,'Resolve all outstanding legacy requests and allocations before enabling strict pilot safeguards.');
      pilotData(s).enabled=true;pilotAudit(s,m,action,s.id,now);return {enabled:true};
    }
    case 'pilot.hub.create':{
      pilotAdmin(m);
      if(!['community-centre','municipal-centre','clinic','school','registered-charity','public-market'].includes(p.placeType))pilotFail(400,'Choose a non-residential public facility.');
      const h={id:pilotId(),name:pilotText(p.name,80,'public facility name'),zone:pilotZone(p.zone),placeType:p.placeType,status:'pending',createdAt:date,createdBy:m.id};
      const d=pilotData(s);if(d.hubs.length>=100)pilotFail(409,'Hub capacity reached.');
      if(d.hubs.some(x=>x.name.toLowerCase()===h.name.toLowerCase()&&x.zone===h.zone))pilotFail(409,'This public hub already exists.');
      d.hubs.push(h);pilotAudit(s,m,action,h.id,now);return {id:h.id,status:h.status};
    }
    case 'pilot.hub.review':{
      pilotAdmin(m);const h=pilotHub(s,p.hubId);
      if(!['approved','rejected','suspended'].includes(p.decision))pilotFail(400,'Choose a hub review decision.');
      if(h.status===p.decision)pilotFail(409,'Review status already recorded.');
      if(p.decision==='approved'&&p.publicAccessConfirmed!==true)pilotFail(400,'Confirm lawful public access and non-residential handoff arrangements.');
      const ref=pilotReference(p.reviewReference,'a facility permission review reference');
      h.status=p.decision;h.reviewedAt=date;h.reviewedBy=m.id;h.reviewReference=ref;
      pilotAudit(s,m,action+'.'+p.decision,h.id,now);
      const affectedRequestIds=p.decision==='approved'?[]:s.requests.filter(r=>r.hubId===h.id&&['open','dispatched'].includes(r.status)).map(r=>r.id);
      return {id:h.id,status:h.status,affectedRequestIds};
    }
    case 'pilot.provider.submit':{
      if(m.role!=='provider')pilotFail(403,'The provider must submit its own verification.');
      const provider=pilotProvider(s,m,p.providerId);
      if(provider.pilotVerification?.status==='pending'&&provider.pilotVerification.submittedBy===m.id)pilotFail(409,'A verification submission is already pending.');
      if(!['charity','government','business','community-organization','institution'].includes(p.organizationType))pilotFail(400,'Choose an organization type.');
      const organizationName=pilotText(p.organizationName,100,'organization name'),evidenceReference=pilotReference(p.evidenceReference);
      const contactName=pilotText(p.contactName,100,'authorized contact name');
      const contactEmail=typeof p.contactEmail==='string'?p.contactEmail.trim().toLowerCase():'';
      if(contactEmail.length>254||!/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/i.test(contactEmail))pilotFail(400,'Enter the authorized contact’s professional email address.');
      const refs=p.additionalEvidenceReferences??[];
      if(!Array.isArray(refs)||refs.length>4)pilotFail(400,'Use up to four additional internal evidence references.');
      const additionalEvidenceReferences=[...new Set(refs.map(r=>pilotReference(r)).filter(r=>r!==evidenceReference))];
      if(provider.pilotVerification){provider.pilotVerificationHistory??=[];provider.pilotVerificationHistory.push({...provider.pilotVerification});if(provider.pilotVerificationHistory.length>20)provider.pilotVerificationHistory.shift();}
      provider.pilotVerification={status:'pending',organizationType:p.organizationType,organizationName,contactName,contactEmail,evidenceReference,additionalEvidenceReferences,submittedAt:date,submittedBy:m.id};
      pilotAudit(s,m,action,provider.id,now);return {id:provider.id,status:'pending'};
    }
    case 'pilot.provider.review':{
      pilotAdmin(m);const provider=pilotProvider(s,m,p.providerId),v=provider.pilotVerification;
      if(!v||provider.retiredAt||!s.members.some(x=>x.role==='provider'&&x.entityId===provider.id&&(!v.submittedBy||x.id===v.submittedBy)))pilotFail(409,'The active provider representative must submit verification evidence first.');
      if(!['approved','rejected','suspended'].includes(p.decision))pilotFail(400,'Choose a verification decision.');
      if(m.id===v.submittedBy)pilotFail(403,'Submission and verification must be independent.');
      if((p.decision==='approved'||p.decision==='rejected')&&v.status!=='pending')pilotFail(409,'A pending submission is required for approval or rejection.');
      if(p.decision==='suspended'&&v.status==='suspended')pilotFail(409,'Provider already suspended.');
      const ref=pilotReference(p.reviewReference,'an independent review reference');
      let expiresAt=null;
      if(p.decision==='approved'){
        if(p.evidenceReviewed!==true||!pilotFuture(p.expiresAt,now)||Date.parse(p.expiresAt)>pilotTime(now)+366*86400000)pilotFail(400,'Confirm actual evidence review and enter an expiry within 366 days.');
        expiresAt=new Date(p.expiresAt).toISOString();
      }
      provider.pilotVerificationHistory??=[];provider.pilotVerificationHistory.push({...v});if(provider.pilotVerificationHistory.length>20)provider.pilotVerificationHistory.shift();
      Object.assign(v,{status:p.decision,reviewedBy:m.id,reviewedAt:date,reviewReference:ref,expiresAt});pilotAudit(s,m,action+'.'+v.status,provider.id,now);return {id:provider.id,status:v.status,expiresAt};
    }
    case 'pilot.worker.authorize':{
      pilotAdmin(m);const worker=s.members.find(x=>x.id===p.memberId);
      if(!worker||!['citizen','observer','provider'].includes(worker.role)||typeof p.authorized!=='boolean')pilotFail(400,'Choose a member eligible to assist intake.');
      const d=pilotData(s);d.workers=d.workers.filter(x=>x!==worker.id);if(p.authorized)d.workers.push(worker.id);
      pilotAudit(s,m,action,worker.id,now);return {memberId:worker.id,authorized:p.authorized};
    }
    case 'pilot.intake.create':{
      if(!pilotWorker(s,m))pilotFail(403,'You are not authorized to assist intake.');
      const h=pilotApprovedHub(s,p.hubId),category=pilotCategory(p.category),quantity=pilotCount(p.quantity),d=pilotData(s);
      const submissionRef=pilotReference(p.submissionReference,'a unique intake reference');
      if(d.intakes.some(t=>t.submittedBy===m.id&&t.submissionReference===submissionRef))pilotFail(409,'This intake reference has already been submitted.');
      const neededBy=p.neededBy||null;
      if(neededBy&&(!pilotFuture(neededBy,now)||typeof neededBy!=='string'))pilotFail(400,'Enter a future delivery deadline.');
      if(normalizedCapacity(s,'intakes')>=200)pilotFail(409,'Assisted intake capacity reached.');
      const claimReference=pilotId()+pilotId(),id=pilotId(),claimHash=await pilotHash(s.id+'|'+claimReference);
      const t={id,status:'pending-recipient',submittedBy:m.id,submittedAt:date,submissionReference:submissionRef,hubId:h.id,category,quantity,neededBy:neededBy?new Date(neededBy).toISOString():null,claimHash,claimExpiresAt:new Date(pilotTime(now)+7*86400000).toISOString()};
      d.intakes.push(t);pilotAudit(s,m,action,id,now);return {id,status:t.status,claimReference,claimExpiresAt:t.claimExpiresAt};
    }
    case 'pilot.intake.claim':{
      if(m.role!=='citizen'||pilotWorker(s,m))pilotFail(403,'An independent signed-in recipient must claim assisted intake.');
      if(typeof p.claimReference!=='string'||!/^[-a-f0-9]{72}$/.test(p.claimReference))pilotFail(400,'Enter a valid recipient claim reference.');
      const hash=await pilotHash(s.id+'|'+p.claimReference),t=s.pilot?.intakes?.find(i=>i.claimHash===hash&&i.status==='pending-recipient');
      if(!t||t.submittedBy===m.id||!pilotFuture(t.claimExpiresAt,now))pilotFail(409,'Intake claim is unavailable or expired.');
      const h=pilotApprovedHub(s,t.hubId);
      if(t.neededBy&&!pilotFuture(t.neededBy,now))pilotFail(409,'The intake deadline has passed; request a new intake.');
      if(normalizedCapacity(s,'requests')>=200)pilotFail(409,'Request capacity reached.');
      const r={id:pilotId(),requesterId:m.userId,category:t.category,quantity:t.quantity,zone:h.zone,publicHub:h.name,hubId:h.id,description:'',neededBy:t.neededBy,status:'open',createdAt:date,assistedIntakeId:t.id};
      const violation=requestLimitViolation(s,r);if(violation)pilotFail(409,violation);s.requests.push(r);t.status='claimed';t.requestId=r.id;t.claimedAt=date;delete t.claimHash;delete t.recovery;pilotAudit(s,m,action,t.id,now);return {id:r.id,requestId:r.id,status:'claimed'};
    }
    case 'pilot.intake.recoveryRequest':{
      pilotAdmin(m);const t=pilotIntake(s,p.intakeId);pilotRecoverableIntake(s,t,now);
      const verifier=s.members.find(x=>x.id===p.verifierMemberId);
      if(!verifier||verifier.role==='admin'||!pilotWorker(s,verifier)||verifier.id===t.submittedBy)pilotFail(400,'Assign an independently authorized worker, not the original submitter or coordinator.');
      t.recovery={id:pilotId(),verifierMemberId:verifier.id,requestedAt:date,requestedBy:m.id};
      pilotRecordRecovery(t,{action:'requested',...t.recovery});pilotAudit(s,m,action,t.id,now);
      return {id:t.id,recoveryRequested:true};
    }
    case 'pilot.intake.recoveryAttest':{
      const t=pilotIntake(s,p.intakeId);pilotRecoverableIntake(s,t,now);
      const rec=t.recovery;
      if(m.role==='admin'||!pilotWorker(s,m)||m.id===t.submittedBy||rec?.verifierMemberId!==m.id)pilotFail(403,'Only the assigned independent authorized worker may attest actual recipient recovery.');
      if(rec.attestedAt||pilotTime(now)-Date.parse(rec.requestedAt)>PILOT_RECOVERY_TTL||Date.parse(rec.requestedAt)>pilotTime(now))pilotFail(409,'A fresh unused recovery assignment is required.');
      if(p.verifiedInPerson!==true)pilotFail(400,'Confirm that the actual recipient attended and identity/entitlement was checked under the coordinator’s offline procedure. Do not store identity documents.');
      const ref=pilotReference(p.verificationReference,'an internal offline recipient verification reference');rec.attestedAt=date;rec.verificationReference=ref;
      pilotRecordRecovery(t,{action:'attested',...rec});pilotAudit(s,m,action,t.id,now);
      return {id:t.id,attested:true};
    }
    case 'pilot.intake.renew':{
      pilotAdmin(m);const t=pilotIntake(s,p.intakeId);pilotRecoverableIntake(s,t,now);
      const rec=t.recovery,verifier=s.members.find(x=>x.id===rec?.verifierMemberId);
      if(p.confirmed!==true||!rec?.attestedAt||rec.consumedAt||!verifier||verifier.role==='admin'||!pilotWorker(s,verifier)||verifier.id===t.submittedBy||pilotTime(now)-Date.parse(rec.attestedAt)>PILOT_RECOVERY_TTL||Date.parse(rec.attestedAt)>pilotTime(now))pilotFail(409,'A fresh, independent, authorized in-person recipient attestation and coordinator confirmation are required.');
      const claimReference=pilotId()+pilotId();
      t.claimHash=await pilotHash(s.id+'|'+claimReference);
      t.claimExpiresAt=new Date(pilotTime(now)+7*86400000).toISOString();delete t.claimRevokedAt;
      rec.consumedAt=date;rec.renewedBy=m.id;
      pilotInvalidateIntakeReceipt(s,t);
      pilotRecordRecovery(t,{action:'renewed',...rec});pilotAudit(s,m,action,t.id,now);return {id:t.id,claimReference,claimExpiresAt:t.claimExpiresAt,status:t.status};
    }
    case 'pilot.intake.revokeReference':{
      pilotAdmin(m);const t=pilotIntake(s,p.intakeId);pilotRecoverableIntake(s,t,now);
      if(!['lost-or-exposed','recipient-request','security-concern','other'].includes(p.reason))pilotFail(400,'Choose a supported reference revocation reason.');
      if(t.claimRevokedAt)pilotFail(409,'Reference is already revoked.');
      delete t.claimHash;t.claimRevokedAt=date;delete t.recovery;
      pilotInvalidateIntakeReceipt(s,t);pilotRecordRecovery(t,{action:'revoked',reason:p.reason,recordedAt:date,actorMemberId:m.id});pilotAudit(s,m,action,t.id,now);
      return {id:t.id,referenceStatus:'revoked'};
    }
    case 'pilot.intake.cancel':{
      const t=pilotIntake(s,p.intakeId);if(m.role!=='admin'&&t.submittedBy!==m.id)pilotFail(403,'Intake belongs to another worker.');
      if(t.status!=='pending-recipient')pilotFail(409,'Only pending intake may be cancelled.');
      delete t.claimHash;delete t.recovery;t.status='cancelled';t.cancelledAt=date;pilotAudit(s,m,action,t.id,now);return {id:t.id,status:t.status};
    }
    default:pilotFail(400,'Unsupported pilot safeguard action.');
  }
}
export function pilotView(s,m,now=Date.now()){
  const d=s.pilot||{},admin=m.role==='admin',workers=d.workers||[];
  const hubs=(d.hubs||[]).filter(h=>admin||h.status==='approved').map(h=>admin?{...h}:{id:h.id,name:h.name,zone:h.zone,placeType:h.placeType,status:h.status});
  const verifications=s.providers.filter(p=>admin||(m.role==='provider'&&m.entityId===p.id)).map(p=>{
    const old=p.pilotVerification,v=admin||!old?.submittedBy||old.submittedBy===m.id?old:null;return {providerId:p.id,providerName:p.name,verification:v?{...v,displayStatus:v.status==='approved'&&!pilotFuture(v.expiresAt,now)?'expired':v.status}:null,history:admin?(p.pilotVerificationHistory||[]):[],stockHistory:p.pilotStockHistory||{},stockQuality:Object.fromEntries(Object.entries(p.pilotStock||{}).map(([category,q])=>[category,{...q,onHand:p.stock?.[category]||0,reservedQuantity:pilotReservedQuantity(s,p,category),pickedUpQuantity:(s.allocations||[]).filter(a=>a.providerId===p.id&&a.category===category&&a.batchId===q.batchId&&['picked-up','delivered'].includes(a.status)).reduce((n,a)=>n+a.qty,0),remainingSafeQuantity:Math.max(0,Math.min(p.stock?.[category]||0,q.safeQuantity)),eligibleQuantity:pilotStockEligible(s,p,category,now),history:p.pilotStockHistory?.[category]||[]}]))};
  });
  const intakes=(d.intakes||[]).filter(t=>admin||t.submittedBy===m.id||(pilotWorker(s,m)&&t.recovery?.verifierMemberId===m.id&&!t.recovery?.consumedAt)).map(t=>{
    const {claimHash,recoveryHistory,recovery,...rest}=t,referenceStatus=pilotReferenceState(t,now);
    if(!admin&&t.submittedBy!==m.id)return {id:t.id,category:t.category,quantity:t.quantity,hubId:t.hubId,status:t.status,referenceStatus,recovery:{id:recovery.id,verifierMemberId:recovery.verifierMemberId,requestedAt:recovery.requestedAt,attestedAt:recovery.attestedAt}};
    return {...rest,status:t.status==='pending-recipient'&&referenceStatus==='expired'?'expired':t.status,referenceStatus,...(admin?{recovery,recoveryHistory:recoveryHistory||[]}:{} )};
  });
  return {enabled:d.enabled===true,hubs,verifications,intakes,workerAuthorized:pilotWorker(s,m), ...(admin?{workers:[...workers]}:{})};
}

// Printed high-entropy reference allows a household without an account to use
// a shared community-centre device. Bearer possession is not independent ID proof.
export async function pilotGuestIntake(s,p,now=Date.now()){
 if(!s.pilot?.enabled||typeof p.claimReference!=='string'||!/^[-a-f0-9]{72}$/.test(p.claimReference))pilotFail(404,'Assisted request reference unavailable.');
 const hash=await pilotHash(s.id+'|'+p.claimReference);
 const t=s.pilot?.intakes?.find(i=>i.claimHash===hash&&!i.claimRevokedAt&&['pending-recipient','guest-claimed'].includes(i.status)&&pilotFuture(i.claimExpiresAt,now));
 if(!t)pilotFail(404,'Assisted request reference unavailable.');
 if(p.action==='activate'&&t.status==='pending-recipient'){
   const h=pilotApprovedHub(s,t.hubId);
   if(t.neededBy&&!pilotFuture(t.neededBy,now))pilotFail(409,'The intake deadline has passed. Ask the worker for another intake.');
   if(normalizedCapacity(s,'requests')>=200)pilotFail(409,'Request capacity reached.');
   const r={id:pilotId(),requesterId:null,guestAssisted:true,assistedIntakeId:t.id,category:t.category,quantity:t.quantity,zone:h.zone,publicHub:h.name,hubId:h.id,description:'',neededBy:t.neededBy,status:'open',createdAt:pilotISO(now)};
   s.requests.push(r);t.status='guest-claimed';t.requestId=r.id;t.claimedAt=pilotISO(now);
   pilotAudit(s,{id:null,role:'guest-recipient'},'pilot.intake.guest-activated',t.id,now);
 }
 const r=t.requestId?s.requests.find(x=>x.id===t.requestId&&x.guestAssisted===true):null;
 if(t.status==='guest-claimed'&&!r)pilotFail(409,'Assisted request needs coordinator review.');
 return {intake:t,request:r};
}
