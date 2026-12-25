import test from 'node:test';
import assert from 'node:assert/strict';
import {newLiveWorkspace,applyLiveAction,liveImpact,liveImpactCSV,liveNeedRadar,liveView} from '../network-engine.js';
import {partialReceiptPlan,partialApplyReceipt} from '../partial-delivery.js';
import {donationPublic} from '../donations.js';
import {trackSummary} from '../tracking.js';
const pepper='test-only-integrity-pepper-12345678';
const act=(s,user,action,payload)=>applyLiveAction(s,user,action,payload,{pepper});
const now=()=>new Date().toISOString();
function partialFixture(){
 const s=newLiveWorkspace('Isolated impact fixture','admin');
 s.members.push({id:'c-m',userId:'citizen',role:'citizen',entityId:null},{id:'p-m',userId:'provider',role:'provider',entityId:'p'},{id:'r-m',userId:'rider',role:'rider',entityId:'r'},{id:'s-m',userId:'sponsor',role:'sponsor',entityId:null});
 s.providers.push({id:'p',name:'Synthetic provider',zone:'Lyari',active:true,approved:true,stock:{'ration packs':5},stockUpdatedAt:{'ration packs':now()}});
 s.riders.push({id:'r',name:'Synthetic rider',zone:'Lyari',active:true});
 s.requests.push({id:'q',requesterId:'citizen',category:'ration packs',quantity:8,status:'dispatched',zone:'Lyari',publicHub:'Synthetic public hub',createdAt:now()});
 s.allocations.push({id:'a',requestId:'q',providerId:'p',category:'ration packs',qty:8,status:'picked-up',providerMemberId:'p-m'});
 s.missions.push({id:'m',requestId:'q',riderId:'r',riderMemberId:'r-m',quantity:8,status:'picked-up',allocationIds:['a'],providerHandoffs:{a:now()},handoffRequired:true,deliveryFeePkr:120});
 s.pledges.push({id:'pledge-test',missionId:'m',sponsorId:'sponsor',amountPkr:100,status:'pledged'});s.onboarding={registrationOpen:true,applications:[]};return s;
}
test('cancel only remaining request after partial receipt preserves previously verified delivered units',async()=>{
 const s=partialFixture(),m=s.missions[0];
 const plan=partialReceiptPlan(s,m,{receiptQuantities:[{allocationId:'a',quantity:5}]});
 partialApplyReceipt(s,m,plan);
 const res=s.allocations.find(a=>a.splitFromAllocationId==='a');
 await act(s,'admin','mission.reconcile',{missionId:'m',confirmed:true,outcomes:[{allocationId:res.id,returned:0,lost:3}]});
 assert.equal(s.requests[0].status,'open');assert.equal(liveImpact(s).categories[0].delivered,5);
 await act(s,'citizen','request.cancel',{requestId:'q'});
 const c=liveImpact(s).categories[0];assert.equal(c.delivered,5);assert.equal(c.requested,5);assert.equal(c.allocated,5);
 assert.equal(s.pledges[0].disposition,'partial-receipt-review');assert.equal(liveImpact(s).partialCommitmentReviewPkr,100);assert.equal(c.cancelledOutstanding,3);assert.equal(c.originalRequested,8);assert.equal(liveImpact(s).requests,1);
 assert.equal(donationPublic(s).impact.categories[0].delivered,5);
 assert.match(liveImpactCSV(s),/"ration packs","5","5","5"/);
});
test('fresh timestamp does not make quarantined inventory usable or an unsafe commitment dispatchable',()=>{
 const s=partialFixture(),p=s.providers[0];const stamp=now();const tomorrow=new Date(Date.now()+86400000).toISOString();
 s.pilot={enabled:true,hubs:[{id:'h',name:'Synthetic hub',status:'approved',zone:'Lyari'}],workers:[],intakes:[]};
 p.pilotVerification={status:'approved',contactName:'Contact',contactEmail:'contact@example.test',reviewedBy:'admin',reviewReference:'review',expiresAt:tomorrow};
 p.stock={'ration packs':20};p.stockUpdatedAt={'ration packs':stamp};
 p.pilotStock={'ration packs':{batchId:'B1',sourceReference:'source',condition:'damaged',safeQuantity:0,expiryAt:tomorrow,reference:'count',confirmedAt:stamp,confirmedBy:'p-m'}};
 s.requests[0]={...s.requests[0],hubId:'h',status:'open',quantity:5};s.missions=[];s.allocations[0]={...s.allocations[0],qty:5,status:'accepted',batchId:'B1'};
 const radar=liveNeedRadar(s,{includeAdminDetails:true}),c=liveImpact(s).categories[0];
 assert.equal(c.reportedAvailable,15);assert.equal(c.available,0);assert.equal(c.blockedAvailable,15);
 assert.equal(radar.categories[0].freshAvailable,0);assert.equal(radar.categories[0].blockedCommitmentQty,5);
 assert.equal(radar.actions[0].nextAction,'resolve-unsafe-stock');
 assert.equal(radar.stockAlerts[0].reason,'safety-review');
 assert.equal(radar.stockAlerts[0].status,'fresh');
 s.pilot.hubs[0].status='suspended';assert.equal(liveNeedRadar(s,{includeAdminDetails:true}).actions[0].nextAction,'review-hub');
});

test('sponsor options and rider tracking show actual residual mission quantity not original request',()=>{
 const s=partialFixture();const r=s.requests[0];r.quantity=10;r.status='dispatched';s.allocations[0].qty=6;s.allocations[0].status='accepted';s.missions[0].quantity=6;s.missions[0].status='accepted';
 assert.equal(liveView(s,'sponsor').sponsorshipOptions[0].quantity,6);
 assert.equal(liveView(s,'rider').missions[0].quantity,6);
 assert.equal(trackSummary(s,'rider').missions[0].quantity,6);
 delete s.missions[0].quantity;assert.equal(trackSummary(s,'rider').missions[0].quantity,6);
});
