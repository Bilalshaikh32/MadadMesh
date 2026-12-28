// Real workerd/D1 only. All data is synthetic and isolated; never uses a remote binding.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,mkdtemp,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorker} from '../worker-runtime.js';
import {D1ModeAwareStore} from '../storage/mode-aware-store.js';
import {D1NormalizedMigration} from '../storage/normalized-migration.js';
import {n2ExecuteCommand,n2ExpectedVersions} from '../storage/normalized-command.js';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace} from '../network-engine.js';
import {n2Stable} from '../storage/normalized-projection.js';
const {Miniflare}=await import(process.env.MADADMESH_MINIFLARE_MODULE||'miniflare');
const token='fixture-maintenance-not-production',pepper='fixture-receipt-pepper-not-production-123456',commandPepper='fixture-command-pepper-not-production-123456';
const old=ms=>new Date(Date.now()-ms).toISOString();
async function fixture(t,mode='1',{persist,initialize=true,beforeMigration}={}){
 const mf=new Miniflare({modules:true,scriptPath:new URL('../dist/server/index.js',import.meta.url).pathname,
   d1Databases:{DB:'stabilization-fixture'},...(persist?{d1Persist:persist}:{}),bindings:{APP_AUTH_REQUIRE_VERIFIED:'1',APP_AUTH_PEPPER:commandPepper,NETWORK_CODE_PEPPER:pepper,NETWORK_V2_ENABLED:mode,NETWORK_MAINTENANCE_TOKEN:token},host:'127.0.0.1',port:0});
 let closed=false;const close=async()=>{if(!closed){closed=true;await mf.dispose()}};t.after(close);const db=await mf.getD1Database('DB');
 if(initialize)for(const file of (await readdir(new URL('../dist/drizzle/',import.meta.url))).filter(x=>x.endsWith('.sql')).sort()){
  if(beforeMigration&&file>=beforeMigration)break;
  let statement='';for(const line of (await readFile(new URL('../dist/drizzle/'+file,import.meta.url),'utf8')).split('\n')){
   if(!line.trim()||line.trim().startsWith('--'))continue;statement+=line+'\n';
   if(!line.trim().endsWith(';'))continue;await db.prepare(statement).run();statement='';
  }assert.equal(statement.trim(),'');
 }
 const store=new D1ModeAwareStore(db),migration=new D1NormalizedMigration(db);
 const call=(path,method='GET',key=token)=>mf.dispatchFetch('https://fixture.example.test'+path,{method,headers:{'X-MadadMesh-Maintenance-Token':key}});
 return {db,store,migration,call,close};
}
async function aidFixture(stage='reserved'){
 const s=newLiveWorkspace('Synthetic stabilization fixture','admin');
 const act=(u,a,p={})=>applyLiveAction(s,u,a,p,{pepper});
 async function add(role,uid,zone='Lyari'){
  const id=(await act('admin',role+'.create',{name:uid,zone})).id;
  const inv=await act('admin','member.invite',{role,entityId:id});await joinLiveWorkspace(s,uid,inv.inviteCode);
  if(role==='provider')await act(uid,'stock.set',{providerId:id,category:'ration packs',quantity:20});
  return id;
 }
 const pid=await add('provider','provider'),fallback=await add('provider','fallback','Saddar'),rid=await add('rider','rider');
 const inv=await act('admin','member.invite',{role:'citizen'});await joinLiveWorkspace(s,'citizen',inv.inviteCode);
 const req=(await act('citizen','request.create',{category:'ration packs',quantity:8,zone:'Lyari',publicHub:'Fixture hall'})).id;
 const aid=(await act('admin','request.match',{requestId:req})).allocationIds[0];
 let mid;
 if(stage!=='reserved'){
  await act('provider','allocation.decide',{allocationId:aid,accept:true});
  mid=(await act('admin','mission.dispatch',{requestId:req,riderId:rid})).id;
  if(stage!=='offered')await act('rider','mission.accept',{missionId:mid});
 }
 return {s,act,pid,fallback,rid,req,aid,mid};
}
async function execute(store,id,u,action,payload,commandId=crypto.randomUUID()){
 const row=await store.get(id),input={action,payload,commandId,expectedVersions:n2ExpectedVersions(row,u,action,payload)};
 return {input,output:await n2ExecuteCommand(store.normalized,id,u,input,{pepper,commandPepper})};
}
test('actual packaged normalized maintenance: protected endpoint, GPS/contact TTL, safe SLA, archive, idempotence and frozen exclusion',async t=>{
 const f=await fixture(t);
 const reserved=await aidFixture(),offered=await aidFixture('offered'),accepted=await aidFixture('accepted'),frozen=await aidFixture();
 reserved.s.allocations[0].respondBy=old(60000);offered.s.missions[0].respondBy=old(60000);
 frozen.s.allocations[0].respondBy=old(60000);accepted.s.missions[0].respondBy=old(60000);
 const archive=(await accepted.act('admin','request.create',{category:'bottled water',quantity:1,zone:'Lyari',publicHub:'Fixture hall'})).id;
 await accepted.act('admin','request.cancel',{requestId:archive});accepted.s.requests.find(r=>r.id===archive).closedAt=old(91*86400000);
 accepted.s.donationIntents=[{id:'expired',createdAt:old(31*86400000),contact:'expired@example.test'},{id:'fresh',createdAt:old(1000),contact:'fresh@example.test'}];
 for(const x of [reserved,offered,accepted,frozen])await f.store.create(x.s);
 const row=await f.store.get(accepted.s.id),next=structuredClone(row.state);next.missions[0].tracking={lat:24.1,lon:67.1,accuracyM:10,capturedAt:old(120000),receivedAt:old(120000)};
 assert.equal(await f.store.normalized.commit(row,next,{trackingOnly:true}),true);
 await f.migration.freezeNormalized(frozen.s.id);
 const path='/api/network/maintenance';
 assert.equal((await f.call(path,'POST','wrong')).status,404);
 const res=await f.call(path,'POST');assert.equal(res.status,200,await res.clone().text());const counts=await res.json();
 assert.equal(counts.checked,3);assert.equal(counts.reservationsExpired,1);assert.equal(counts.offersExpired,1);assert.equal(counts.locationsRemoved,1);assert.equal(counts.donationsRemoved,1);assert.ok(counts.archived>=1);
 const r=await f.store.get(reserved.s.id),o=await f.store.get(offered.s.id),a=await f.store.get(accepted.s.id),z=await f.store.get(frozen.s.id);
 assert.equal(r.state.allocations[0].status,'cancelled');assert.equal(r.state.allocations[1].providerId,reserved.fallback);
 assert.equal(o.state.missions[0].status,'awaiting-reassignment');assert.equal(o.state.allocations[0].status,'accepted');
 assert.equal(a.state.missions[0].status,'accepted');assert.equal(a.state.allocations[0].status,'accepted');assert.equal(a.state.missions[0].tracking,undefined);
 assert.equal(a.state.donationIntents.length,1);assert.equal(a.state.donationIntents[0].id,'fresh');
 assert.ok(a.state.requests.find(r=>r.id===archive).archivedAt);assert.equal(z.state.allocations[0].status,'reserved');assert.equal(z.mode,'rollback-frozen');
 const health=await (await f.call(path+'/status')).json();assert.equal(health.status,'ok');assert.equal(health.stale,false);
 const again=await (await f.call(path,'POST')).json();assert.equal(again.updated,0);assert.equal(again.reservationsExpired,0);assert.equal(again.offersExpired,0);
 await createWorker({}).scheduled({}, {DB:f.db,NETWORK_V2_ENABLED:'1'});assert.equal((await (await f.call(path+'/status')).json()).status,'ok');
});
test('actual D1 guarded post-write forward recovery preserves custody and receipt history and rejects stale approvals',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'mm-recovery-'));let f;
 t.after(async()=>{await f?.close();await rm(dir,{recursive:true,force:true})});
 f=await fixture(t,'1',{persist:join(dir,'source')});const x=await aidFixture('accepted'),id=x.s.id;
 x.s.commands.push({userId:'admin',id:'old-fixture-command'});
 await f.store.legacy.create(x.s);await f.migration.freeze(id);const stage=await f.migration.stage(id);await f.migration.cutover(id,stage.manifestHash);
 const handoff=await execute(f.store,id,'provider','tracking.providerConfirm',{missionId:x.mid,allocationId:x.aid,confirmed:true});
 await execute(f.store,id,'rider','mission.pickup',{missionId:x.mid});
 const code=await execute(f.store,id,'citizen','delivery.issueCode',{missionId:x.mid});
 const receipt=await execute(f.store,id,'rider','delivery.verify',{missionId:x.mid,code:code.output.result.deliveryCode});
 const pre=await f.store.get(id);assert.equal(pre.state.providers[0].stock['ration packs'],12);assert.equal(pre.state.requests[0].status,'delivered');
 await assert.rejects(f.migration.rollbackBeforeWrites(id),{status:409});await f.migration.freezeNormalized(id);
 const frozen=await f.store.get(id);assert.equal(frozen.mode,'rollback-frozen');await assert.rejects(f.store.save(id,frozen.revision,frozen.state),{status:503});
 const review=await f.migration.reviewNormalizedRecovery(id);
 assert.equal(review.revision,pre.revision);assert.equal(review.receiptCount,5);
 assert.deepEqual(await f.migration.reviewNormalizedRecovery(id),review);
 // Restore a quiesced, independently copied frozen D1 snapshot. The source
 // is no longer open; restore must preserve the exact reviewed manifest.
 await f.close();await cp(join(dir,'source'),join(dir,'restored'),{recursive:true});
 f=await fixture(t,'1',{persist:join(dir,'restored'),initialize:false});
 assert.deepEqual(await f.migration.reviewNormalizedRecovery(id),review);
 await assert.rejects(f.migration.resumeNormalized(id,{...review,manifestHash:'0'.repeat(64)}),{status:409});
 // A changed durable receipt must invalidate an otherwise authentic approval.
 const priorReceipt=await f.db.prepare('SELECT result FROM command_receipts_v2 WHERE workspace_id=? AND actor_id=? AND command_id=?').bind(id,'provider',handoff.input.commandId).first();
 await f.db.prepare("UPDATE command_receipts_v2 SET result='{}' WHERE workspace_id=? AND actor_id=? AND command_id=?").bind(id,'provider',handoff.input.commandId).run();
 await assert.rejects(f.migration.resumeNormalized(id,review),{status:409});
 await f.db.prepare('UPDATE command_receipts_v2 SET result=? WHERE workspace_id=? AND actor_id=? AND command_id=?').bind(priorReceipt.result,id,'provider',handoff.input.commandId).run();
 assert.deepEqual(await f.migration.reviewNormalizedRecovery(id),review);
 assert.equal((await f.store.get(id)).mode,'rollback-frozen');
 // Fault inside the resume transaction must leave the fence unchanged.
 await f.db.prepare("CREATE TRIGGER fixture_resume_abort BEFORE UPDATE OF mode ON workspace_migration_v2 WHEN OLD.mode='rollback-frozen' AND NEW.mode='normalized' BEGIN SELECT RAISE(ABORT,'fixture resume failure'); END;").run();
 await assert.rejects(f.migration.resumeNormalized(id,review));
 assert.equal((await f.store.get(id)).mode,'rollback-frozen');
 await f.db.prepare('DROP TRIGGER fixture_resume_abort').run();
 const outcomes=await Promise.allSettled([f.migration.resumeNormalized(id,review),f.migration.resumeNormalized(id,review)]);
 assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(outcomes.find(r=>r.status==='rejected').reason.status,409);
 const resumed=await f.store.get(id);assert.equal(resumed.mode,'normalized');assert.equal(n2Stable(resumed.state),n2Stable(pre.state));assert.equal(resumed.revision,pre.revision+1);
 assert.equal((await n2ExecuteCommand(f.store.normalized,id,'provider',handoff.input,{pepper,commandPepper})).replayed,true);
 assert.equal((await n2ExecuteCommand(f.store.normalized,id,'rider',receipt.input,{pepper,commandPepper})).replayed,true);
 await assert.rejects(n2ExecuteCommand(f.store.normalized,id,'citizen',code.input,{pepper,commandPepper}),{status:409});
 // Snapshot from before the emergency freeze must not commit after a resume.
 const stale=structuredClone(pre.state);stale.name='Stale in-flight write';assert.equal(await f.store.normalized.commit(pre,stale),false);assert.equal(await f.store.save(id,pre.revision,stale),false);
 await f.migration.freezeNormalized(id);const second=await f.migration.reviewNormalizedRecovery(id);assert.notEqual(second.freezeId,review.freezeId);
 await assert.rejects(f.migration.resumeNormalized(id,review),{status:409});await f.migration.resumeNormalized(id,second);
 const next=await execute(f.store,id,'citizen','request.create',{category:'ration packs',quantity:2,zone:'Lyari',publicHub:'Fixture hall'});
 assert.equal(next.output.row.state.requests.length,2);assert.equal(next.output.row.state.providers[0].stock['ration packs'],12);
});

test('workerd maintenance rotates past 50 custody-blocked workspaces without mutating custody or starving a later due workspace',async t=>{
 const f=await fixture(t),blocked=await aidFixture('offered'),later=await aidFixture();
 blocked.s.missions[0].respondBy=old(60000);
 blocked.s.missions[0].incident={status:'open',reason:'fixture custody incident'};
 // Every fixture is a separate synthetic workspace; entity IDs are scoped.
 for(let i=0;i<50;i++){
  const s=structuredClone(blocked.s);s.id='00000000-0000-4000-8000-'+String(i).padStart(12,'0');
  await f.store.create(s);
 }
 later.s.id='ffffffff-ffff-4fff-8fff-ffffffffffff';later.s.allocations[0].respondBy=old(60000);await f.store.create(later.s);
 const path='/api/network/maintenance';
 const first=await f.call(path,'POST');assert.equal(first.status,200);const a=await first.json();
 assert.equal(a.checked,50);assert.equal(a.updated,0);assert.equal((await f.store.get(later.s.id)).state.allocations[0].status,'reserved');
 const second=await f.call(path,'POST');assert.equal(second.status,200);const b=await second.json();
 assert.equal(b.checked,50);assert.equal(b.reservationsExpired,1);assert.equal((await f.store.get(later.s.id)).state.allocations[0].status,'cancelled');
 const unchanged=await f.store.get('00000000-0000-4000-8000-000000000000');
 assert.equal(unchanged.revision,0);assert.equal(unchanged.state.missions[0].incident.status,'open');assert.equal(unchanged.state.allocations[0].status,'accepted');
});

test('additive 0008 upgrades an already populated old schema and adopts an existing frozen workspace',async t=>{
 const f=await fixture(t,'1',{beforeMigration:'0008'});
 const s=newLiveWorkspace('Old-format frozen fixture','email:old-owner'),id=s.id;
 // Represent old v2 storage using the 0007-only fields. The application
 // candidate must not expect 0008 fields before the additive upgrade.
 await f.db.batch([
  f.db.prepare("INSERT INTO workspace_migration_v2(workspace_id,mode) VALUES(?,'rollback-frozen')").bind(id),
  f.db.prepare('INSERT INTO workspaces_v2(id,revision,version,created_at,payload) VALUES(?,?,?,?,?)').bind(id,7,2,s.createdAt,JSON.stringify({id,name:s.name,schema:2,createdAt:s.createdAt})),
  f.db.prepare('INSERT INTO members_v2(workspace_id,id,sort_order,payload) VALUES(?,?,?,?)').bind(id,s.members[0].id,0,JSON.stringify(s.members[0])),
  f.db.prepare('INSERT INTO command_receipts_v2(workspace_id,actor_id,command_id,committed_at) VALUES(?,?,?,?)').bind(id,s.members[0].userId,'old-command',s.createdAt)
 ]);
 for(const sql of (await readFile(new URL('../dist/drizzle/0008_stabilization.sql',import.meta.url),'utf8')).split('\n').filter(l=>l.startsWith('ALTER TABLE')))await f.db.prepare(sql).run();
 const before=await f.store.get(id);assert.equal(before.revision,7);assert.equal(before.configVersion,2);assert.equal(before.state.members[0].id,s.members[0].id);assert.equal(before.recoveryFreezeId,null);
 const review=await f.migration.reviewNormalizedRecovery(id);assert.ok(review.freezeId);assert.equal(review.receiptCount,1);
 await f.migration.resumeNormalized(id,review);
 const after=await f.store.get(id);assert.equal(after.revision,8);assert.equal(after.configVersion,2);assert.equal(after.state.members[0].userId,'email:old-owner');
 assert.ok(await f.store.normalized.receipt(id,'email:old-owner','old-command'));
});

test('packaged legacy-mode protected maintenance still works in actual workerd',async t=>{
 const f=await fixture(t,'0'),s=newLiveWorkspace('Legacy retention fixture','admin');
 s.donationIntents=[{id:'expired',createdAt:old(31*86400000),contact:'expired@example.test'}];await f.store.legacy.create(s);
 const r=await f.call('/api/network/maintenance','POST');assert.equal(r.status,200);assert.equal((await r.json()).donationsRemoved,1);
 assert.equal((await f.store.legacy.get(s.id)).state.donationIntents.length,0);
 assert.equal((await (await f.call('/api/network/maintenance/status')).json()).status,'ok');
});
