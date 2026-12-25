import test from 'node:test';
import assert from 'node:assert/strict';
import {newLiveWorkspace,applyLiveAction,liveView} from '../network-engine.js';
import {onboardingApply,onboardingMine,onboardingAdmin} from '../onboarding.js';
import {flushApprovalNotification,approvalOutboxAdmin,approvalOutboxRetry} from '../approval-outbox.js';
import {createTransactionalMailer} from '../mail-service.js';
const owner='owner',origin='https://pilot.example.test',uid='email:applicant';
async function setup(){const state=newLiveWorkspace('Notification regression',owner);await applyLiveAction(state,owner,'onboarding.public',{open:true});const a=onboardingApply(state,uid,{role:'citizen',displayName:'Applicant',zone:'Lyari',consent:true}).application;await applyLiveAction(state,owner,'onboarding.review',{applicationId:a.id,approve:true});return state}
function memoryStore(state,failFinal=false){let row={revision:0,state:structuredClone(state)},saved=0;return {get:async()=>structuredClone(row),save:async(id,rev,s)=>{if(rev!==row.revision||failFinal&&saved>=1)return false;row={revision:rev+1,state:structuredClone(s)};saved++;return true},state:()=>row.state}}
const lookup=async()=>({email:'applicant@example.test',emailVerified:true});
test('accepted provider message with failed durable CAS is uncertain; lease surfaces retry with explicit duplicate warning',async()=>{
 const state=await setup(),id=state.notificationOutbox[0].id,store=memoryStore(state,true);
 let calls=0;
 const result=await flushApprovalNotification(store,state.id,{notificationId:id,lookup,publicOrigin:origin,mailer:async()=>{calls++;return {accepted:true,messageId:'test-id'}}});
 assert.equal(result.status,'uncertain');assert.equal(calls,1);assert.equal(store.state().notificationOutbox[0].status,'sending');
 assert.equal((await flushApprovalNotification(store,state.id,{notificationId:id,lookup,publicOrigin:origin,mailer:async()=>{calls++;return {accepted:true}}})).status,'no-pending');
 store.state().notificationOutbox[0].leaseExpiresAt=new Date(Date.now()-1000).toISOString();
 assert.equal(approvalOutboxAdmin(store.state(),owner)[0].status,'uncertain');
 assert.throws(()=>approvalOutboxRetry(store.state(),owner,{notificationId:id}),e=>e.status===409);
 assert.equal(approvalOutboxRetry(store.state(),owner,{notificationId:id,confirmDuplicateRisk:true}).allowUncertain,true);
 assert.equal((await flushApprovalNotification(store,state.id,{notificationId:id,lookup,publicOrigin:origin,mailer:async()=>{calls++;return {accepted:true}}})).status,'no-pending');
 assert.equal(calls,1);
 const recovered=memoryStore(store.state());let keys=[];
 const retried=await flushApprovalNotification(recovered,state.id,{notificationId:id,allowUncertain:true,lookup,publicOrigin:origin,mailer:async m=>{keys.push(m.idempotencyKey);return {accepted:true,messageId:'reconciled-acceptance'}}});
 assert.equal(retried.status,'accepted');assert.equal(recovered.state().notificationOutbox[0].status,'sent');assert.deepEqual(keys,['madadmesh-application-'+id]);
});
test('Brevo definitive rejection differs from timeout, ambiguous 5xx, and duplicate response',async()=>{
 const env={BREVO_API_KEY:'test-only-long-secret',BREVO_FROM_EMAIL:'verified@example.test'};
 const message={to:'applicant@example.test',subject:'Decision',text:'Message',idempotencyKey:'test-id'};
 const classify=async(fetcher,outcome)=>assert.rejects(()=>createTransactionalMailer(env,fetcher)(message),e=>e.mailOutcome===outcome);
 await classify(async()=>new Response(JSON.stringify({code:'invalid_parameter'}),{status:400}),'definitive');
 await classify(async()=>new Response(JSON.stringify({code:'duplicate_parameter'}),{status:400}),'uncertain');
 await classify(async()=>new Response(JSON.stringify({code:'server_error'}),{status:503}),'uncertain');
 await classify(async()=>{throw new DOMException('Timeout','TimeoutError')},'uncertain');
 await classify(async()=>new Response('unreadable',{status:201}),'uncertain');
});
test('application queue excludes expired requests and historical completed applications; decisions survive full mail backlog',async()=>{
 const s=newLiveWorkspace('Bounded application regression',owner);await applyLiveAction(s,owner,'onboarding.public',{open:true});
 const fresh=new Date().toISOString(),old=new Date(Date.now()-31*86400000).toISOString();
 // An exhausted application history is not a permanently exhausted pending queue.
 for(let i=0;i<100;i++)s.onboarding.applications.push({id:'old-'+i,userId:'old-'+i,role:'citizen',displayName:'Former applicant',zone:'Lyari',status:'pending',createdAt:old});
 const newA=onboardingApply(s,'email:current',{role:'citizen',displayName:'Current',zone:'Lyari',consent:true}).application;
 assert.equal(onboardingMine(s,'old-0').application.status,'expired');assert.equal(onboardingAdmin(s).applications.filter(a=>a.status==='pending').length,1);
 // Populate valid live unreconciled notifications for distinct recent rejections.
 for(let i=0;i<300;i++){
  const a={id:'review-'+i,userId:'email:review-'+i,role:'citizen',displayName:'Reviewed',zone:'Lyari',status:'rejected',createdAt:fresh,reviewedAt:fresh};
  s.onboarding.applications.push(a);(s.notificationOutbox??=[]).push({id:'notice-'+i,applicationId:a.id,recipientId:a.userId,role:a.role,decision:'rejected',status:'pending',attempts:0,createdAt:fresh});
 }
 const result=await applyLiveAction(s,owner,'onboarding.review',{applicationId:newA.id,approve:true});
 assert.equal(result.status,'approved');assert.equal(result.notificationStatus,'deferred');assert.equal(liveView(s,'email:current').member.role,'citizen');
 assert.equal(approvalOutboxAdmin(s,owner).find(e=>e.applicationId===newA.id).status,'deferred');
 s.notificationOutbox[0].status='sent';s.notificationOutbox[0].sentAt=fresh;
 const retry=approvalOutboxRetry(s,owner,{notificationId:newA.id});assert.ok(retry.notificationId);assert.equal(retry.notificationStatus,'pending');assert.equal(s.notificationOutbox.length,300);
});
test('expired pending records cannot be approved and can be replaced by a fresh application',async()=>{
 const s=newLiveWorkspace('Expiry regression',owner);await applyLiveAction(s,owner,'onboarding.public',{open:true});
 const input={role:'citizen',displayName:'Applicant',zone:'Lyari',consent:true};
 const a=onboardingApply(s,uid,input).application;
 s.onboarding.applications[0].createdAt=new Date(Date.now()-31*86400000).toISOString();
 await assert.rejects(()=>applyLiveAction(s,owner,'onboarding.review',{applicationId:a.id,approve:true}),{status:409});
 const b=onboardingApply(s,uid,input).application;assert.notEqual(a.id,b.id);assert.equal(b.status,'pending');
});
