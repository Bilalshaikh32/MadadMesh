import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizedTestDb} from './normalized-test-helper.mjs';
import {D1LiveStore} from '../network-store-d1.js';
import {D1NormalizedMigration} from '../storage/normalized-migration.js';
import {D1ModeAwareStore} from '../storage/mode-aware-store.js';
import {n2ExecuteCommand,n2ExpectedVersions} from '../storage/normalized-command.js';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace,liveAvailable,liveImpact} from '../network-engine.js';
const fixturePepper='fixture-only-normalized-command-pepper-32-chars';
async function migrationFixture(){
 const {db,adapter}=await normalizedTestDb(),legacy=new D1LiveStore(adapter),migration=new D1NormalizedMigration(adapter),hybrid=new D1ModeAwareStore(adapter);
 const s=newLiveWorkspace('Migration fixture','email:fixture-owner');
 const act=(uid,a,p={})=>applyLiveAction(s,uid,a,p);
 const pid=(await act('email:fixture-owner','provider.create',{name:'Fixture pantry',zone:'Lyari'})).id;
 const inv=await act('email:fixture-owner','member.invite',{role:'provider',entityId:pid});await joinLiveWorkspace(s,'email:fixture-provider',inv.inviteCode);
 await act('email:fixture-provider','stock.set',{providerId:pid,category:'ration packs',quantity:10});
 const req=(await act('email:fixture-owner','request.create',{category:'ration packs',quantity:3,zone:'Lyari',publicHub:'Fixture hall'})).id;
 await act('email:fixture-owner','request.match',{requestId:req});
 s.commands.push({userId:'email:fixture-owner',id:'old-command-123'});
 await legacy.create(s);return {db,adapter,legacy,migration,hybrid,s,pid,req};
}
test('additive migration preserves IDs, stock facts, old command guard and verified manifest; legacy fence prevents writes',async()=>{
 const f=await migrationFixture();try{
  const original=(await f.legacy.get(f.s.id)).state;
  await f.migration.freeze(f.s.id);
  await assert.rejects(f.legacy.save(f.s.id,0,original),/migration write fence/);
  const first=await f.migration.stage(f.s.id),again=await f.migration.stage(f.s.id);assert.equal(first.manifestHash,again.manifestHash);
  await assert.rejects(f.migration.cutover(f.s.id,'incorrect'),{status:409});
  await f.migration.cutover(f.s.id,first.manifestHash);
  const migrated=await f.hybrid.get(f.s.id);
  assert.equal(migrated.mode,'normalized');assert.deepEqual(migrated.state.members,original.members);assert.deepEqual(migrated.state.requests,original.requests);assert.deepEqual(migrated.state.allocations,original.allocations);
  assert.equal(liveAvailable(migrated.state,f.pid,'ration packs'),7);assert.deepEqual(liveImpact(migrated.state),liveImpact(original));
  assert.ok(await f.hybrid.normalized.receipt(f.s.id,'email:fixture-owner','old-command-123'));
  assert.equal(f.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length,0);
  assert.equal((await f.hybrid.list('email:fixture-owner')).length,1);
  // Rollback with no new normalized write retains original source.
  await f.migration.rollbackBeforeWrites(f.s.id);const restored=await f.hybrid.get(f.s.id);
  assert.equal(restored.mode,'legacy');assert.deepEqual(restored.state,original);
 }finally{f.db.close()}
});
test('after a committed normalized write rollback refuses stale source and can freeze current data',async()=>{
 const f=await migrationFixture();try{
  await f.migration.freeze(f.s.id);const manifest=await f.migration.stage(f.s.id);await f.migration.cutover(f.s.id,manifest.manifestHash);
  const row=await f.hybrid.get(f.s.id),payload={providerId:f.pid,category:'ration packs',quantity:20};
  const done=await n2ExecuteCommand(f.hybrid.normalized,f.s.id,'email:fixture-provider',{commandId:'fixture-after-migration',action:'stock.set',payload,expectedVersions:n2ExpectedVersions(row,'email:fixture-provider','stock.set',payload)},{commandPepper:fixturePepper});
  assert.equal(done.row.state.providers[0].stock['ration packs'],20);
  await assert.rejects(f.migration.rollbackBeforeWrites(f.s.id),{status:409});
  assert.equal((await f.hybrid.get(f.s.id)).state.providers[0].stock['ration packs'],20);
  assert.equal((await f.legacy.get(f.s.id)).state.providers[0].stock['ration packs'],10);
  await f.migration.freezeNormalized(f.s.id);const frozen=await f.hybrid.get(f.s.id);
  assert.equal(frozen.mode,'rollback-frozen');assert.equal(frozen.state.providers[0].stock['ration packs'],20);
  await assert.rejects(f.hybrid.save(f.s.id,frozen.revision,frozen.state),{status:503});
 }finally{f.db.close()}
});

test('staging failure leaves workspace fenced and resumable without duplicate records',async()=>{
 const f=await migrationFixture();try{
  const source=await f.legacy.get(f.s.id);
  for(let i=0;i<80;i++){const r=await applyLiveAction(source.state,'email:fixture-owner','request.create',{category:'bottled water',quantity:1,zone:'Lyari',publicHub:'Fixture hall'});await applyLiveAction(source.state,'email:fixture-owner','request.cancel',{requestId:r.id})}
  assert.equal(await f.legacy.save(f.s.id,source.revision,source.state),true);
  await f.migration.freeze(f.s.id);
  f.db.exec("CREATE TRIGGER fixture_stage_fail BEFORE INSERT ON allocations_v2 BEGIN SELECT RAISE(ABORT,'fixture migration interruption'); END;");
  await assert.rejects(f.migration.stage(f.s.id),/fixture migration interruption/);
  assert.equal(await f.hybrid.normalized.mode(f.s.id),'frozen');assert.equal(await f.hybrid.normalized.get(f.s.id),null);
  assert.ok(f.db.prepare('SELECT COUNT(*) n FROM requests_v2 WHERE workspace_id=?').get(f.s.id).n>0);
  f.db.exec('DROP TRIGGER fixture_stage_fail');
  const manifest=await f.migration.stage(f.s.id);await f.migration.cutover(f.s.id,manifest.manifestHash);
  const normalized=await f.hybrid.get(f.s.id);assert.equal(normalized.state.requests.length,81);assert.equal(new Set(normalized.state.requests.map(r=>r.id)).size,81);
 }finally{f.db.close()}
});
