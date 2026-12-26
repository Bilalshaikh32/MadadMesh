// Phase 2 normalized API regressions; original design-only RED suite retained separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import {D1ModeAwareStore} from '../storage/mode-aware-store.js';
import {n2ExpectedVersions} from '../storage/normalized-command.js';
import {normalizedTestDb} from './normalized-test-helper.mjs';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace} from '../network-engine.js';
import {handleNetwork} from '../network-api.js';

async function fixture(){
 const {db,adapter}=await normalizedTestDb();const store=new D1ModeAwareStore(adapter);
 const s=newLiveWorkspace('Isolated pilot schema test','admin');
 const act=(uid,action,payload={})=>applyLiveAction(s,uid,action,payload);
 async function participant(role,uid,zone='Lyari'){
  const id=(await act('admin',role+'.create',{name:'Fixture '+uid,zone})).id;
  const invite=await act('admin','member.invite',{role,entityId:id});await joinLiveWorkspace(s,uid,invite.inviteCode);
  return id;
 }
 async function member(role,uid){const invite=await act('admin','member.invite',{role});await joinLiveWorkspace(s,uid,invite.inviteCode);}
 const post=(identity,snapshot,action,payload)=>handleNetwork(new Request('https://fixture.example.test/api/network/v2/workspaces/'+s.id+'/actions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedVersions:n2ExpectedVersions(snapshot,identity,action,payload),commandId:crypto.randomUUID(),action,payload})}),{store,identity,commandPepper:'fixture-command-pepper-not-production-123456'});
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

test('GREEN 5a: 20 distinct provider stock updates should not conflict merely because workspace revision is shared',async t=>{
 const f=await fixture();try{
  const providers=[];
  for(let i=0;i<20;i++)providers.push(await f.participant('provider','provider-'+i));
  await f.store.create(f.s);const before=await f.store.get(f.s.id);
  const replies=await Promise.all(providers.map((providerId,i)=>f.post('provider-'+i,before,'stock.set',{providerId,category:'ration packs',quantity:10})));
  const successes=replies.filter(r=>r.status===200).length,conflicts=replies.filter(r=>r.status===409).length;
  const after=await f.store.get(f.s.id),recorded=after.state.providers.filter(p=>p.stock['ration packs']===10).length;
  t.diagnostic(JSON.stringify({attempts:20,successes,conflicts,recorded,revisionBefore:before.revision,revisionAfter:after.revision}));
  assert.equal(successes,20,'independent providers should be able to update their own inventory; no shared workspace-wide conflicts');
  assert.equal(recorded,20);
 }finally{f.db.close()}
});

test('GREEN 5b: GPS should not change the operational workspace revision or block independent business write',async t=>{
 const f=await fixture();try{
  const {missionId}=await f.mission(),other=await f.participant('provider','unrelated-provider');
  await f.store.create(f.s);const initial=await f.store.get(f.s.id);
  const shareId=crypto.randomUUID();
  const start=await f.post('rider',initial,'tracking.start',{missionId,shareId,consent:true});assert.equal(start.status,200,await start.clone().text());
  const gps=await f.post('rider',initial,'tracking.location',{missionId,shareId,consent:true,lat:24.85,lon:67.03,accuracyM:20,capturedAt:new Date().toISOString()});
  assert.equal(gps.status,200,await gps.clone().text());
  const afterGps=await f.store.get(f.s.id);
  const stock=await f.post('unrelated-provider',initial,'stock.set',{providerId:other,category:'ration packs',quantity:4});
  const after=await f.store.get(f.s.id);
  t.diagnostic(JSON.stringify({gpsStatus:gps.status,before:initial.revision,afterGps:afterGps.revision,independentStockStatus:stock.status,after:after.revision}));
  assert.equal(afterGps.revision,initial.revision,'GPS must not advance business-action revision');
  assert.equal(stock.status,200,'unrelated stock action must not conflict with GPS');
 }finally{f.db.close()}
});

test('GREEN 6a: 200 cancelled requests should not prevent new legitimate request',async t=>{
 const f=await fixture();try{
  // Actual create/cancel transition each time; simultaneous active count is one.
  for(let i=0;i<200;i++){const {id}=await f.req();await f.act('admin','request.cancel',{requestId:id})}
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  assert.equal(row.state.requests.filter(r=>r.status==='cancelled').length,200);
  const next=await f.post('admin',row,'request.create',{category:'ration packs',quantity:1,zone:'Lyari',publicHub:'Fixture hall'});
  t.diagnostic(JSON.stringify({historical:row.state.requests.length,active:0,newRequestStatus:next.status,resultId:(await next.clone().json()).result?.id}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});

for(const role of ['provider','rider'])test('GREEN 6b: 50 retired '+role+' records should not consume active capacity permanently',async t=>{
 const f=await fixture();try{
  for(let i=0;i<50;i++){const uid=role+'-'+i;await f.participant(role,uid);const m=f.s.members.find(x=>x.userId===uid);await f.act('admin','member.revoke',{memberId:m.id})}
  const records=role==='provider'?f.s.providers:f.s.riders;
  assert.equal(records.filter(r=>r.retiredAt&&!r.active).length,50);
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  const next=await f.post('admin',row,role+'.create',{name:'Fixture new '+role,zone:'Lyari'});
  t.diagnostic(JSON.stringify({role,retired:50,active:0,newParticipantStatus:next.status,resultId:(await next.clone().json()).result?.id}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});

test('GREEN 6c: 300 cancelled pledge records should not block future pledges',async t=>{
 const f=await fixture();try{
  const {missionId}=await f.mission();await f.member('sponsor','sponsor');
  for(let i=0;i<300;i++){const {id}=await f.act('sponsor','sponsor.pledge',{missionId,amountPkr:1});await f.act('sponsor','sponsor.cancelPledge',{pledgeId:id})}
  assert.equal(f.s.pledges.filter(p=>p.status==='cancelled').length,300);
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  const next=await f.post('sponsor',row,'sponsor.pledge',{missionId,amountPkr:1});
  t.diagnostic(JSON.stringify({historical:300,active:0,newPledgeStatus:next.status,resultId:(await next.clone().json()).result?.id}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});

test('GREEN 6d: 200 cancelled assisted intakes should not consume active intake capacity permanently',async t=>{
 const f=await fixture();try{
  await f.act('admin','pilot.enable');
  const hubId=(await f.act('admin','pilot.hub.create',{name:'Fixture centre',zone:'Lyari',placeType:'community-centre'})).id;
  await f.act('admin','pilot.hub.review',{hubId,decision:'approved',publicAccessConfirmed:true,reviewReference:'fixture-hub-approval'});
  const payload=i=>({hubId,category:'ration packs',quantity:1,submissionReference:'fixture-intake-'+i});
  for(let i=0;i<200;i++){const {id}=await f.act('admin','pilot.intake.create',payload(i));await f.act('admin','pilot.intake.cancel',{intakeId:id})}
  assert.equal(f.s.pilot.intakes.filter(x=>x.status==='cancelled').length,200);
  await f.store.create(f.s);const row=await f.store.get(f.s.id);
  const next=await f.post('admin',row,'pilot.intake.create',payload(200));
  t.diagnostic(JSON.stringify({historical:200,active:0,newIntakeStatus:next.status,resultId:(await next.clone().json()).result?.id}));
  assert.equal(next.status,200);
 }finally{f.db.close()}
});

test('normalized scopes reject stale stock version, replay a command once and roll back injected final-write failure',async t=>{
 const f=await fixture();try{
  const providerId=await f.participant('provider','provider');
  const initial=await f.store.create(f.s),action='stock.set',payload={providerId,category:'ration packs',quantity:10};
  const send=(snapshot,commandId,p=payload)=>handleNetwork(new Request('https://fixture.example.test/api/network/v2/workspaces/'+f.s.id+'/actions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedVersions:n2ExpectedVersions(snapshot,'provider',action,p),commandId,action,payload:p})}),{store:f.store,identity:'provider',commandPepper:'fixture-command-pepper-not-production-123456'});
  const cmd=crypto.randomUUID(),r=await send(initial,cmd);assert.equal(r.status,200);
  const once=await f.store.get(f.s.id);assert.equal(once.revision,1);
  const replay=await send(initial,cmd);assert.equal(replay.status,200);assert.equal((await replay.json()).replayed,true);
  assert.equal((await f.store.get(f.s.id)).revision,1);
  assert.equal((await send(initial,cmd,{...payload,quantity:11})).status,409);
  assert.equal((await send(initial,crypto.randomUUID(),{...payload,quantity:11})).status,409);
  // Abort the final receipt write after stock, event and sequence mutations.
  f.db.exec("CREATE TRIGGER fixture_fault BEFORE INSERT ON command_receipts_v2 WHEN NEW.command_id='fixture-fault-command' BEGIN SELECT RAISE(ABORT,'fixture forced abort'); END;");
  const fail=await send(once,'fixture-fault-command',{...payload,quantity:99});assert.equal(fail.status,503);
  const after=await f.store.get(f.s.id);
  assert.equal(after.revision,1);assert.equal(after.state.providers[0].stock['ration packs'],10);
  assert.equal(after.state.events.length,once.state.events.length);
  assert.equal(await f.store.normalized.receipt(f.s.id,'provider','fixture-fault-command'),null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM transaction_guard_v2').get().n,0);
  t.diagnostic('Stock, audit, sequence and receipt all rolled back after final statement abort.');
 }finally{f.db.close()}
});

test('20 concurrent matches over 10 units never oversubscribe; review/retry completes shortage accounting',async t=>{
 const f=await fixture();try{
  const providerId=await f.participant('provider','provider');await f.act('provider','stock.set',{providerId,category:'ration packs',quantity:10});
  for(let i=0;i<20;i++){await f.member('citizen','recipient-'+i);await f.act('recipient-'+i,'request.create',{category:'ration packs',quantity:1,zone:'Lyari',publicHub:'Fixture hall'});}
  const initial=await f.store.create(f.s);
  const reqs=initial.state.requests.map(x=>x.id),first=await Promise.all(reqs.map(requestId=>f.post('admin',initial,'request.match',{requestId})));
  for(const [i,r] of first.entries())if(r.status!==200){assert.equal(r.status,409);const row=await f.store.get(f.s.id);const retry=await f.post('admin',row,'request.match',{requestId:reqs[i]});assert.equal(retry.status,200,await retry.clone().text());}
  const final=await f.store.get(f.s.id);
  assert.equal(final.state.requests.filter(r=>r.approval).length,20);
  assert.equal(final.state.allocations.filter(a=>a.status==='reserved').reduce((n,a)=>n+a.qty,0),10);
  for(const r of final.state.requests)assert.ok(final.state.allocations.filter(a=>a.requestId===r.id).reduce((n,a)=>n+a.qty,0)<=r.quantity);
  t.diagnostic(JSON.stringify({firstPassSuccess:first.filter(r=>r.status===200).length,scopedRetry:first.filter(r=>r.status===409).length,requests:20,allocated:10,unmatched:10}));
 }finally{f.db.close()}
});

test('tracking consent epochs reject delayed upload after stop; operational cancellation removes point',async()=>{
 const f=await fixture();try{
  const {missionId}=await f.mission(),row=await f.store.create(f.s);
  const shareId=crypto.randomUUID(),fix={missionId,shareId,consent:true,lat:24.85,lon:67.03,accuracyM:20,capturedAt:new Date().toISOString()};
  assert.equal((await f.post('rider',row,'tracking.start',{missionId,shareId,consent:true})).status,200);
  assert.equal((await f.post('rider',row,'tracking.location',fix)).status,200);
  assert.equal((await f.post('rider',row,'tracking.stop',{missionId,shareId})).status,200);
  assert.equal((await f.post('rider',row,'tracking.location',fix)).status,409);
  let after=await f.store.get(f.s.id);assert.equal(after.revision,0);assert.equal(after.state.missions[0].tracking,undefined);
  const share2=crypto.randomUUID();
  assert.equal((await f.post('rider',after,'tracking.start',{missionId,shareId:share2,consent:true})).status,200);
  assert.equal((await f.post('rider',after,'tracking.stop',{missionId,shareId})).status,409);
  after=await f.store.get(f.s.id);
  assert.equal((await f.post('admin',after,'mission.cancel',{missionId,confirmedNoPhysicalHandoff:true})).status,200);
  assert.equal((await f.post('rider',after,'tracking.location',{...fix,shareId:share2})).status,409);
  after=await f.store.get(f.s.id);assert.equal(after.state.missions[0].tracking,undefined);assert.equal(after.state.missions[0]._n2Tracking.sharing,false);
 }finally{f.db.close()}
});

test('role-scoped history uses signed keyset cursor without private cross-role records',async()=>{
 const f=await fixture();try{
  await f.member('citizen','citizen');await f.member('observer','observer');await f.member('citizen','other');
  for(let i=0;i<65;i++){const {id}=await f.act('citizen','request.create',{category:'ration packs',quantity:1,zone:'Lyari',publicHub:'Fixture hall'});await f.act('citizen','request.cancel',{requestId:id})}
  const {id}=await f.act('other','request.create',{category:'ration packs',quantity:1,zone:'Lyari',publicHub:'Fixture other'});await f.act('other','request.cancel',{requestId:id});
  await f.store.create(f.s);
  const path='https://fixture.example.test/api/network/v2/workspaces/'+f.s.id+'/records/requests?filter=history&limit=25';
  const read=(uid,cursor=null)=>handleNetwork(new Request(path+(cursor?'&cursor='+encodeURIComponent(cursor):'')),{store:f.store,identity:uid,commandPepper:'fixture-command-pepper-not-production-123456'});
  let seen=new Set(),cursor=null,firstCursor=null;
  do{const response=await read('citizen',cursor);assert.equal(response.status,200,await response.clone().text());const page=await response.json();assert.equal(page.total,65);assert.ok(page.records.length<=25);for(const r of page.records){assert.notEqual(r.id,id);assert.equal(r.requesterId,undefined);assert.ok(!seen.has(r.id));seen.add(r.id);}cursor=page.nextCursor;firstCursor??=cursor;}while(cursor);
  assert.equal(seen.size,65);
  const wrong=await read('other',firstCursor);assert.equal(wrong.status,400);
  const observer=await read('observer');assert.equal(observer.status,200);assert.equal((await observer.json()).records.length,0);
 }finally{f.db.close()}
});

test('normalized archive maintenance marks only known closed history and preserves quantities/IDs',async()=>{
 const f=await fixture();try{
  const a=(await f.req()).id;await f.act('admin','request.cancel',{requestId:a});const old=f.s.requests.find(r=>r.id===a);old.closedAt=new Date(Date.now()-91*86400000).toISOString();
  const remaining=(await f.req()).id;const before=await f.store.create(f.s);
  const health=await f.store.normalized.pruneExpiredLocations();assert.equal(health.archived,1);
  const after=await f.store.get(f.s.id);assert.equal(after.state.requests.length,2);
  assert.ok(after.state.requests.find(r=>r.id===a).archivedAt);assert.equal(after.state.requests.find(r=>r.id===a).quantity,1);
  assert.equal(after.state.requests.find(r=>r.id===remaining).archivedAt,undefined);
  assert.equal((await f.store.normalized.pruneExpiredLocations()).archived,0);
 }finally{f.db.close()}
});

test('normalized workspace rejects old global-revision action contract without mutation',async()=>{
 const f=await fixture();try{
  const row=await f.store.create(f.s);
  const r=await handleNetwork(new Request('https://fixture.example.test/api/network/workspaces/'+f.s.id+'/actions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:row.revision,commandId:crypto.randomUUID(),action:'provider.create',payload:{name:'Not applied',zone:'Lyari'}})}),{store:f.store,identity:'admin'});
  assert.equal(r.status,426);const after=await f.store.get(f.s.id);assert.equal(after.revision,0);assert.equal(after.state.providers.length,0);
 }finally{f.db.close()}
});
