// Persist decision and notification intent together. Delivery is deliberately
// at-least-reviewable, not exactly-once: provider idempotency has a finite TTL.
import {NetworkError} from './network-engine.js';
import {mailOutcomeOf,MailTransportError} from './mail-service.js';
const OUTBOX_LIMIT=300,OUTBOX_LEASE_MS=30000,OUTBOX_RETENTION_MS=30*86400000;
const outboxTerminal=new Set(['sent','obsolete','exhausted']);
function outboxError(status,message){throw new NetworkError(status,message)}
const outboxDate=now=>new Date(now).toISOString();
function outboxEffectiveStatus(item,now=Date.now()){
 if(item.status==='sending'&&(!Number.isFinite(Date.parse(item.leaseExpiresAt||''))||Date.parse(item.leaseExpiresAt)<=now))return 'uncertain';
 return item.status;
}
function outboxApplication(s,id){return s.onboarding?.applications?.find(a=>a.id===id)}
function outboxPrune(s,now=Date.now()){
 s.notificationOutbox??=[];
 // Retain terminal results for 30d when space allows. Stale/obsolete notices
 // need no delivery; abandon rather than silently retry an old decision.
 for(const e of s.notificationOutbox){
  if(e.status==='sending'&&outboxEffectiveStatus(e,now)==='uncertain'){e.status='uncertain';e.uncertainAt=outboxDate(now);delete e.claimId;delete e.leaseExpiresAt}
  if(!outboxTerminal.has(e.status)){
   const a=outboxApplication(s,e.applicationId);
   const active=s.members.some(m=>m.userId===e.recipientId&&m.role===e.role&&(!a?.memberId||m.id===a.memberId));
   if(!a||a.status!==e.decision||(e.decision==='approved'&&!active)){
    if(e.status!=='sending'){e.status='obsolete';e.finishedAt=outboxDate(now)}
   }
   else if((now-Date.parse(e.createdAt)>=OUTBOX_RETENTION_MS||e.attempts>=5&&e.status!=='uncertain')&&e.status!=='sending'){e.status='exhausted';e.finishedAt=outboxDate(now)}
  }
 }
 s.notificationOutbox=s.notificationOutbox.filter(e=>!outboxTerminal.has(e.status)||now-Date.parse(e.sentAt||e.finishedAt||e.createdAt)<OUTBOX_RETENTION_MS);
 while(s.notificationOutbox.length>=OUTBOX_LIMIT){
  const index=s.notificationOutbox.findIndex(e=>outboxTerminal.has(e.status));
  if(index<0)break;
  s.notificationOutbox.splice(index,1);
 }
}
export function queueApplicationDecision(s,application){
 if(!application?.userId?.startsWith('email:'))return {notificationStatus:'not-applicable'};
 outboxPrune(s);
 const existing=s.notificationOutbox.find(e=>e.applicationId===application.id);
 if(existing)return {notificationId:existing.id,notificationStatus:outboxEffectiveStatus(existing)};
 // Notification delivery does not control membership. Persist the deferred
 // intent on the decision record itself; the admin can queue it when capacity returns.
 if(s.notificationOutbox.length>=OUTBOX_LIMIT){
  application.notificationStatus='deferred';
  return {notificationStatus:'deferred'};
 }
 const id=crypto.randomUUID();
 s.notificationOutbox.push({id,applicationId:application.id,recipientId:application.userId,role:application.role,decision:application.status,status:'pending',attempts:0,createdAt:new Date().toISOString()});
 delete application.notificationStatus;
 return {notificationId:id,notificationStatus:'pending'};
}
export function approvalOutboxAdmin(s,uid){
 if(!s.members.some(m=>m.userId===uid&&m.role==='admin'))return [];
 const queued=(s.notificationOutbox||[]).map(({recipientId,providerMessageId,claimId,...e})=>({...e,status:outboxEffectiveStatus(e)}));
 const deferred=(s.onboarding?.applications||[]).filter(a=>a.notificationStatus==='deferred'&&!queued.some(e=>e.applicationId===a.id)).map(a=>({id:a.id,applicationId:a.id,role:a.role,decision:a.status,status:'deferred',attempts:0,createdAt:a.reviewedAt||a.createdAt}));
 return [...deferred,...queued];
}
export function approvalOutboxRetry(s,uid,payload){
 if(!s.members.some(m=>m.userId===uid&&m.role==='admin'))outboxError(403,'Only the coordinator can retry notifications.');
 const item=(s.notificationOutbox||[]).find(e=>e.id===payload.notificationId);
 if(!item){
  const deferred=outboxApplication(s,payload.notificationId);
  if(!deferred||deferred.notificationStatus!=='deferred'||!['approved','rejected'].includes(deferred.status))outboxError(409,'Notification unavailable.');
  return queueApplicationDecision(s,deferred);
 }
 const status=outboxEffectiveStatus(item);
 if(!['pending','failed','uncertain'].includes(status))outboxError(409,'This notification cannot be retried.');
 if(item.attempts>=5)outboxError(409,'Notification retry limit reached. Review provider records before making further contact.');
 if(item.nextAttemptAt&&Date.parse(item.nextAttemptAt)>Date.now())outboxError(429,'Wait before retrying.');
 if(status==='uncertain'&&payload.confirmDuplicateRisk!==true)outboxError(409,'Check the mail provider delivery records, then explicitly acknowledge the duplicate delivery risk before retrying.');
 return {notificationId:item.id,allowUncertain:status==='uncertain'};
}
async function updateOutbox(store,id,itemId,fn){
 for(let i=0;i<6;i++){
  const row=await store.get(id);if(!row)return false;
  const state=structuredClone(row.state),item=(state.notificationOutbox||[]).find(e=>e.id===itemId);
  if(!item||!fn(item,state))return false;
  if(await store.save(id,row.revision,state))return true;
 }
 return false;
}
function outboxEligible(item,allowUncertain,now=Date.now()){
 const status=outboxEffectiveStatus(item,now);
 return (['pending','failed'].includes(status)||(allowUncertain&&status==='uncertain'))&&item.attempts<5&&(!item.nextAttemptAt||Date.parse(item.nextAttemptAt)<=now);
}
function outboxCurrentDecision(state,e){
 const a=outboxApplication(state,e.applicationId);
 return a&&a.status===e.decision&&(e.decision!=='approved'||state.members.some(m=>m.userId===e.recipientId&&m.role===e.role&&(!a.memberId||m.id===a.memberId)));
}
export async function flushApprovalNotification(store,id,{mailer,lookup,publicOrigin,notificationId,allowUncertain=false}={}){
 if(!mailer||typeof lookup!=='function'||!publicOrigin)return {status:'not-configured'};
 const row=await store.get(id);if(!row)return {status:'not-found'};
 const item=(row.state.notificationOutbox||[]).find(e=>(notificationId?e.id===notificationId:true)&&outboxEligible(e,allowUncertain));
 if(!item)return {status:'no-pending'};
 const claimId=crypto.randomUUID();
 const claim=await updateOutbox(store,id,item.id,(e,state)=>{
  if(!outboxEligible(e,allowUncertain))return false;
  const now=Date.now();
  if(!outboxCurrentDecision(state,e)){e.status='obsolete';e.finishedAt=outboxDate(now);return true}
  e.status='sending';e.attempts++;e.claimId=claimId;e.claimedAt=outboxDate(now);e.leaseExpiresAt=outboxDate(now+OUTBOX_LEASE_MS);return true;
 });
 if(!claim)return {status:'conflict'};
 const latest=await store.get(id),claimed=latest?.state.notificationOutbox?.find(e=>e.id===item.id);
 if(claimed?.status!=='sending')return {status:'obsolete'};
 if(claimed.claimId!==claimId)return {status:'conflict'};
 const finish=async(status,more={})=>{
  let persisted=false;
  try{persisted=await updateOutbox(store,id,item.id,e=>{
   if(e.status!=='sending'||e.claimId!==claimId)return false;
   Object.assign(e,{status,...more});delete e.claimId;delete e.leaseExpiresAt;return true;
  })}catch{}
  return persisted;
 };
 let account;
 try{account=await lookup(claimed.recipientId)}catch{
  return {status:await finish('failed',{nextAttemptAt:outboxDate(Date.now()+60000)})?'failed':'uncertain'};
 }
 if(!account?.emailVerified||!account.email){
  return {status:await finish('pending',{nextAttemptAt:outboxDate(Date.now()+60000),attempts:Math.max(0,claimed.attempts-1)})?'awaiting-verified-email':'uncertain'};
 }
 // Recheck approval just before provider I/O; a revoked or replaced membership
 // must not initiate a stale access notice. Mail already accepted cannot be recalled.
 const current=await store.get(id),currentItem=current?.state.notificationOutbox?.find(e=>e.id===item.id);
 if(currentItem?.claimId!==claimId||!outboxCurrentDecision(current.state,currentItem)){
  return {status:await finish('obsolete',{finishedAt:outboxDate(Date.now())})?'obsolete':'uncertain'};
 }
 if(Date.parse(currentItem.leaseExpiresAt)<=Date.now())return {status:'uncertain'};
 const approved=claimed.decision==='approved',link=publicOrigin+'/login?'+new URLSearchParams({role:claimed.role,workspace:id});
 const subject=approved?'MadadMesh: your application is approved':'MadadMesh: application decision';
 const body=approved?'Your request has been approved. Sign in to view your current authorized access.\n\n'+link:'Your application was reviewed and was not approved. Sign in to view your current decision.\n\n'+link;
 try{
  const result=await mailer({to:account.email,subject,text:body,idempotencyKey:'madadmesh-application-'+claimed.id});
  if(!result?.accepted)throw new MailTransportError(result?.accepted===false?'definitive':'uncertain');
  // Only report accepted when acceptance itself was durably recorded. If the
  // final CAS loses, the lease expires to uncertain and must be reviewed.
  const durable=await finish('sent',{sentAt:outboxDate(Date.now()),providerMessageId:result.messageId||null});
  return {status:durable?'accepted':'uncertain'};
 }catch(e){
  const outcome=mailOutcomeOf(e),status=outcome==='definitive'?'failed':'uncertain';
  const durable=await finish(status,{nextAttemptAt:outboxDate(Date.now()+60000),...(status==='uncertain'?{uncertainAt:outboxDate(Date.now())}:{})});
  return {status:durable?status:'uncertain'};
 }
}
