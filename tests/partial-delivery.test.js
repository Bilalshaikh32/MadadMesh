import test from 'node:test';
import assert from 'node:assert/strict';
import {newLiveWorkspace,applyLiveAction,liveView} from '../network-engine.js';
import {partialReceiptPlan,partialReceiptBinding,partialApplyReceipt} from '../partial-delivery.js';
import {missionSafetyAction} from '../mission-safety.js';
import {trackSummary} from '../tracking.js';
const fail=(fn,status)=>assert.throws(fn,e=>e.status===status);
function fixture(){
 const s=newLiveWorkspace('Partial isolated fixture','admin');
 s.members.push({id:'r-m',userId:'rider',role:'rider',entityId:'r'},{id:'p-m',userId:'provider',role:'provider',entityId:'p'},{id:'p2-m',userId:'provider2',role:'provider',entityId:'p2'},{id:'c-m',userId:'citizen',role:'citizen',entityId:null},{id:'sp-m',userId:'sponsor',role:'sponsor',entityId:null});
 s.providers.push({id:'p',name:'Fixture P1',zone:'Lyari',stock:{'ration packs':15},stockUpdatedAt:{'ration packs':new Date().toISOString()}},{id:'p2',name:'Fixture P2',zone:'Lyari',stock:{'ration packs':20},stockUpdatedAt:{'ration packs':new Date().toISOString()}});
 s.requests.push({id:'q',requesterId:'citizen',category:'ration packs',quantity:12,status:'dispatched',zone:'Lyari',publicHub:'Test hub',createdAt:new Date().toISOString()});
 s.allocations.push({id:'a',requestId:'q',providerId:'p',category:'ration packs',qty:8,status:'picked-up'},{id:'b',requestId:'q',providerId:'p2',category:'ration packs',qty:4,status:'picked-up'});
 s.missions.push({id:'m',requestId:'q',riderId:'r',status:'picked-up',allocationIds:['a','b'],providerHandoffs:{a:'2026-12-24T10:00:00Z',b:'2026-12-24T10:01:00Z'},handoffRequired:true,code:{hash:'test only'}});
 s.pledges.push({id:'sp',missionId:'m',sponsorId:'sponsor',amountPkr:100,status:'pledged'});
 return s;
}
const plan=(s,qtyA,qtyB)=>partialReceiptPlan(s,s.missions[0],{receiptQuantities:[{allocationId:'a',quantity:qtyA},{allocationId:'b',quantity:qtyB}]});
test('receipt plan is canonical, strictly limited to actual collected allocations and nonzero units',()=>{
 const s=fixture(),m=s.missions[0];
 assert.equal(partialReceiptPlan(s,m).total,12);
 const p=plan(s,5,0),reordered=partialReceiptPlan(s,m,{receiptQuantities:[{allocationId:'b',quantity:0},{allocationId:'a',quantity:5}]});
 assert.equal(partialReceiptBinding(p),partialReceiptBinding(reordered));
 assert.notEqual(partialReceiptBinding(p),partialReceiptBinding(plan(s,6,0)));
 for(const entries of [
 [{allocationId:'a',quantity:9},{allocationId:'b',quantity:0}],
 [{allocationId:'a',quantity:0},{allocationId:'b',quantity:0}],
 [{allocationId:'a',quantity:1},{allocationId:'a',quantity:1}],
 [{allocationId:'a',quantity:1}],
 [{allocationId:'a',quantity:1},{allocationId:'wrong',quantity:1}],
 [{allocationId:'a',quantity:1.5},{allocationId:'b',quantity:0}]
 ])fail(()=>partialReceiptPlan(s,m,{receiptQuantities:entries}),400);
});
test('partial receipt counts only confirmed units, splits lineage without double deduct and locks residual incident',()=>{
 const s=fixture(),m=s.missions[0],p=plan(s,5,0),stockBefore=s.providers.map(x=>x.stock['ration packs']);
 const result=partialApplyReceipt(s,m,p);
 assert.equal(result.deliveredQty,5);assert.equal(result.residualQty,7);assert.equal(result.requestRemainingQty,7);assert.equal(result.partial,true);
 assert.equal(s.requests[0].status,'dispatched');assert.equal(m.incident.status,'open');assert.equal(m.incident.reason,'partial-receipt');
 assert.equal(s.allocations.find(a=>a.id==='a').qty,5);assert.equal(s.allocations.find(a=>a.id==='a').status,'delivered');
 const split=s.allocations.find(a=>a.splitFromAllocationId==='a');
 assert.equal(split.qty,3);assert.equal(split.status,'picked-up');assert.equal(split.parentAllocationId,'a');assert.equal(m.providerHandoffs[split.id],m.providerHandoffs.a);
 assert.deepEqual(s.providers.map(x=>x.stock['ration packs']),stockBefore);assert.equal(m.code,null);
 assert.deepEqual(m.incident.residualAllocationIds,[split.id,'b']);assert.equal(trackSummary(s,'admin').missions[0].incident.allocations.length,2);
 assert.equal(trackSummary(s,'provider').missions[0].incident.allocations.length,1);
 fail(()=>partialApplyReceipt(s,m,p),409);
});
test('residual reconciliation preserves verified allocations and reopens only remaining demand',()=>{
 const s=fixture(),m=s.missions[0];partialApplyReceipt(s,m,plan(s,5,0));
 const split=s.allocations.find(a=>a.splitFromAllocationId==='a');
 missionSafetyAction(s,'provider','mission.confirmReturn',{missionId:'m',allocationId:split.id,confirmed:true,quantity:2});
 fail(()=>missionSafetyAction(s,'provider','mission.confirmReturn',{missionId:'m',allocationId:'a',confirmed:true,quantity:1}),403);
 fail(()=>missionSafetyAction(s,'admin','mission.reconcile',{missionId:'m',confirmed:true,outcomes:[{allocationId:split.id,returned:3,lost:0},{allocationId:'b',returned:0,lost:4}]}),409);
 missionSafetyAction(s,'admin','mission.reconcile',{missionId:'m',confirmed:true,outcomes:[{allocationId:split.id,returned:2,lost:1},{allocationId:'b',returned:0,lost:4}]});
 assert.equal(m.status,'partially-delivered');assert.equal(s.requests[0].status,'open');assert.equal(s.allocations.find(a=>a.id==='a').status,'delivered');
 assert.equal(s.allocations.filter(a=>a.status==='delivered').reduce((n,a)=>n+a.qty,0),5);
 assert.equal(s.allocations.filter(a=>a.status==='cancelled').reduce((n,a)=>n+a.qty,0),7);
 assert.equal(s.providers[0].stock['ration packs'],15);assert.equal(s.providers[0].stockUpdatedAt['ration packs'],undefined);
 assert.equal(trackSummary(s,'sponsor').missions[0].receiptVerifiedQty,5);
});
test('whole receipt and legacy receipt preserve normal flow; zero or tampered plan do not mutate',()=>{
 const s=fixture(),m=s.missions[0],p=plan(s,6,4);
 fail(()=>partialApplyReceipt(s,m,{...p,total:12}),409);
 assert.equal(s.allocations.length,2);assert.equal(m.status,'picked-up');
 const result=partialApplyReceipt(s,m,undefined);
 assert.equal(result.deliveredQty,12);assert.equal(result.partial,false);assert.equal(m.status,'delivered');assert.equal(s.requests[0].status,'delivered');
 assert.equal(s.allocations.filter(a=>a.status==='delivered').reduce((n,a)=>n+a.qty,0),12);
});

test('actual OTP hash binds quantity plan, partial resolution permits only residual re-dispatch',async()=>{
 const s=fixture(),pepper='isolated-test-only-network-pepper-12345678',m=s.missions[0];
 const issued=await applyLiveAction(s,'citizen','delivery.issueCode',{missionId:'m',receiptQuantities:[{allocationId:'a',quantity:5},{allocationId:'b',quantity:0}]},{pepper});
 assert.equal(issued.receiptQuantity,5);assert.equal(liveView(s,'rider').missions[0].code,undefined);
 const actual=structuredClone(m.code.receiptPlan);m.code.receiptPlan=plan(s,6,0);
 const wrong=await applyLiveAction(s,'rider','delivery.verify',{missionId:'m',code:issued.deliveryCode},{pepper});
 assert.equal(wrong.error.status,400);assert.equal(s.allocations[0].status,'picked-up');
 m.code.receiptPlan=actual;
 const result=await applyLiveAction(s,'rider','delivery.verify',{missionId:'m',code:issued.deliveryCode},{pepper});
 assert.equal(result.deliveredQty,5);assert.equal(result.residualQty,7);
 const split=s.allocations.find(a=>a.splitFromAllocationId==='a');
 await applyLiveAction(s,'provider','mission.confirmReturn',{missionId:'m',allocationId:split.id,confirmed:true,quantity:2});
 await applyLiveAction(s,'admin','mission.reconcile',{missionId:'m',confirmed:true,outcomes:[{allocationId:split.id,returned:2,lost:1},{allocationId:'b',returned:0,lost:4}]});
 assert.equal(m.status,'partially-delivered');
 // A real residual matching and dispatch, preserving the first verified receipt.
 for(const p of s.providers){p.active=true;p.approved=true;}
 s.riders.push({id:'r',name:'Rider test',zone:'Lyari',active:true});
 await applyLiveAction(s,'provider','stock.set',{providerId:'p',category:'ration packs',quantity:10});
 const matched=await applyLiveAction(s,'citizen','request.match',{requestId:'q'});
 assert.equal(matched.remaining,0);
 const reserved=s.allocations.filter(a=>a.status==='reserved');
 assert.equal(reserved.reduce((n,a)=>n+a.qty,0),7);
 for(const a of reserved)await applyLiveAction(s,'provider','allocation.decide',{allocationId:a.id,accept:true});
 const next=await applyLiveAction(s,'admin','mission.dispatch',{requestId:'q',riderId:'r'});
 const nextMission=s.missions.find(x=>x.id===next.id);
 assert.equal(nextMission.allocationIds.length,reserved.length);
 await applyLiveAction(s,'rider','mission.accept',{missionId:next.id});
 for(const a of reserved)await applyLiveAction(s,'provider','tracking.providerConfirm',{missionId:next.id,allocationId:a.id,confirmed:true});
 await applyLiveAction(s,'rider','mission.pickup',{missionId:next.id});
 const second=await applyLiveAction(s,'citizen','delivery.issueCode',{missionId:next.id},{pepper});
 assert.equal(second.receiptQuantity,7);
 const verified=await applyLiveAction(s,'rider','delivery.verify',{missionId:next.id,code:second.deliveryCode},{pepper});
 assert.equal(verified.deliveredQty,7);assert.equal(verified.requestDeliveredQty,12);assert.equal(s.requests[0].status,'delivered');
 assert.equal(s.allocations.filter(a=>a.status==='delivered').reduce((n,a)=>n+a.qty,0),12);
});
