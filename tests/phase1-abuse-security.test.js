// RED-only pilot security regressions, against the actual Worker and in-memory D1 adapter.
// Every account, email, location, invitation and inventory record is a synthetic fixture.
// No production endpoint, network call or database is accessed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createWorker} from '../worker-runtime.js';
import {D1LiveStore} from '../network-store-d1.js';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace,liveAllocated,liveFreshAvailable} from '../network-engine.js';
import {enrollTestMfa} from './mfa-test-helpers.js';

const origin='https://phase1-audit.example.test';
const password='synthetic-fixture-password-2026';
const cookieOf=(r)=>r.headers.get('Set-Cookie')?.split(';')[0];
const future=()=>new Date(Date.now()+86400000).toISOString();

async function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const file of (await readdir(new URL('../drizzle/',import.meta.url))).filter(f=>f.endsWith('.sql')).sort())
  db.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 const adapter={
  prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}},
  async batch(statements){db.exec('BEGIN IMMEDIATE');try{const rows=statements.map(s=>s.run());db.exec('COMMIT');return rows}catch(e){db.exec('ROLLBACK');throw e}}
 };
 const messages=[];
 const worker=createWorker({}, {fetcher:async(url,options)=>{
  assert.equal(url,'https://api.brevo.com/v3/smtp/email','fixture prohibits external traffic');
  messages.push(JSON.parse(options.body));
  return new Response(JSON.stringify({messageId:'synthetic-only'}),{status:201});
 }});
 const env={DB:adapter,APP_AUTH_PEPPER:'synthetic-test-auth-pepper-at-least-thirty-two',APP_AUTH_REQUIRE_VERIFIED:'1',APP_AUTH_PUBLIC_ORIGIN:origin,BREVO_API_KEY:'synthetic-email-transport-token',BREVO_FROM_EMAIL:'fixture@example.test',NETWORK_ADMIN_SETUP:'synthetic-setup-code',NETWORK_CODE_PEPPER:'synthetic-receipt-pepper-at-least-24'};
 const store=new D1LiveStore(adapter);
 function send(path,body,cookie,{ip='203.0.113.10',native,override}={}){
  const headers={'CF-Connecting-IP':ip,...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(cookie?{Cookie:cookie}:{}),...(native?{'oai-authenticated-user-id':native}:{})};
  return worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),{...env,...override});
 }
 async function account(email){
  const reg=await send('/api/auth/register',{email,password,consent:true});
  assert.equal(reg.status,202,await reg.clone().text());
  const initial=await send('/api/auth/login',{email,password});
  assert.equal(initial.status,200,await initial.clone().text());
  const mail=messages.findLast(m=>m.to[0].email===email);
  const token=mail.textContent.match(/#token=([a-f0-9]{64})/)[1];
  const verified=await send('/api/auth/verify',{token},cookieOf(initial));
  assert.equal(verified.status,200,await verified.clone().text());
  const login=await send('/api/auth/login',{email,password});
  assert.equal(login.status,200,await login.clone().text());
  return {id:(await login.json()).account.id,cookie:cookieOf(login),email};
 }
 async function act(ws,who,action,payload){
  const record=await store.get(ws);
  return send('/api/network/workspaces/'+ws+'/actions',{revision:record.revision,commandId:crypto.randomUUID(),action,payload},who.cookie);
 }
 async function pilot(admin,citizens=[]){
  const s=newLiveWorkspace('Synthetic pilot audit',admin.id);
  const a=(uid,action,payload)=>applyLiveAction(s,uid,action,payload);
  await a(admin.id,'pilot.enable',{});
  await a(admin.id,'onboarding.public',{open:true});
  const hub=(await a(admin.id,'pilot.hub.create',{name:'Fixture community centre',zone:'Lyari',placeType:'community-centre'})).id;
  await a(admin.id,'pilot.hub.review',{hubId:hub,decision:'approved',publicAccessConfirmed:true,reviewReference:'fixture-permission'});
  const provider=(await a(admin.id,'provider.create',{name:'Fixture provider',zone:'Lyari'})).id;
  const providerMember=await a(admin.id,'member.invite',{role:'provider',entityId:provider});
  await joinLiveWorkspace(s,'fixture-provider',providerMember.inviteCode);
  await a('fixture-provider','pilot.provider.submit',{providerId:provider,organizationType:'charity',organizationName:'Fixture provider',contactName:'Fixture contact',contactEmail:'provider@example.test',evidenceReference:'fixture-evidence'});
  await a(admin.id,'pilot.provider.review',{providerId:provider,decision:'approved',evidenceReviewed:true,expiresAt:future(),reviewReference:'fixture-review'});
  await a('fixture-provider','stock.set',{providerId:provider,category:'ration packs',quantity:970,quality:{physicallyConfirmed:true,safeQuantity:970,condition:'intact',expiryAt:future(),reference:'fixture-count',batchId:'FIXTURE-LOT',sourceReference:'fixture-source'}});
  for(const citizen of citizens){
   const invite=await a(admin.id,'member.invite',{role:'citizen'});
   await joinLiveWorkspace(s,citizen.id,invite.inviteCode);
  }
  return {s,hub,provider};
 }
 return {db,env,store,send,account,act,pilot};
}
async function responseJson(r,status){
 assert.equal(r.status,status,await r.clone().text());
 return r.json();
}

test('RED 1: unapproved citizen request must not reserve stock (970-unit hoarding reproduction)',async t=>{
 const f=await fixture();
 try{
  const admin=await f.account('coordinator@example.test');
  await enrollTestMfa(f.send,admin.cookie,password);
  const citizen=await f.account('recipient-a@example.test'),urgent=await f.account('recipient-b@example.test');
  const {s,hub,provider}=await f.pilot(admin,[citizen,urgent]);await f.store.create(s);
  const request=(await responseJson(await f.act(s.id,citizen,'request.create',{category:'ration packs',quantity:970,hubId:hub,zone:'Lyari'}),200)).result.id;
  const attempt=await f.act(s.id,citizen,'request.match',{requestId:request});
  const beforeUrgent=(await f.store.get(s.id)).state,held=liveAllocated(beforeUrgent,request),free=liveFreshAvailable(beforeUrgent,beforeUrgent.providers.find(p=>p.id===provider),'ration packs');
  const urgentId=(await responseJson(await f.act(s.id,urgent,'request.create',{category:'ration packs',quantity:30,hubId:hub,zone:'Lyari',neededBy:new Date(Date.now()+600000).toISOString()}),200)).result.id;
  const urgentMatch=await f.act(s.id,admin,'request.match',{requestId:urgentId});
  const later=(await f.store.get(s.id)).state,urgentAllocated=liveAllocated(later,urgentId);
  t.diagnostic(JSON.stringify({citizenMatchStatus:attempt.status,unapprovedReserved:held,freeBeforeUrgent:free,urgentMatchStatus:urgentMatch.status,urgentAllocated}));
  assert.equal(held,0,'unapproved citizen request must reserve zero units');
  assert.equal(free,970,'unapproved request must not reduce safe available inventory');
 }finally{f.db.close()}
});

test('RED 2: eight bad passwords from one IP must not lock out a valid user on a different IP',async t=>{
 const f=await fixture();
 try{
  const victim=await f.account('victim@example.test');
  // Simulate the start of a fresh rate-limit window after fixture signup.
  // The entire database is in memory and is discarded after this test.
  f.db.exec('DELETE FROM app_auth_limits');
  const failures=[];
  for(let i=0;i<8;i++){
   const r=await f.send('/api/auth/login',{email:victim.email,password:'synthetic-wrong-password-'+i},undefined,{ip:'203.0.113.100'});
   failures.push(r.status);
  }
  assert.deepEqual(failures,Array(8).fill(401),'wrong passwords must never authenticate');
  const legitimate=await f.send('/api/auth/login',{email:victim.email,password},undefined,{ip:'198.51.100.42'});
  t.diagnostic(JSON.stringify({attackerFailures:failures,legitimateOtherIpStatus:legitimate.status}));
  assert.equal(legitimate.status,200,'correct password on a distinct IP should not inherit the attacker-only failure budget');
  assert.ok(cookieOf(legitimate),'successful legitimate sign-in should issue a session cookie');
 }finally{f.db.close()}
});

test('RED 3: default/unverified mode must reject a client-supplied platform identity without a session',async t=>{
 const f=await fixture();
 try{
  const s=newLiveWorkspace('Synthetic private workspace','fixture-legacy-admin');
  await f.store.create(s);
  const path='/api/network/workspaces/'+s.id;
  const noHeader=await f.send(path,undefined,undefined,{override:{APP_AUTH_REQUIRE_VERIFIED:undefined}});
  assert.equal(noHeader.status,401,'control: no cookie/header denies access');
  const verified=await f.send(path,undefined,undefined,{native:'fixture-legacy-admin'});
  assert.equal(verified.status,401,'control: verified-email mode already rejects spoofing');
  const absent=await f.send(path,undefined,undefined,{native:'fixture-legacy-admin',override:{APP_AUTH_REQUIRE_VERIFIED:undefined}});
  const off=await f.send(path,undefined,undefined,{native:'fixture-legacy-admin',override:{APP_AUTH_REQUIRE_VERIFIED:'0'}});
  t.diagnostic(JSON.stringify({verifiedMode:verified.status,unsetMode:absent.status,explicitZero:off.status}));
  assert.deepEqual([absent.status,off.status],[401,401],'forged header must not grant private admin access when verified mode is omitted or disabled');
 }finally{f.db.close()}
});

test('RED 4a: missing limiter pepper must fail closed on public donation writes',async t=>{
 const f=await fixture();
 try{
  const s=newLiveWorkspace('Synthetic open network','fixture-admin');
  await applyLiveAction(s,'fixture-admin','onboarding.public',{open:true});await f.store.create(s);
  const payload={submissionId:crypto.randomUUID(),allocations:[{category:'ration packs',amountPkr:500}],contact:'fixture@example.test',consent:true};
  const response=await f.send('/api/network/public/'+s.id+'/donation',payload,undefined,{override:{APP_AUTH_PEPPER:undefined}});
  const row=await f.store.get(s.id);
  t.diagnostic(JSON.stringify({http:response.status,revision:row.revision,recordedIntents:(row.state.donationIntents||[]).length}));
  assert.equal(response.status,503,'missing public limiter configuration must fail closed');
  assert.equal(row.revision,0,'no state change when rate limiting is unavailable');
 }finally{f.db.close()}
});

test('RED 4b: missing limiter pepper must fail closed on assisted-reference checks',async t=>{
 const f=await fixture();
 try{
  const {s,hub}=await f.pilot({id:'fixture-admin'});
  const intake=await applyLiveAction(s,'fixture-admin','pilot.intake.create',{hubId:hub,category:'ration packs',quantity:3,submissionReference:'fixture-intake'});
  await f.store.create(s);
  const response=await f.send('/api/network/public/'+s.id+'/assisted',{action:'status',claimReference:intake.claimReference},undefined,{override:{APP_AUTH_PEPPER:undefined}});
  t.diagnostic(JSON.stringify({http:response.status}));
  assert.equal(response.status,503,'missing public limiter configuration must not permit bearer-reference probing');
 }finally{f.db.close()}
});

test('RED 4c: missing limiter pepper must fail closed on authenticated role applications',async t=>{
 const f=await fixture();
 try{
  const applicant=await f.account('applicant@example.test');
  const s=newLiveWorkspace('Synthetic open network','fixture-admin');
  await applyLiveAction(s,'fixture-admin','onboarding.public',{open:true});await f.store.create(s);
  const response=await f.send('/api/network/workspaces/'+s.id+'/application',{role:'rider',displayName:'Fixture applicant',zone:'Lyari',consent:true},applicant.cookie,{override:{APP_AUTH_PEPPER:undefined}});
  const row=await f.store.get(s.id);
  t.diagnostic(JSON.stringify({http:response.status,revision:row.revision}));
  assert.equal(response.status,503,'authenticated session does not excuse missing application limiter');
  assert.equal(row.revision,0,'no application should persist when rate limiting is unavailable');
 }finally{f.db.close()}
});

test('RED 4d: missing limiter pepper must fail closed on verified coordinator workspace creation',async t=>{
 const f=await fixture();
 try{
  const admin=await f.account('coordinator@example.test');
  await enrollTestMfa(f.send,admin.cookie,password);
  const response=await f.send('/api/network/workspaces',{name:'Synthetic unauthorized configuration',adminSetupCode:f.env.NETWORK_ADMIN_SETUP},admin.cookie,{override:{APP_AUTH_PEPPER:undefined}});
  const rows=f.db.prepare('SELECT COUNT(*) AS count FROM live_workspaces').get().count;
  t.diagnostic(JSON.stringify({http:response.status,workspaces:rows}));
  assert.equal(response.status,503,'valid MFA and setup code must not bypass missing durable rate limiter');
  assert.equal(rows,0,'no coordinator workspace created when limiter is unavailable');
 }finally{f.db.close()}
});
