import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {newLiveWorkspace,liveView,applyLiveAction} from '../network-engine.js';
import {handleNetwork} from '../network-api.js';
import {FileLiveStore} from '../network-store-node.js';
const base='https://example.test/api/network';
function call(store,identity,path,method='GET',body,origin){return handleNetwork(new Request(base+path,{method,headers:{'content-type':'application/json',...(origin?{origin}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),{store,identity});}
test('public opt-in is enforced, guest contribution intents are allocated and admin-only',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'madadmesh-guest-'));try{
 const store=new FileLiveStore(join(dir,'state.json')),ws=newLiveWorkspace('Community Network','owner');
 const hidden=newLiveWorkspace('Private network','another');
 await store.create(ws);await store.create(hidden);
 assert.deepEqual((await (await call(store,null,'/public')).json()).workspaces,[]);
 const intent={allocations:[{category:'ration packs',amountPkr:1000},{category:'delivery fees',amountPkr:200}],contact:'donor@example.com',consent:true};
 assert.equal((await call(store,null,'/public/'+ws.id+'/donation','POST',intent)).status,404);
 await applyLiveAction(ws,'owner','onboarding.public',{open:true});assert.equal(await store.save(ws.id,0,ws),true);
 const pub=await (await call(store,null,'/public')).json();assert.equal(pub.workspaces.length,1);assert.equal(pub.workspaces[0].id,ws.id);assert.equal(pub.workspaces[0].impact.verifiedDeliveries,0);assert.ok(!JSON.stringify(pub).includes('owner'));
 assert.equal((await call(store,null,'/public/'+ws.id+'/donation','POST',intent,'https://evil.example')).status,403);
 assert.equal((await call(store,null,'/public/'+ws.id+'/donation','POST',{...intent,consent:false})).status,400);
 assert.equal((await call(store,null,'/public/'+ws.id+'/donation','POST',{...intent,allocations:[{category:'invalid',amountPkr:1}]})).status,400);
 assert.equal((await call(store,null,'/public/'+ws.id+'/donation','POST',{...intent,allocations:[{category:'ration packs',amountPkr:1},{category:'ration packs',amountPkr:1}]})).status,400);
 assert.equal((await call(store,null,'/public/'+ws.id+'/donation','POST',{...intent,contact:'not an email'})).status,400);
 const record=await call(store,null,'/public/'+ws.id+'/donation','POST',intent);assert.equal(record.status,201);const data=await record.json();assert.equal(data.amountPkr,1200);assert.equal(data.paymentProcessing,false);assert.ok(data.id);assert.ok(!JSON.stringify(data).includes('donor@example.com'));
 let row=await store.get(ws.id);assert.equal(row.state.donationIntents.length,1);assert.equal(row.state.donationIntents[0].contact,'donor@example.com');
 assert.equal((await call(store,null,'/workspaces/'+ws.id)).status,401);
 row.state.members.push({id:'viewer',userId:'observer',role:'observer',entityId:null});assert.equal(await store.save(ws.id,row.revision,row.state),true);
 row=await store.get(ws.id);const owner=liveView(row.state,'owner');const observer=liveView(row.state,'observer');assert.equal(owner.donationIntents.length,1);assert.equal(observer.donationIntents.length,0);assert.ok(!JSON.stringify(observer).includes('donor@example.com'));assert.equal(owner.impact.sponsorshipPledgedPkr,0);
 await assert.rejects(()=>applyLiveAction(row.state,'observer','donation.review',{id:data.id,status:'closed'}),e=>e.status===403);
 await applyLiveAction(row.state,'owner','donation.review',{id:data.id,status:'acknowledged'});assert.equal(row.state.donationIntents[0].contact,'donor@example.com');
 await applyLiveAction(row.state,'owner','donation.review',{id:data.id,status:'closed'});assert.equal(row.state.donationIntents[0].contact,null);
 await applyLiveAction(row.state,'owner','onboarding.public',{open:false});assert.equal(await store.save(ws.id,row.revision,row.state),true);
 assert.equal((await call(store,null,'/public/'+ws.id+'/donation','POST',intent)).status,404);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('admin-created provider is preapproved but secure account invitation remains necessary',async()=>{
 const s=newLiveWorkspace('Network','owner');const result=await applyLiveAction(s,'owner','provider.create',{name:'Real provider',zone:'Lyari'});assert.equal(s.providers[0].approved,true);
 assert.equal(s.members.length,1);const code=(await applyLiveAction(s,'owner','member.invite',{role:'provider',entityId:result.id})).inviteCode;assert.ok(code);assert.equal(s.members.length,1);
});
test('D1 public list selects only explicitly open workspaces',async(t)=>{
 let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'))}catch{t.skip('Node SQLite optional local test unavailable');return}
 const {readFile}=await import('node:fs/promises');const {D1LiveStore}=await import('../network-store-d1.js');const db=new DatabaseSync(':memory:');
 try{db.exec(await readFile(new URL('../drizzle/0000_live_workspaces.sql',import.meta.url),'utf8'));
 const adapter={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async run(){const r=stmt.run(...args);return {meta:{changes:Number(r.changes)}}},async first(){return stmt.get(...args)||null},async all(){return {results:stmt.all(...args)}}}}}}};
 const store=new D1LiveStore(adapter);const p=newLiveWorkspace('Public','one'),privateNetwork=newLiveWorkspace('Private','two');await store.create(p);await store.create(privateNetwork);assert.equal((await store.listPublic()).length,0);await applyLiveAction(p,'one','onboarding.public',{open:true});assert.equal(await store.save(p.id,0,p),true);const rows=await store.listPublic();assert.equal(rows.length,1);assert.equal(rows[0].state.id,p.id);
 }finally{db.close()}
});
