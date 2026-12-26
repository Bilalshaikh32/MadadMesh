import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace,liveView} from '../network-engine.js';
import {D1LiveStore} from '../network-store-d1.js';
import {trackSummary} from '../tracking.js';
import {createWorker} from '../worker-runtime.js';
const owner='test-owner';
const join=async(s,uid,role,entityId)=>{const {inviteCode}=await applyLiveAction(s,owner,'member.invite',{role,entityId});await joinLiveWorkspace(s,uid,inviteCode);return s.members.find(m=>m.userId===uid)};
test('revoke retires provider/rider record, destroys spare invites and prevents historical reassignment',async()=>{
 const s=newLiveWorkspace('Isolated privacy regression',owner);
 const p=(await applyLiveAction(s,owner,'provider.create',{name:'Provider',zone:'Lyari'})).id;
 const r=(await applyLiveAction(s,owner,'rider.create',{name:'Rider',zone:'Lyari'})).id;
 const spareP=(await applyLiveAction(s,owner,'member.invite',{role:'provider',entityId:p})).inviteCode;
 const spareR=(await applyLiveAction(s,owner,'member.invite',{role:'rider',entityId:r})).inviteCode;
 const provider=await join(s,'old-provider','provider',p),rider=await join(s,'old-rider','rider',r);
 s.providers[0].pilotVerification={status:'approved',submittedBy:provider.id,contactEmail:'former-contact@example.test'};
 const requestId=crypto.randomUUID(),allocationId=crypto.randomUUID(),missionId=crypto.randomUUID();
 s.requests.push({id:requestId,requesterId:owner,category:'ration packs',quantity:1,status:'delivered',zone:'Lyari',publicHub:'Public hall'});
 s.allocations.push({id:allocationId,providerId:p,requestId,category:'ration packs',qty:1,status:'delivered'});
 s.missions.push({id:missionId,requestId,riderId:r,status:'delivered',allocationIds:[allocationId]});
 assert.equal(liveView(s,'old-provider').allocations.length,1);
 assert.equal(liveView(s,'old-rider').missions.length,1);
 await applyLiveAction(s,owner,'member.revoke',{memberId:provider.id});
 await applyLiveAction(s,owner,'member.revoke',{memberId:rider.id});
 assert.equal(s.providers[0].active,false);assert.ok(s.providers[0].retiredAt);
 assert.equal(s.riders[0].active,false);assert.ok(s.riders[0].retiredAt);
 assert.equal(s.allocations[0].providerMemberId,provider.id);
 assert.equal(s.missions[0].riderMemberId,rider.id);
 assert.equal(liveView(s,owner).pilot.verifications[0].verification.contactEmail,'former-contact@example.test');
 for(const [role,entityId,inviteCode] of [['provider',p,spareP],['rider',r,spareR]]){
  await assert.rejects(()=>applyLiveAction(s,owner,'member.invite',{role,entityId}),{status:409});
  await assert.rejects(()=>joinLiveWorkspace(s,'new-'+role,inviteCode),{status:403});
 }
 const replacementP=(await applyLiveAction(s,owner,'provider.create',{name:'Provider',zone:'Lyari'})).id;
 const replacementR=(await applyLiveAction(s,owner,'rider.create',{name:'Rider',zone:'Lyari'})).id;
 await join(s,'new-provider','provider',replacementP);await join(s,'new-rider','rider',replacementR);
 assert.equal(liveView(s,'new-provider').allocations.length,0);
 assert.equal(liveView(s,'new-provider').pilot.verifications[0].verification,null);
 assert.equal(trackSummary(s,'new-provider').missions.length,0);
 assert.equal(liveView(s,'new-rider').missions.length,0);
 assert.equal(trackSummary(s,'new-rider').missions.length,0);
 assert.equal(liveView(s,owner).missions.length,1);
});
test('legacy orphan with historical data cannot be assigned, existing account remains authorized',async()=>{
 const s=newLiveWorkspace('Legacy review',owner);
 s.providers.push({id:'oldp',name:'Provider',zone:'Lyari',active:true,approved:true,stock:{'ration packs':2}});
 s.allocations.push({id:'oldalloc',providerId:'oldp',requestId:'q',status:'delivered',qty:1});
 s.riders.push({id:'oldr',name:'Rider',zone:'Lyari',active:true});
 s.missions.push({id:'oldmission',riderId:'oldr',requestId:'q',status:'delivered',allocationIds:['oldalloc']});
 await assert.rejects(()=>applyLiveAction(s,owner,'member.invite',{role:'provider',entityId:'oldp'}),{status:409});
 await assert.rejects(()=>applyLiveAction(s,owner,'member.invite',{role:'rider',entityId:'oldr'}),{status:409});
 s.members.push({id:'original-provider',userId:'existing-provider',role:'provider',entityId:'oldp'});
 assert.equal(liveView(s,'existing-provider').allocations.length,1);
});
test('explicit record membership bindings block wrong account even when entity ID matches',()=>{
 const s=newLiveWorkspace('Isolated bindings',owner);
 s.members.push({id:'replacement-p',userId:'wrong-provider',role:'provider',entityId:'same-provider'},{id:'replacement-r',userId:'wrong-rider',role:'rider',entityId:'same-rider'});
 s.providers.push({id:'same-provider',name:'Legacy provider',zone:'Lyari',active:true,approved:true,stock:{},pilotVerification:{status:'approved',submittedBy:'original-p',contactEmail:'private@example.test'}});
 s.riders.push({id:'same-rider',name:'Legacy rider',zone:'Lyari',active:true});
 s.allocations.push({id:'a',requestId:'q',providerId:'same-provider',providerMemberId:'original-p',status:'delivered',qty:1});
 s.missions.push({id:'m',requestId:'q',riderId:'same-rider',riderMemberId:'original-r',status:'delivered',allocationIds:['a']});
 assert.equal(liveView(s,'wrong-provider').allocations.length,0);
 assert.equal(liveView(s,'wrong-provider').pilot.verifications[0].verification,null);
 assert.equal(trackSummary(s,'wrong-provider').missions.length,0);
 assert.equal(liveView(s,'wrong-rider').missions.length,0);
 assert.equal(trackSummary(s,'wrong-rider').missions.length,0);
});
test('bounded token-gated maintenance removes stale GPS and expired donor contacts in dormant D1 workspaces',async t=>{
 let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'))}catch{t.skip();return}
 const db=new DatabaseSync(':memory:');try{
  db.exec(await readFile(new URL('../drizzle/0000_live_workspaces.sql',import.meta.url),'utf8'));
  db.exec(await readFile(new URL('../drizzle/0006_maintenance_health.sql',import.meta.url),'utf8'));
  const adapter={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
  const store=new D1LiveStore(adapter),now=Date.now(),old=new Date(now-120000).toISOString(),recent=new Date(now-1000).toISOString(),expired=new Date(now-31*86400000).toISOString();
  const s=newLiveWorkspace('Dormant workspace',owner),d=newLiveWorkspace('Donor-only dormant workspace',owner);
  s.missions=[{id:'stale',status:'accepted',tracking:{capturedAt:old,receivedAt:old,lat:24.1,lon:67.1}},{id:'fresh',status:'accepted',tracking:{capturedAt:recent,receivedAt:recent,lat:24.2,lon:67.2}},{id:'malformed',status:'accepted',tracking:{capturedAt:'invalid',receivedAt:recent}}];
  d.donationIntents=[{id:'expired',createdAt:expired,contact:'expired@example.test'},{id:'fresh',createdAt:recent,contact:'fresh@example.test'}];
  await store.create(s);await store.create(d);
  const worker=createWorker({}),token='test-only-private-maintenance-key';const env={DB:adapter,NETWORK_MAINTENANCE_TOKEN:token};
  const call=key=>worker.fetch(new Request('https://test.invalid/api/network/maintenance',{method:'POST',headers:{'X-MadadMesh-Maintenance-Token':key}}),env);
  assert.equal((await call('wrong')).status,404);
  const response=await call(token);assert.equal(response.status,200);
  const result=await response.json();assert.equal(result.checked,2);assert.equal(result.updated,2);assert.equal(result.locationsRemoved,2);assert.equal(result.donationsRemoved,1);
  const stored=(await store.get(s.id)).state;assert.equal(stored.missions[0].tracking,undefined);assert.ok(stored.missions[1].tracking);assert.equal(stored.missions[2].tracking,undefined);
  assert.deepEqual((await store.get(d.id)).state.donationIntents,[d.donationIntents[1]]);
  const raw=db.prepare('SELECT data FROM live_workspaces WHERE id=?').get(d.id).data;assert.ok(!raw.includes('expired@example.test'));
  assert.equal((await (await call(token)).json()).updated,0);
 }finally{db.close()}
});
