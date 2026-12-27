import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,readdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {D1LiveStore} from '../network-store-d1.js';
import {FileLiveStore} from '../network-store-node.js';
import {newLiveWorkspace,liveAvailable,applyLiveAction} from '../network-engine.js';
import {handleNetwork} from '../network-api.js';
const base='https://fixture.example.test/api/network';
function adapter(db){return {prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const rows=statements.map(s=>s.run());db.exec('COMMIT');return rows}catch(e){db.exec('ROLLBACK');throw e}}}}
async function dbSchema(db){for(const name of (await readdir(new URL('../drizzle/',import.meta.url))).filter(x=>x.endsWith('.sql')).sort())db.exec(await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8'));}
const call=(store,identity,path,body)=>handleNetwork(new Request(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),{store,identity});
async function pages(store,path,key,user){
 let cursor=null,out=[],count=0;
 do{const response=await call(store,user,path+(path.includes('?')?'&':'?')+'limit=7'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.equal(response.status,200);const data=await response.json();assert.ok(data[key].length<=7);out.push(...data[key]);cursor=data.nextCursor;assert.ok(++count<30);}while(cursor);
 return out;
}
test('keyset pages cover public directory, participant scope, and applications without leaking private workspaces',async()=>{
 const db=new DatabaseSync(':memory:'),dir=await mkdtemp(join(tmpdir(),'mm-pagination-'));
 try{
  await dbSchema(db);const stores=[new D1LiveStore(adapter(db)),new FileLiveStore(join(dir,'state.json'))];
  let publicIds=[],memberIds=[],applicationIds=[];
  for(let i=0;i<67;i++){
   const s=newLiveWorkspace('Fixture '+i,'owner-'+i);
   if(i%2===0){s.onboarding={registrationOpen:true,applications:[]};publicIds.push(s.id)}
   if(i%3===0){s.members.push({id:crypto.randomUUID(),userId:'participant',role:'citizen',entityId:null});memberIds.push(s.id)}
   if(i%4===0){s.onboarding??={registrationOpen:false,applications:[]};s.onboarding.applications.push({id:crypto.randomUUID(),userId:'applicant',status:'pending',role:'rider'});applicationIds.push(s.id)}
   for(const store of stores)await store.create(structuredClone(s));
  }
  for(const store of stores){
   const publicRows=await pages(store,'/public','workspaces',null);assert.deepEqual(new Set(publicRows.map(r=>r.id)),new Set(publicIds));assert.equal(publicRows.length,publicIds.length);
   const members=await pages(store,'/workspaces?scope=participant','workspaces','participant');assert.deepEqual(new Set(members.map(r=>r.id)),new Set(memberIds));
   const applications=await pages(store,'/applications','applications','applicant');assert.deepEqual(new Set(applications.map(r=>r.workspaceId)),new Set(applicationIds));
   assert.equal((await call(store,null,'/public?limit=51')).status,400);
   assert.equal((await call(store,null,'/public?cursor=bogus')).status,400);
  }
 }finally{db.close();await rm(dir,{recursive:true,force:true})}
});
test('isolated concurrent revision storm preserves allocation integrity; SQLite backup restores committed state',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mm-load-')),db=new DatabaseSync(join(dir,'live.sqlite'));
 try{
  await dbSchema(db);const store=new D1LiveStore(adapter(db));
  const s=newLiveWorkspace('Fixture load','admin'),pid=crypto.randomUUID();s.providers.push({id:pid,name:'Test stock',zone:'Lyari',active:true,approved:true,stock:{'ration packs':20},stockUpdatedAt:{'ration packs':new Date().toISOString()}});s.members.push({id:crypto.randomUUID(),userId:'provider',role:'provider',entityId:pid},{id:crypto.randomUUID(),userId:'citizen',role:'citizen',entityId:null});
  await applyLiveAction(s,'admin','request.policy.configure',{activeRequests:8,outstandingUnitsPerCategory:50});await store.create(s);const path='/workspaces/'+s.id+'/actions';
  for(let round=0;round<8;round++){
   const row=await store.get(s.id),payload={category:'ration packs',quantity:4,zone:'Lyari',publicHub:'Fixture hall'};
   const actions=await Promise.all(Array.from({length:12},()=>call(store,'citizen',path,{revision:row.revision,commandId:crypto.randomUUID(),action:'request.create',payload})));
   assert.equal(actions.filter(r=>r.status===200).length,1);assert.equal(actions.filter(r=>r.status===409).length,11);
  }
  const initial=await store.get(s.id);assert.equal(initial.state.requests.length,8);
  for(const request of initial.state.requests){
   const current=await store.get(s.id);assert.equal((await call(store,'admin',path,{revision:current.revision,commandId:crypto.randomUUID(),action:'request.match',payload:{requestId:request.id}})).status,200);
  }
  const result=await store.get(s.id);assert.equal(result.state.allocations.reduce((n,a)=>n+a.qty,0),20);assert.equal(liveAvailable(result.state,pid,'ration packs'),0);
  // Isolated, synthetic SQLite backup/restore drill. This is not provider
  // backup verification and never accesses live user records.
  const backup=join(dir,'snapshot.sqlite');db.prepare('VACUUM INTO ?').run(backup);
  const restored=new DatabaseSync(backup);
  try{
   const restoredStore=new D1LiveStore(adapter(restored));assert.deepEqual(await restoredStore.get(s.id),result);
   assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  }finally{restored.close()}
 }finally{db.close();await rm(dir,{recursive:true,force:true})}
});
