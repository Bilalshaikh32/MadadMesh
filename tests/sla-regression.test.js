import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {newLiveWorkspace, applyLiveAction, joinLiveWorkspace, liveAvailable, liveView, liveSweepSla, liveAllocated} from '../network-engine.js';
import {D1LiveStore} from '../network-store-d1.js';
import {createWorker} from '../worker-runtime.js';

const past=()=>new Date(Date.now()-1000).toISOString();
async function fixture(){
 const s=newLiveWorkspace('Isolated SLA test','admin');
 const act=(uid,name,payload={})=>applyLiveAction(s,uid,name,payload);
 async function add(role,uid,zone='Lyari'){
  const id=(await act('admin',role+'.create',{name:uid,zone})).id;
  const {inviteCode}=await act('admin','member.invite',{role,entityId:id});await joinLiveWorkspace(s,uid,inviteCode);
  if(role==='provider')await act(uid,'stock.set',{providerId:id,category:'ration packs',quantity:10});
  return id;
 }
 const p1=await add('provider','p1'),p2=await add('provider','p2','Saddar'),r1=await add('rider','r1'),r2=await add('rider','r2');
 const {inviteCode}=await act('admin','member.invite',{role:'sponsor'});await joinLiveWorkspace(s,'sponsor',inviteCode);
 const req=(await act('admin','request.create',{category:'ration packs',quantity:8,zone:'Lyari',publicHub:'Test hall'})).id;
 return {s,act,req,p1,p2,r1,r2};
}
test('provider policy is admin-only, recorded deadline immutable, late acceptance rejected and rematch excludes timed-out provider',async()=>{
 const {s,act,req,p1,p2}=await fixture();
 await assert.rejects(()=>act('p1','sla.configure',{providerMinutes:5,riderMinutes:2}),{status:403});
 await assert.rejects(()=>act('admin','sla.configure',{providerMinutes:0,riderMinutes:2}),{status:400});
 await act('admin','sla.configure',{providerMinutes:5,riderMinutes:2});
 await act('admin','request.match',{requestId:req});
 const a=s.allocations[0],original=a.respondBy;
 assert.equal(Date.parse(original)-Date.parse(a.createdAt),5*60000);
 await act('admin','sla.configure',{providerMinutes:20,riderMinutes:10});
 assert.equal(a.respondBy,original);
 a.respondBy=past();
 assert.equal(liveView(s,'p1').allocations[0].responseStatus,'overdue');
 assert.equal(liveView(s,'admin').radar.actions[0].nextAction,'reservation-overdue');
 await assert.rejects(()=>act('p1','allocation.decide',{allocationId:a.id,accept:true}),{status:409});
 await assert.rejects(()=>act('p1','sla.sweep'),{status:403});
 assert.deepEqual(await act('admin','sla.sweep'),{reservationsExpired:1,offersExpired:0,rematched:1});
 assert.equal(a.status,'cancelled');assert.equal(a.releaseReason,'response-timeout');
 assert.equal(liveAvailable(s,p1,'ration packs'),10);
 assert.equal(s.allocations[1].providerId,p2);
 assert.equal(liveAvailable(s,p2,'ration packs'),2);
 assert.equal(liveAllocated(s,req),8);
 assert.deepEqual(liveSweepSla(s),{reservationsExpired:0,offersExpired:0,rematched:0});
});
test('rider offer expiry preserves stock and pledge, removes former rider visibility and issues fresh reassignment deadline',async()=>{
 const {s,act,req,r1,r2}=await fixture();
 await act('admin','request.match',{requestId:req});
 const a=s.allocations[0];await act('p1','allocation.decide',{allocationId:a.id,accept:true});
 const mid=(await act('admin','mission.dispatch',{requestId:req,riderId:r1,deliveryFeePkr:100})).id;
 await act('sponsor','sponsor.pledge',{missionId:mid,amountPkr:100});
 const m=s.missions[0];assert.equal(Date.parse(m.respondBy)-Date.parse(m.offeredAt),10*60000, 'deadline captured at dispatch');
 m.respondBy=past();
 await assert.rejects(()=>act('r1','mission.accept',{missionId:mid}),{status:409});
 assert.equal(liveView(s,'admin').radar.actions[0].nextAction,'rider-overdue');
 assert.deepEqual(liveSweepSla(s),{reservationsExpired:0,offersExpired:1,rematched:0});
 assert.equal(m.status,'awaiting-reassignment');assert.equal(m.riderId,null);
 assert.equal(s.pledges[0].status,'pledged');assert.equal(a.status,'accepted');
 assert.equal(liveView(s,'r1').missions.length,0);
 await act('admin','mission.reassign',{missionId:mid,riderId:r2,reason:'rider-unavailable',confirmedNoPhysicalHandoff:true});
 assert.ok(Date.parse(m.respondBy)>Date.now());assert.equal(m.offerExpiredAt,undefined);
 await act('r2','mission.accept',{missionId:mid});
 m.respondBy=past();a.respondBy=past();
 assert.deepEqual(liveSweepSla(s),{reservationsExpired:0,offersExpired:0,rematched:0});
 assert.equal(m.status,'accepted');assert.equal(a.status,'accepted');
});
test('legacy offers, unsafe handoff, and ineligible state are not silently expired',async()=>{
 const {s,act,req,r1}=await fixture();
 await act('admin','request.match',{requestId:req});const a=s.allocations[0];delete a.respondBy;
 assert.equal(liveView(s,'p1').allocations[0].responseStatus,'review-required');
 assert.equal(liveSweepSla(s).reservationsExpired,0);
 await act('p1','allocation.decide',{allocationId:a.id,accept:true});
 await act('admin','mission.dispatch',{requestId:req,riderId:r1});const m=s.missions[0];
 m.respondBy=past();m.providerHandoffs={[a.id]:{confirmedAt:past()}};
 assert.equal(liveSweepSla(s).offersExpired,0);assert.equal(m.status,'offered');
 delete m.providerHandoffs;m.incident={status:'open'};
 assert.equal(liveSweepSla(s).offersExpired,0);
});
test('scheduled worker applies bounded SLA sweep to dormant D1 workspace and retries idempotently',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(':memory:');
 try{
  db.exec(await readFile(new URL('../drizzle/0000_live_workspaces.sql',import.meta.url),'utf8'));
  db.exec(await readFile(new URL('../drizzle/0006_maintenance_health.sql',import.meta.url),'utf8'));
  const adapter={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
  const store=new D1LiveStore(adapter);
  const {s,act,req}=await fixture();await act('admin','request.match',{requestId:req});s.allocations[0].respondBy=past();
  await store.create(s);
  const f=await fixture();await f.act('admin','request.match',{requestId:f.req});await f.act('p1','allocation.decide',{allocationId:f.s.allocations[0].id,accept:true});
  await f.act('admin','mission.dispatch',{requestId:f.req,riderId:f.r1});f.s.missions[0].respondBy=past();
  await store.create(f.s);
  const worker=createWorker({});await worker.scheduled({}, {DB:adapter});
  const row=await store.get(s.id);assert.equal(row.revision,1);assert.equal(row.state.allocations[0].status,'cancelled');assert.equal(row.state.allocations[1].status,'reserved');
  const riderRow=await store.get(f.s.id);assert.equal(riderRow.revision,1);assert.equal(riderRow.state.missions[0].status,'awaiting-reassignment');assert.equal(riderRow.state.allocations[0].status,'accepted');
  const health=await store.maintenanceHealth();assert.equal(health.status,'ok');assert.equal(health.stale,false);assert.equal(health.counts.reservationsExpired,1);assert.equal(health.counts.offersExpired,1);
  const protectedStatus=key=>worker.fetch(new Request('https://test.invalid/api/network/maintenance/status',{headers:{'X-MadadMesh-Maintenance-Token':key}}),{DB:adapter,NETWORK_MAINTENANCE_TOKEN:'test-private-token'});
  assert.equal((await protectedStatus('wrong')).status,404);assert.equal((await protectedStatus('test-private-token')).status,200);
  await worker.scheduled({}, {DB:adapter});assert.equal((await store.get(s.id)).revision,1);assert.equal((await store.get(f.s.id)).revision,1);
 }finally{db.close()}
});
test('release endpoint exposes only supplied fingerprint without account or DB access',async()=>{
 const releaseInfo={version:'0.9.2',buildId:'test-fingerprint'};
 const worker=createWorker({}, {releaseInfo});
 const response=await worker.fetch(new Request('https://test.invalid/api/release'));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),releaseInfo);
 assert.equal((await worker.fetch(new Request('https://test.invalid/api/release',{method:'POST'}))).status,405);
});
