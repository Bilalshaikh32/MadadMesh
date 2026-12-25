import test from 'node:test';
import assert from 'node:assert/strict';
import {newLiveWorkspace,liveView,applyLiveAction} from '../network-engine.js';
import {donationCreate,donationPrune} from '../donations.js';
import {handleNetwork} from '../network-api.js';

const makeInput=(submissionId=crypto.randomUUID())=>({submissionId,allocations:[{category:'ration packs',amountPkr:500},{category:'delivery fees',amountPkr:100}],contact:'donor@example.test',consent:true});
function inMemoryStore(...states){
 const rows=new Map(states.map(s=>[s.id,{revision:0,state:structuredClone(s)}]));
 return {async get(id){const row=rows.get(id);return row?structuredClone(row):null},async save(id,expected,state){const row=rows.get(id);if(row?.revision!==expected)return false;rows.set(id,{revision:expected+1,state:structuredClone(state)});return true}};
}
async function setup(name='Donation fixture'){
 const s=newLiveWorkspace(name,'admin');await applyLiveAction(s,'admin','onboarding.public',{open:true});return s;
}
function submit(store,id,body){
 const path='https://example.test/api/network/public/'+id+'/donation';
 return handleNetwork(new Request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),{store});
}
test('identical retries after lost response recover original receipt without a second CAS write; different payload conflicts',async()=>{
 const w=await setup(),store=inMemoryStore(w),input=makeInput();
 const first=await submit(store,w.id,input);assert.equal(first.status,201);const recorded=await first.json(),revision=(await store.get(w.id)).revision;
 assert.equal(recorded.replayed,false);
 // Simulated response loss: client retries with same ID and canonical equivalent details.
 const replay=await submit(store,w.id,{...input,contact:' '+input.contact+' ',allocations:[...input.allocations].reverse()});
 assert.equal(replay.status,200);const result=await replay.json();assert.equal(result.id,recorded.id);assert.equal(result.amountPkr,600);assert.equal(result.replayed,true);assert.equal(result.paymentProcessing,false);
 const snapshot=await store.get(w.id);assert.equal(snapshot.revision,revision);assert.equal(snapshot.state.donationIntents.length,1);
 for(const changed of [{...input,contact:'other@example.test'},{...input,allocations:[{category:'ration packs',amountPkr:601}]}]){
  const denied=await submit(store,w.id,changed);assert.equal(denied.status,409);
 }
 const unchanged=await store.get(w.id);assert.equal(unchanged.revision,revision);
 assert.ok(!JSON.stringify(unchanged.state).includes(input.submissionId));assert.ok(!JSON.stringify(liveView(unchanged.state,'admin')).includes('submissionHash'));assert.ok(!JSON.stringify(liveView(unchanged.state,'admin')).includes('submissionProof'));
 assert.ok(!JSON.stringify(result).includes(input.contact));
});
test('concurrent same-key donation CAS race records one commitment; fresh submission IDs remain distinct and are scoped to the selected network',async()=>{
 const w=await setup('A'),other=await setup('B'),store=inMemoryStore(w,other),input=makeInput();
 const contenders=await Promise.all([submit(store,w.id,input),submit(store,w.id,input)]);
 assert.deepEqual(contenders.map(r=>r.status).sort(),[200,201]);const [a,b]=await Promise.all(contenders.map(r=>r.json()));assert.equal(a.id,b.id);
 assert.equal((await store.get(w.id)).state.donationIntents.length,1);
 const second=await submit(store,w.id,{...input,submissionId:crypto.randomUUID()});assert.equal(second.status,201);assert.notEqual((await second.json()).id,a.id);
 const otherRes=await submit(store,other.id,input);assert.equal(otherRes.status,201);assert.notEqual((await otherRes.json()).id,a.id);assert.equal((await store.get(other.id)).state.donationIntents.length,1);
});
test('a receipt remains replayable after the coordinator closes the intention or public network; new intentions stay blocked',async()=>{
 const w=await setup(),store=inMemoryStore(w),input=makeInput(),response=await submit(store,w.id,input),record=await response.json();
 let row=await store.get(w.id);await applyLiveAction(row.state,'admin','donation.review',{id:record.id,status:'closed'});await applyLiveAction(row.state,'admin','onboarding.public',{open:false});await store.save(w.id,row.revision,row.state);
 const retry=await submit(store,w.id,input);assert.equal(retry.status,200);assert.equal((await retry.json()).id,record.id);assert.equal((await store.get(w.id)).state.donationIntents[0].contact,null);
 assert.equal((await submit(store,w.id,{...input,submissionId:crypto.randomUUID()})).status,404);
});
test('malformed keys rejected, old clients remain supported and replay proofs respect existing 30 day retention',async()=>{
 const w=await setup(),store=inMemoryStore(w);
 for(const submissionId of ['donor@example.test','arbitrary-reference',123,null,'12345678-1234-1234-1234-123456789abc']){
  assert.equal((await submit(store,w.id,{...makeInput(),submissionId})).status,400);
 }
 const legacy=makeInput();delete legacy.submissionId;assert.equal((await submit(store,w.id,legacy)).status,201);
 const copy=await setup(),input=makeInput(),now=Date.now(),original=await donationCreate(copy,input,now);
 assert.equal((await donationCreate(copy,input,now+29*86400000)).id,original.id);
 donationPrune(copy,now+30*86400000);assert.equal(copy.donationIntents.length,0);
 const fresh=await donationCreate(copy,input,now+30*86400000);assert.notEqual(fresh.id,original.id);
});
test('replay does not consume new-intention quota or full inbox capacity',async()=>{
 const w=await setup(),input=makeInput(),now=Date.now();const original=await donationCreate(w,input,now);
 for(let i=0;i<7;i++)await donationCreate(w,makeInput(),now);
 await assert.rejects(donationCreate(w,makeInput(),now),{status:429});
 assert.equal((await donationCreate(w,input,now)).id,original.id);
 for(let i=0;i<192;i++)w.donationIntents.push({id:'old-'+i,createdAt:new Date(now-86400000).toISOString(),status:'closed'});
 assert.equal(w.donationIntents.length,200);assert.equal((await donationCreate(w,input,now)).id,original.id);
 await assert.rejects(donationCreate(w,makeInput(),now),{status:429});
});
