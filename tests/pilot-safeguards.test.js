import test from 'node:test';
import assert from 'node:assert/strict';
import {pilotAction,pilotResolveHub,pilotProviderEligible,pilotStockEligible,pilotStockChange,pilotStockPickup,pilotCommittedReady,pilotAllocationBatch,pilotView} from '../pilot-safeguards.js';
const now=Date.parse('2026-12-24T00:00:00Z'),expiry='2027-01-01T00:00:00Z';
function setup(){
 const admin={id:'admin',userId:'admin-user',role:'admin'},provider={id:'provider',userId:'provider-user',role:'provider',entityId:'org'},worker={id:'worker',userId:'worker-user',role:'citizen'},citizen={id:'citizen',userId:'citizen-user',role:'citizen'};
 const org={id:'org',name:'Org',active:true,approved:true,stock:{'ration packs':10}};
 const s={id:'workspace',providers:[org],members:[admin,provider,worker,citizen],events:[],requests:[],allocations:[]};
 return {s,admin,provider,worker,citizen,org};
}
const doAction=(s,m,action,p={})=>pilotAction(s,m,action,p,now);
async function hub(s,admin){
 const {id}=await doAction(s,admin,'pilot.hub.create',{name:'Community Centre',zone:'Lyari',placeType:'community-centre'});
 await doAction(s,admin,'pilot.hub.review',{hubId:id,decision:'approved',reviewReference:'facility-perm-001',publicAccessConfirmed:true});
 return id;
}
test('legacy preserves free text and no invented approvals; strict new requests require exact registered approved hub',async()=>{
 const {s,admin,citizen,org}=setup();assert.equal(pilotResolveHub(s,{publicHub:'Legacy'}),null);assert.equal(pilotProviderEligible(s,org,now),true);
 await doAction(s,admin,'pilot.enable');assert.throws(()=>pilotResolveHub(s,{publicHub:'Private residence'}),{status:400});assert.equal(pilotProviderEligible(s,org,now),false);
 await assert.rejects(doAction(s,citizen,'pilot.hub.create',{name:'Private home',zone:'Lyari',placeType:'school'}),{status:403});
 const {id}=await doAction(s,admin,'pilot.hub.create',{name:'School',zone:'Lyari',placeType:'school'});
 assert.throws(()=>pilotResolveHub(s,{hubId:id}),{status:409});
 await assert.rejects(doAction(s,admin,'pilot.hub.review',{hubId:id,decision:'approved',reviewReference:'hub-check'}),{status:400});
 await doAction(s,admin,'pilot.hub.review',{hubId:id,decision:'approved',reviewReference:'hub-check',publicAccessConfirmed:true});
 assert.deepEqual(pilotResolveHub(s,{hubId:id,publicHub:'ignored injection'}),{hubId:id,zone:'Lyari',publicHub:'School'});
 assert.throws(()=>pilotResolveHub(s,{hubId:id,zone:'Saddar'}),{status:400});
 assert.equal(pilotView(s,citizen).hubs[0].reviewReference,undefined);
});
test('strict activation does not silently migrate in-flight legacy work',async()=>{
 const {s,admin}=setup();s.requests.push({id:'legacy',status:'open'});
 await assert.rejects(doAction(s,admin,'pilot.enable'),{status:409});
 assert.equal(s.pilot,undefined);
});
test('membership approval is not verification; independent review, expiry and suspension are required',async()=>{
 const {s,admin,provider,citizen,org}=setup();await doAction(s,admin,'pilot.enable');
 await doAction(s,provider,'pilot.provider.submit',{providerId:'org',organizationName:'Registered Org',organizationType:'charity',contactName:'Authorized Contact',contactEmail:'contact@org.example',evidenceReference:'registered-evidence'});
 assert.equal(pilotProviderEligible(s,org,now),false);
 await assert.rejects(doAction(s,provider,'pilot.provider.review',{providerId:'org',decision:'approved',evidenceReviewed:true,expiresAt:expiry,reviewReference:'check-file'}),{status:403});
 await assert.rejects(doAction(s,admin,'pilot.provider.review',{providerId:'org',decision:'approved',expiresAt:expiry,reviewReference:'check-file'}),{status:400});
 await doAction(s,admin,'pilot.provider.review',{providerId:'org',decision:'approved',evidenceReviewed:true,expiresAt:expiry,reviewReference:'check-file'});
 assert.equal(pilotProviderEligible(s,org,now),true);assert.equal(pilotProviderEligible(s,org,Date.parse(expiry)),false);
 assert.equal(pilotView(s,citizen,now).verifications.length,0);
 assert.equal(pilotView(s,provider,Date.parse(expiry)).verifications[0].verification.displayStatus,'expired');
 await doAction(s,admin,'pilot.provider.review',{providerId:'org',decision:'suspended',reviewReference:'hold-file'});
 assert.equal(pilotProviderEligible(s,org,now),false);
 await doAction(s,provider,'pilot.provider.submit',{providerId:'org',organizationName:'Registered Org',organizationType:'charity',contactName:'Authorized Contact',contactEmail:'contact@org.example',evidenceReference:'renewal-evidence'});
 assert.equal(org.pilotVerification.status,'pending');
 assert.ok(org.pilotVerificationHistory.some(x=>x.status==='approved'));
});
test('strict stock cap requires physically confirmed intact fresh quantity, subtracts reservation, blocks unsafe pickup',async()=>{
 const {s,admin,provider,org}=setup();await doAction(s,admin,'pilot.enable');
 assert.equal(pilotStockEligible(s,org,'ration packs',now),0);
 assert.throws(()=>pilotStockChange(s,provider,org,'ration packs',10,{},now),{status:400});
 const quality={physicallyConfirmed:true,condition:'intact',safeQuantity:6,expiryAt:expiry,reference:'stock-count-001',batchId:'LOT-001',sourceReference:'source-001'};
 assert.throws(()=>pilotStockChange(s,provider,org,'ration packs',10,{quality:{...quality,expiryAt:null}},now),{status:400});
 pilotStockChange(s,provider,org,'ration packs',10,{quality},now);
 assert.equal(pilotStockEligible(s,org,'ration packs',now),6);
 assert.equal(pilotAllocationBatch(s,org,'ration packs'),'LOT-001');
 assert.throws(()=>pilotStockChange(s,provider,org,'ration packs',10,{quality:{...quality,batchId:'invalid batch'}},now),{status:400});
 s.allocations.push({providerId:'org',category:'ration packs',qty:4,status:'accepted',batchId:'LOT-001'});
 assert.equal(pilotStockEligible(s,org,'ration packs',now),2);
 assert.equal(pilotCommittedReady(s,org,'ration packs',now),false);
 org.pilotVerification={status:'approved',contactName:'Contact',contactEmail:'contact@org.example',reviewedBy:'admin',reviewReference:'review',expiresAt:expiry};
 assert.equal(pilotCommittedReady(s,org,'ration packs',now),true);
 assert.throws(()=>pilotStockChange(s,provider,org,'ration packs',10,{quality:{...quality,batchId:'LOT-002'}},now),{status:409});
 s.allocations[0].batchId='LOT-other';assert.equal(pilotCommittedReady(s,org,'ration packs',now),false);
 s.allocations[0].batchId='LOT-001';
 pilotStockChange(s,provider,org,'ration packs',10,{quality:{...quality,safeQuantity:3}},now);
 assert.equal(pilotCommittedReady(s,org,'ration packs',now),false);
 pilotStockChange(s,provider,org,'ration packs',10,{quality},now);
 pilotStockPickup(s,org,'ration packs',4,now);s.allocations[0].status='picked-up';org.stock['ration packs']-=4;
 assert.equal(pilotStockEligible(s,org,'ration packs',now),2);
 assert.equal(pilotStockEligible(s,org,'ration packs',now+25*3600000),0);
 const projected=pilotView(s,provider,now).verifications[0].stockQuality['ration packs'];
 assert.equal(projected.batchId,'LOT-001');assert.equal(projected.pickedUpQuantity,4);assert.equal(projected.remainingSafeQuantity,2);assert.equal(projected.reservedQuantity,0);assert.ok(projected.history.some(q=>q.event==='pickup'));
 assert.throws(()=>pilotStockPickup(s,org,'ration packs',1,now+25*3600000),{status:409});
 pilotStockChange(s,provider,org,'ration packs',6,{quality:{...quality,condition:'damaged',safeQuantity:0}},now);
 assert.equal(pilotStockEligible(s,org,'ration packs',now),0);
 assert.throws(()=>pilotStockChange(s,provider,org,'ration packs',10,{quality:{...quality,batchId:'LOT-003'}},now),{status:409});
});
test('authorized worker creates minimal pending intake; only independent citizen claims and owns actual request',async()=>{
 const {s,admin,worker,citizen}=setup();await doAction(s,admin,'pilot.enable');const hubId=await hub(s,admin);
 const data={hubId,category:'ration packs',quantity:1,submissionReference:'intake-001',name:'must not persist',phone:'must not persist'};
 await assert.rejects(doAction(s,worker,'pilot.intake.create',data),{status:403});
 await doAction(s,admin,'pilot.worker.authorize',{memberId:worker.id,authorized:true});
 const t=await doAction(s,worker,'pilot.intake.create',data);
 assert.equal(t.status,'pending-recipient');assert.equal(s.requests.length,0);
 assert.equal(pilotView(s,worker,now).intakes[0].claimHash,undefined);
 assert.equal(pilotView(s,worker,now).intakes[0].name,undefined);
 assert.equal(pilotView(s,citizen,now).intakes.length,0);
 await assert.rejects(doAction(s,worker,'pilot.intake.create',data),{status:409});
 await assert.rejects(doAction(s,worker,'pilot.intake.claim',{claimReference:t.claimReference}),{status:403});
 const r=await doAction(s,citizen,'pilot.intake.claim',{claimReference:t.claimReference});
 assert.equal(s.requests[0].id,r.id);assert.equal(s.requests[0].requesterId,citizen.userId);assert.equal(s.requests[0].hubId,hubId);
 await assert.rejects(doAction(s,citizen,'pilot.intake.claim',{claimReference:t.claimReference}),{status:409});
 assert.ok(s.events.every(e=>!JSON.stringify(e).includes(t.claimReference)));
});
