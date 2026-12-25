// Application decision outbox is persisted in the same workspace CAS as approval.
// Email is resolved from a verified account only after the review is committed.
import {NetworkError} from './network-engine.js';
function outboxError(status,message){throw new NetworkError(status,message)}
export function queueApplicationDecision(s,application){
 if(!application?.userId?.startsWith('email:'))return;
 s.notificationOutbox??=[];
 if(s.notificationOutbox.some(e=>e.applicationId===application.id))return;
 s.notificationOutbox=s.notificationOutbox.filter(e=>e.status!=='sent'||Date.now()-Date.parse(e.sentAt||'')<30*86400000);
 if(s.notificationOutbox.length>=300)outboxError(409,'Notification backlog is full. Contact the coordinator before reviewing further applications.');
 s.notificationOutbox.push({id:crypto.randomUUID(),applicationId:application.id,recipientId:application.userId,role:application.role,decision:application.status,status:'pending',attempts:0,createdAt:new Date().toISOString()});
}
export function approvalOutboxAdmin(s,uid){
 if(!s.members.some(m=>m.userId===uid&&m.role==='admin'))return [];
 return (s.notificationOutbox||[]).map(({recipientId,providerMessageId,...e})=>e);
}
export function approvalOutboxRetry(s,uid,payload){
 if(!s.members.some(m=>m.userId===uid&&m.role==='admin'))outboxError(403,'Only the coordinator can retry notifications.');
 const item=(s.notificationOutbox||[]).find(e=>e.id===payload.notificationId);
 if(!item||!['pending','failed'].includes(item.status))outboxError(409,'This notification cannot be retried.');
 if(item.attempts>=5)outboxError(409,'Notification retry limit reached. Contact the administrator.');
 if(item.nextAttemptAt&&Date.parse(item.nextAttemptAt)>Date.now())outboxError(429,'Wait before retrying.');
 return {notificationId:item.id};
}
async function updateOutbox(store,id,itemId,fn){
 for(let i=0;i<3;i++){const row=await store.get(id);if(!row)return false;const state=structuredClone(row.state);const item=(state.notificationOutbox||[]).find(e=>e.id===itemId);if(!item||!fn(item,state))return false;if(await store.save(id,row.revision,state))return true}return false;
}
export async function flushApprovalNotification(store,id,{mailer,lookup,publicOrigin,notificationId}={}){
 if(!mailer||typeof lookup!=='function'||!publicOrigin)return {status:'not-configured'};
 const row=await store.get(id);if(!row)return {status:'not-found'};
 const item=(row.state.notificationOutbox||[]).find(e=>(notificationId?e.id===notificationId:true)&&['pending','failed'].includes(e.status)&&e.attempts<5&&(!e.nextAttemptAt||Date.parse(e.nextAttemptAt)<=Date.now()));
 if(!item)return {status:'no-pending'};
 // A stale approval cannot send an access promise after the membership has been revoked.
 const claim=await updateOutbox(store,id,item.id,(e,state)=>{
  if(!['pending','failed'].includes(e.status)||e.attempts>=5||(e.nextAttemptAt&&Date.parse(e.nextAttemptAt)>Date.now()))return false;
  const application=state.onboarding?.applications?.find(a=>a.id===e.applicationId);
  const active=state.members.some(m=>m.userId===e.recipientId&&m.role===e.role);
  if(!application||application.status!==e.decision||(e.decision==='approved'&&!active)){e.status='obsolete';e.finishedAt=new Date().toISOString();return true}
  e.status='sending';e.attempts++;e.claimedAt=new Date().toISOString();return true;
 });
 if(!claim)return {status:'conflict'};
 const latest=await store.get(id);const claimed=latest?.state.notificationOutbox?.find(e=>e.id===item.id);
 if(claimed?.status!=='sending')return {status:'obsolete'};
 try{
  const account=await lookup(claimed.recipientId);
  if(!account?.emailVerified||!account.email){
   await updateOutbox(store,id,item.id,e=>{if(e.status!=='sending')return false;e.status='pending';e.nextAttemptAt=new Date(Date.now()+60000).toISOString();return true});
   return {status:'awaiting-verified-email'};
  }
  const approved=claimed.decision==='approved';const link=publicOrigin+'/login?'+new URLSearchParams({role:claimed.role,workspace:id});
  const subject=approved?'MadadMesh: your application is approved':'MadadMesh: application decision';
  const body=approved?'Your request has been approved. You can now sign in to access your authorized role.\n\n'+link:'Your application has been reviewed and was not approved. You can sign in to view the decision.\n\n'+link;
  const result=await mailer({to:account.email,subject,text:body,idempotencyKey:'madadmesh-application-'+claimed.id});
  if(!result?.accepted)throw Error('Email not accepted');
  await updateOutbox(store,id,item.id,e=>{if(e.status!=='sending')return false;e.status='sent';e.sentAt=new Date().toISOString();e.providerMessageId=result.messageId||null;return true});
  return {status:'accepted'};
 }catch{
  // An ambiguous timeout may have delivered the message. No automatic resend:
  // coordinator must review and retry explicitly with the same idempotency key.
  await updateOutbox(store,id,item.id,e=>{if(e.status!=='sending')return false;e.status='failed';e.nextAttemptAt=new Date(Date.now()+60000).toISOString();return true});
  return {status:'failed'};
 }
}
