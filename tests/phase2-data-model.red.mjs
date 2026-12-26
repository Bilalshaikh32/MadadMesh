// Phase 2 design-only failing tests: isolated fixtures, no production data.
// These intentionally fail against the current repository; run explicitly,
// not via npm test until Phase 2 implementation is approved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,readdir} from 'node:fs/promises';
import {D1LiveStore} from '../network-store-d1.js';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace} from '../network-engine.js';
import {handleNetwork} from '../network-api.js';

async function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const name of (await readdir(new URL('../drizzle/',import.meta.url))).filter(n=>n.endsWith('.sql')).sort())db.exec(await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8'));
 const adapter={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}},async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const results=stmts.map(s=>s.run());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}};
 const store=new D1LiveStore(adapter);
 const s=newLiveWorkspace('Isolated pilot schema test','admin');
 const act=(uid,action,payload={})=>applyLiveAction(s,uid,action,payload);
 async function participant(role,uid,zone='Lyari'){
  const id=(await act('admin',role+'.create',{name:'Fixture '+uid,zone})).id;
  const invite=await act('admin','member.invite',{role,entityId:id});await joinLiveWorkspace(s,uid,invite.inviteCode);
  return id;
 }
 async function member(role,uid){const invite=await act('admin','member.invite',{role});await joinLiveWorkspace(s,uid,invite.inviteCode);}
 const post=(identity,revision,action,payload)=>handleNetwork(new Request('https://fixture.example.test/api/network/workspaces/'+s.id+'/actions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,commandId:crypto.randomUUID(),action,payload})}),{store,identity});
 const req=()=>act('admin','request.create',{category:'ration packs',quantity:1,zone:'Lyari',publicHub:'Fixture hall'});
 async function mission(){
  const providerId=await participant('provider','provider'),riderId=await participant('rider','rider');
  await act('provider','stock.set',{providerId,category:'ration packs',quantity:10});
  const requestId=(await req()).id;
  const a=(await act('admin','request.match',{requestId})).allocationIds[0];await act('provider','allocation.decide',{allocationId:a,accept:true});
  const missionId=(await act('admin','mission.dispatch',{requestId,riderId,deliveryFeePkr:10})).id;
  await act('rider','mission.accept',{missionId});
  return {providerId,missionId,riderId};
 }
 return {db,store,s,act,participant,member,post,req,mission};
}

test('RED 5a: 20 distinct provider stock updates should not conflict merely because workspace revision is shared',async t=>{
 const f=await fixture();try{
  const providers=[];
  for(let i=0;i<20;i++)providers.push(await f.participant('provider','provider-'+i));
  await f.store.create(f.s);const before=await f.store.get(f.s.id);
  const replies=await Promise.all(providers.map((providerId,i)=>f.post('provider-'+i,before.revision,'stock.set',{providerId,category:'ration packs',quantity:10})));
  const successes=replies.filter(r=>r.status===200).length,conflicts=replies.filter(r=>r.status===409).length;
  const after=await f.store.get(f.s.id),recorded=after.state.providers.filter(p=>p.stock['ration packs']===10).length;
  t.diagnostic(JSON.stringify({attempts:20,successes,conflicts,recorded,revisionBefore:before.revision,revisionAfter:after.revision}));
  assert.equal(successes,20,'independent providers should be able to update their own inventory; no shared workspace-wide conflicts');
  assert.equal(recorded,20);
 }finally{f.db.close()}
});

test('RED 5b: GPS should not change the operational workspace revision or block independent business write',async t=>{
 const f=await fixture();try{
  const {missionId}=await f.mission(),other=await f.participant('provider','unrelated-provider');
  await f.store.create(f.s);const initial=await f.store.get(f.s.id);
  const gps=await f.post('rider',initial.revision,'tracking.location',{missionId,consent:true,lat:24.85,lon:67.03,accuracyM:20,capturedAt:new Date().toISOString()});
  assert.equal(gps.status,200,await gps.clone().text());
  const afterGps=await f.store.get(f.s.id);
  const stock=await f.post('unrelated-provider',initial.revision,'stock.set',{providerId:other,category:'ration packs',quantity:4});
  const after=await f.store.get(f.s.id);
  t.diagnostic(JSON.stringify({gpsStatus:gps.status,before:initial.revision,afterGps:afterGps.revision,independentStockStatus:stock.status,after:after.revision}));
  assert.equal(afterGps.revision,initial.revision,'GPS must not advance business-action revision');
  assert.equal(stock.status,200,'unrelated stock action must not conflict with GPS');
 }finally{f.db.close()}
});

test('RED 6a: 200 cancelled requests should not prevent new legitimate request',async t=>{
 const f=await fixture();try{
  // Actual create/cancel transition each time; simultaneous active count is one.
  for(let i=0;i<200;i++){const {id}=await f.req();await f.act('admin','request.cancel',{requestId:id})}
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  assert.equal(row.state.requests.filter(r=>r.status==='cancelled').length,200);
  const next=await f.post('admin',row.revision,'request.create',{category:'ration packs',quantity:1,zone:'Lyari',publicHub:'Fixture hall'});
  t.diagnostic(JSON.stringify({historical:row.state.requests.length,active:0,newRequestStatus:next.status,body:await next.clone().json()}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});

for(const role of ['provider','rider'])test('RED 6b: 50 retired '+role+' records should not consume active capacity permanently',async t=>{
 const f=await fixture();try{
  for(let i=0;i<50;i++){const uid=role+'-'+i;await f.participant(role,uid);const m=f.s.members.find(x=>x.userId===uid);await f.act('admin','member.revoke',{memberId:m.id})}
  const records=role==='provider'?f.s.providers:f.s.riders;
  assert.equal(records.filter(r=>r.retiredAt&&!r.active).length,50);
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  const next=await f.post('admin',row.revision,role+'.create',{name:'Fixture new '+role,zone:'Lyari'});
  t.diagnostic(JSON.stringify({role,retired:50,active:0,newParticipantStatus:next.status,body:await next.clone().json()}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});

test('RED 6c: 300 cancelled pledge records should not block future pledges',async t=>{
 const f=await fixture();try{
  const {missionId}=await f.mission();await f.member('sponsor','sponsor');
  for(let i=0;i<300;i++){const {id}=await f.act('sponsor','sponsor.pledge',{missionId,amountPkr:1});await f.act('sponsor','sponsor.cancelPledge',{pledgeId:id})}
  assert.equal(f.s.pledges.filter(p=>p.status==='cancelled').length,300);
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  const next=await f.post('sponsor',row.revision,'sponsor.pledge',{missionId,amountPkr:1});
  t.diagnostic(JSON.stringify({historical:300,active:0,newPledgeStatus:next.status,body:await next.clone().json()}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});

test('RED 6d: 200 cancelled assisted intakes should not consume active intake capacity permanently',async t=>{
 const f=await fixture();try{
  await f.act('admin','pilot.enable');
  const hubId=(await f.act('admin','pilot.hub.create',{name:'Fixture centre',zone:'Lyari',placeType:'community-centre'})).id;
  await f.act('admin','pilot.hub.review',{hubId,decision:'approved',publicAccessConfirmed:true,reviewReference:'fixture-hub-approval'});
  const payload=i=>({hubId,category:'ration packs',quantity:1,submissionReference:'fixture-intake-'+i});
  for(let i=0;i<200;i++){const {id}=await f.act('admin','pilot.intake.create',payload(i));await f.act('admin','pilot.intake.cancel',{intakeId:id})}
  assert.equal(f.s.pilot.intakes.filter(x=>x.status==='cancelled').length,200);
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  const next=await f.post('admin',row.revision,'pilot.intake.create',payload(200));
  t.diagnostic(JSON.stringify({historical:200,active:0,newIntakeStatus:next.status,body:await next.clone().json()}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});
