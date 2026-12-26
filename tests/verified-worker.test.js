import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWorker} from '../worker-runtime.js';
import {enrollTestMfa} from './mfa-test-helpers.js';
const origin='https://pilot.example.test',password='long-pilot-test-password-1';
test('verified Worker gates all roles, claims admin setup, sends decisions only after persisted approval',async t=>{
 let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'))}catch{t.skip('Node SQLite unavailable');return}
 const db=new DatabaseSync(':memory:');try{
 for(const file of ['0000_live_workspaces.sql','0001_email_accounts.sql','0002_auth_verification.sql','0003_admin_claim.sql','0004_mfa.sql'])db.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 const adapter={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const r=statements.map(s=>s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
 const messages=[];const worker=createWorker({}, {fetcher:async(url,options)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');messages.push(JSON.parse(options.body));return new Response(JSON.stringify({messageId:'mock-'+messages.length}),{status:201})}});
 const env={DB:adapter,APP_AUTH_PEPPER:'test-only-account-auth-pepper-long',APP_AUTH_REQUIRE_VERIFIED:'1',APP_AUTH_PUBLIC_ORIGIN:origin,BREVO_API_KEY:'test-only-transaction-token',BREVO_FROM_EMAIL:'verified@example.test',NETWORK_ADMIN_SETUP:'test-admin-setup',NETWORK_CODE_PEPPER:'receipt-secret-test-only-12345'};
 const send=(path,body,cookie,native)=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(cookie?{Cookie:cookie}:{}),...(native?{'oai-authenticated-user-id':native}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
 const cookie=r=>r.headers.get('Set-Cookie')?.split(';')[0];
 async function create(email){let reg=await send('/api/auth/register',{email,password,consent:true});assert.equal(reg.status,202,await reg.clone().text());const unverified=cookie(await send('/api/auth/login',{email,password})),token=messages.at(-1).textContent.match(/#token=([a-f0-9]{64})/)[1];assert.equal((await send('/api/network/workspaces',undefined,unverified)).status,401);
 assert.equal((await send('/api/auth/verify',{token},unverified)).status,200);const login=await send('/api/auth/login',{email,password});assert.equal(login.status,200);return cookie(login)}
 assert.equal((await send('/api/network/workspaces',undefined,null,'old-native-id')).status,401);
 const admin=await create('coordinator@example.test'),rider=await create('rider@example.test');await enrollTestMfa(send,admin,password);await enrollTestMfa(send,rider,password);
 const created=await send('/api/network/workspaces',{name:'Pilot workspace',adminSetupCode:env.NETWORK_ADMIN_SETUP},admin);assert.equal(created.status,201,await created.clone().text());const snap=await created.json(),id=snap.workspace.id;
 assert.equal((await send('/api/network/workspaces',{name:'Unapproved admin',adminSetupCode:env.NETWORK_ADMIN_SETUP},rider)).status,403);
 const open=await send('/api/network/workspaces/'+id+'/actions',{revision:snap.revision,commandId:crypto.randomUUID(),action:'onboarding.public',payload:{open:true}},admin);assert.equal(open.status,200);
 const applied=await send('/api/network/workspaces/'+id+'/application',{role:'rider',displayName:'Field applicant',zone:'Lyari',consent:true},rider);assert.equal(applied.status,201);const application=(await applied.json()).application;
 const own=await (await send('/api/network/applications',undefined,rider)).json();assert.equal(own.applications[0].application.status,'pending');assert.equal((await send('/api/network/workspaces/'+id,undefined,rider)).status,404);
 const latest=await (await send('/api/network/workspaces/'+id,undefined,admin)).json();const approved=await send('/api/network/workspaces/'+id+'/actions',{revision:latest.revision,commandId:crypto.randomUUID(),action:'onboarding.review',payload:{applicationId:application.id,approve:true}},admin);
 assert.equal(approved.status,200,await approved.clone().text());const data=await approved.json();assert.equal(data.result.notificationStatus,'accepted');assert.equal(messages.at(-1).to[0].email,'rider@example.test');assert.match(messages.at(-1).textContent,/Your request has been approved/);
 assert.equal((await send('/api/network/workspaces/'+id,undefined,rider)).status,200);
 assert.ok(!JSON.stringify(data.workspace.onboarding.notifications).includes('rider@example.test'));
 }finally{db.close()}
});
test('authorized maintenance purges actual stale GPS storage and leaves fresh current fix',async t=>{
 let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'))}catch{t.skip();return}
 const db=new DatabaseSync(':memory:');try{
 db.exec(await readFile(new URL('../drizzle/0000_live_workspaces.sql',import.meta.url),'utf8'));
 db.exec(await readFile(new URL('../drizzle/0006_maintenance_health.sql',import.meta.url),'utf8'));
 const adapter={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
 const {D1LiveStore}=await import('../network-store-d1.js');const {newLiveWorkspace}=await import('../network-engine.js');const s=newLiveWorkspace('Maintenance','owner');const old=new Date(Date.now()-120000).toISOString(),fresh=new Date().toISOString();
 s.missions=[{id:'old',status:'accepted',tracking:{lat:24.8,lon:67.0,accuracyM:4,capturedAt:old,receivedAt:old}},{id:'fresh',status:'accepted',tracking:{lat:24.8,lon:67.1,accuracyM:4,capturedAt:fresh,receivedAt:fresh}}];
 const store=new D1LiveStore(adapter);await store.create(s);const w=createWorker({});const env={DB:adapter,NETWORK_MAINTENANCE_TOKEN:'test-only-maintenance-key'};
 const call=token=>w.fetch(new Request(origin+'/api/network/maintenance',{method:'POST',headers:{'X-MadadMesh-Maintenance-Token':token}}),env);
 assert.equal((await call('wrong')).status,404);const ok=await call(env.NETWORK_MAINTENANCE_TOKEN);assert.equal(ok.status,200,await ok.clone().text());assert.equal((await ok.json()).updated,1);
 const state=(await store.get(s.id)).state;assert.equal(state.missions[0].tracking,undefined);assert.ok(state.missions[1].tracking);assert.ok(!JSON.stringify(state.missions[0]).includes('24.8'));
 }finally{db.close()}
});
