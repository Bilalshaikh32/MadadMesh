// Optional actual workerd/D1 emulator verification; NEVER targets a remote DB.
// Install pinned Miniflare in a temporary directory, set
// MADADMESH_MINIFLARE_MODULE to its dist/src/index.js, then run this file.
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {D1NormalizedStore} from '../storage/normalized-store-d1.js';
import {D1LiveStore} from '../network-store-d1.js';
import {D1NormalizedMigration} from '../storage/normalized-migration.js';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace} from '../network-engine.js';
import {n2ExecuteCommand,n2ExpectedVersions} from '../storage/normalized-command.js';
const {Miniflare}=await import(process.env.MADADMESH_MINIFLARE_MODULE||'miniflare');
const mf=new Miniflare({modules:true,script:'export default {async fetch() {return new Response("isolated");}}',d1Databases:{DB:'fixture-normalized-d1'},host:'127.0.0.1',port:0});
const commandPepper='fixture-command-pepper-not-production-123456';
try{
 const db=await mf.getD1Database('DB');
 for(const file of (await readdir(new URL('../drizzle/',import.meta.url))).filter(x=>x.endsWith('.sql')).sort()){
  let statement='';
  for(const line of (await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8')).split('\n')){
   if(!line.trim()||line.trim().startsWith('--'))continue;
   statement+=line+'\n';
   if(!line.trim().endsWith(';'))continue;
   // All existing triggers place BEGIN/END on the final single line.
   await db.prepare(statement).run();statement='';
  }
  assert.equal(statement.trim(),'');
 }
 console.log('PASS: actual local D1 emulator applied all additive schema statements.');
 const s=newLiveWorkspace('D1 emulator fixture','admin'),ids=[];
 for(let i=0;i<20;i++){
  const id=(await applyLiveAction(s,'admin','provider.create',{name:'Fixture '+i,zone:'Lyari'})).id;
  const invite=await applyLiveAction(s,'admin','member.invite',{role:'provider',entityId:id});await joinLiveWorkspace(s,'provider-'+i,invite.inviteCode);ids.push(id);
 }
 const store=new D1NormalizedStore(db),row=await store.create(s);
 const jobs=ids.map((providerId,i)=>{const actor='provider-'+i,payload={providerId,category:'ration packs',quantity:10};return n2ExecuteCommand(store,s.id,actor,{action:'stock.set',commandId:crypto.randomUUID(),payload,expectedVersions:n2ExpectedVersions(row,actor,'stock.set',payload)},{commandPepper});});
 const result=await Promise.allSettled(jobs),fails=result.filter(r=>r.status==='rejected');
 if(fails.length)console.error(fails.map(f=>String(f.reason)).slice(0,4));
 const latest=await store.get(s.id);assert.equal(fails.length,0);assert.equal(latest.state.providers.filter(p=>p.stock['ration packs']===10).length,20);
 console.log('PASS: actual local D1 concurrent 20 independent stock updates, 20 committed, 0 rejected.');
 // Validate rollback on an actual D1 batch after mutation, before receipt.
 await db.prepare("CREATE TRIGGER emulator_fault BEFORE INSERT ON command_receipts_v2 WHEN NEW.command_id='emulator-fault-command' BEGIN SELECT RAISE(ABORT,'synthetic forced failure'); END;").run();
 const payload={providerId:ids[0],category:'ration packs',quantity:99};
 await assert.rejects(n2ExecuteCommand(store,s.id,'provider-0',{action:'stock.set',commandId:'emulator-fault-command',payload,expectedVersions:n2ExpectedVersions(latest,'provider-0','stock.set',payload)},{commandPepper}));
 const after=await store.get(s.id);assert.equal(after.revision,20);assert.equal(after.state.providers.find(p=>p.id===ids[0]).stock['ration packs'],10);assert.equal(await store.receipt(s.id,'provider-0','emulator-fault-command'),null);
 console.log('PASS: actual local D1 aborted transaction atomically, no partial inventory/receipt.');
 // Additive staging, manifest and pre-write rollback in actual D1.
 const prior=newLiveWorkspace('D1 migration fixture','email:fixture-owner'),legacy=new D1LiveStore(db),migration=new D1NormalizedMigration(db);
 await legacy.create(prior);await migration.freeze(prior.id);const manifest=await migration.stage(prior.id);
 await migration.cutover(prior.id,manifest.manifestHash);assert.equal((await store.get(prior.id)).state.members[0].userId,'email:fixture-owner');
 await migration.rollbackBeforeWrites(prior.id);assert.equal((await legacy.get(prior.id)).state.name,prior.name);
 console.log('PASS: actual local D1 staged manifest, cutover and safe pre-write rollback.');
}finally{await mf.dispose()}
