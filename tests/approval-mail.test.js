import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {newLiveWorkspace,applyLiveAction,liveView} from '../network-engine.js';
import {onboardingApply} from '../onboarding.js';
import {FileLiveStore} from '../network-store-node.js';
import {flushApprovalNotification} from '../approval-outbox.js';
import {createTransactionalMailer,mailPublicOrigin} from '../mail-service.js';
const origin='https://madadmesh.example';
test('Brevo transport uses verified-sender configuration, server-only key, fixed API and provider acceptance',async()=>{
 assert.equal(createTransactionalMailer({}),null);assert.equal(mailPublicOrigin({APP_AUTH_PUBLIC_ORIGIN:'http://bad.test'}),null);
 let request;const mailer=createTransactionalMailer({BREVO_API_KEY:'test-only-long-secret',BREVO_FROM_EMAIL:'verified@example.test'},async (url,options)=>{request={url,options};return new Response(JSON.stringify({messageId:'accepted-test-id'}),{status:201,headers:{'Content-Type':'application/json'}})});
 const result=await mailer({to:'person@example.test',subject:'Approved',text:'Your request is approved.',idempotencyKey:'test-123'});assert.equal(result.accepted,true);assert.equal(request.url,'https://api.brevo.com/v3/smtp/email');const payload=JSON.parse(request.options.body);assert.deepEqual(payload.to,[{email:'person@example.test'}]);assert.ok(!JSON.stringify(payload).includes('test-only-long-secret'));
});
test('decision notice is stored atomically with review, private, sent only post-commit to verified account, idempotent on concurrent attempts',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mm-mail-'));try{const store=new FileLiveStore(join(dir,'state.json')),state=newLiveWorkspace('Approved network','coordinator');await store.create(state);
 await applyLiveAction(state,'coordinator','onboarding.public',{open:true});
 const applicant=onboardingApply(state,'email:account1',{role:'rider',displayName:'Applicant',zone:'Lyari',consent:true});
 await applyLiveAction(state,'coordinator','onboarding.review',{applicationId:applicant.application.id,approve:true});
 assert.equal(state.notificationOutbox.length,1);assert.ok(!(await store.get(state.id)).state.notificationOutbox);assert.equal(liveView(state,'email:account1').onboarding,undefined);
 let messages=[];const mailer=async m=>{messages.push(m);return {accepted:true,messageId:'test-accepted'}};
 const lookup=async uid=>({email:'approved@example.test',emailVerified:uid==='email:account1'});
 assert.equal((await flushApprovalNotification(store,state.id,{mailer,lookup,publicOrigin:origin})).status,'no-pending');assert.equal(messages.length,0);
 assert.equal(await store.save(state.id,0,state),true);
 const results=await Promise.all([flushApprovalNotification(store,state.id,{mailer,lookup,publicOrigin:origin}),flushApprovalNotification(store,state.id,{mailer,lookup,publicOrigin:origin})]);
 assert.equal(messages.length,1);assert.equal(messages[0].to,'approved@example.test');assert.match(messages[0].text,/Your request has been approved/);assert.equal((await store.get(state.id)).state.notificationOutbox[0].status,'sent');
 assert.ok(results.some(r=>r.status==='accepted'));
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('unconfigured or rejected provider is never marked sent',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mm-mail-fail-'));try{const store=new FileLiveStore(join(dir,'state.json')),s=newLiveWorkspace('Network','admin');await applyLiveAction(s,'admin','onboarding.public',{open:true});const r=onboardingApply(s,'email:test',{role:'citizen',displayName:'Applicant',zone:'Lyari',consent:true});await applyLiveAction(s,'admin','onboarding.review',{applicationId:r.application.id,approve:true});await store.create(s);
 assert.equal((await flushApprovalNotification(store,s.id,{})).status,'not-configured');assert.equal((await store.get(s.id)).state.notificationOutbox[0].status,'pending');
 assert.equal((await flushApprovalNotification(store,s.id,{mailer:async()=>{throw Object.assign(Error('rejected'),{mailOutcome:'definitive'})},lookup:async()=>({email:'test@example.test',emailVerified:true}),publicOrigin:origin})).status,'failed');assert.equal((await store.get(s.id)).state.notificationOutbox[0].status,'failed');
 }finally{await rm(dir,{recursive:true,force:true})}
});
