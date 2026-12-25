import test from 'node:test';
import assert from 'node:assert/strict';
import {newLiveWorkspace,applyLiveAction,applyGuestAssistedAction,liveFreshAvailable,liveView,liveAvailable} from '../network-engine.js';
import {pilotGuestIntake,pilotAction,pilotAssertRequestHub,pilotAssertGuestReference} from '../pilot-safeguards.js';

const category='ration packs',pepper='isolated-test-network-pepper-123456789';
const future=()=>new Date(Date.now()+86400000).toISOString();
const status=n=>({status:n});
async function setup(){
 const s=newLiveWorkspace('Recovery fixture','admin'),act=(uid,a,p={})=>applyLiveAction(s,uid,a,p,{pepper});
 await act('admin','pilot.enable');
 s.members.push({id:'citizen',userId:'citizen',role:'citizen'},{id:'sponsor',userId:'sponsor',role:'sponsor'},{id:'worker',userId:'worker',role:'observer'},{id:'verifier',userId:'verifier',role:'observer'});
 const hubs=[];
 for(const [name,zone] of [['Community centre A','Lyari'],['Community centre B','Saddar']]){
  const h=(await act('admin','pilot.hub.create',{name,zone,placeType:'community-centre'})).id;await act('admin','pilot.hub.review',{hubId:h,decision:'approved',publicAccessConfirmed:true,reviewReference:'facility-permit'});hubs.push(h);
 }
 const providers=[],quality=[];
 for(const [uid,zone] of [['p-user','Lyari'],['p2-user','Saddar']]){
  const id=(await act('admin','provider.create',{name:'Verified organization '+uid,zone})).id;
  s.members.push({id:uid,userId:uid,role:'provider',entityId:id});
  await act(uid,'pilot.provider.submit',{providerId:id,organizationType:'charity',organizationName:'Organization '+uid,contactName:'Authorized contact',contactEmail:'contact@organization.example',evidenceReference:'org-evidence'});
  await act('admin','pilot.provider.review',{providerId:id,decision:'approved',evidenceReviewed:true,expiresAt:future(),reviewReference:'review-file'});
  const q={physicallyConfirmed:true,safeQuantity:10,condition:'intact',expiryAt:future(),reference:'count-original',batchId:'LOT-001',sourceReference:'source-001'};
  await act(uid,'stock.set',{providerId:id,category,quantity:10,quality:q});providers.push(id);quality.push(q);
 }
 const rider=(await act('admin','rider.create',{name:'Assigned rider',zone:'Lyari'})).id;s.members.push({id:'rider',userId:'rider',role:'rider',entityId:rider});
 const request=async()=>{const id=(await act('citizen','request.create',{hubId:hubs[0],category,quantity:5})).id;await act('citizen','request.match',{requestId:id});const a=s.allocations.find(a=>a.requestId===id&&a.status==='reserved');await act('p-user','allocation.decide',{allocationId:a.id,accept:true});return {id,a};};
 return {s,act,hubs,providers,quality,rider,request};
}

test('truthful shortage below accepted commitment is stored; explicit no-handoff release preserves original request and safely rematches elsewhere',async()=>{
 const {s,act,providers,quality,request,rider}=await setup(),{id,a}=await request();
 const report=await act('p-user','stock.set',{providerId:providers[0],category,quantity:0,quality:{...quality[0],safeQuantity:0,condition:'damaged',reference:'quarantine-count'}});
 assert.equal(s.providers[0].stock[category],0);
 assert.equal(a.status,'accepted');assert.deepEqual(report.blockedAllocationIds,[a.id]);assert.equal(liveFreshAvailable(s,s.providers[0],category),0);
 await assert.rejects(act('admin','mission.dispatch',{requestId:id,riderId:rider}),status(409));
 await assert.rejects(act('p2-user','allocation.release',{allocationId:a.id,reason:'stock-shortage',confirmedNoPhysicalHandoff:true}),status(403));
 await assert.rejects(act('p-user','allocation.release',{allocationId:a.id,reason:'stock-shortage'}),status(400));
 const released=await act('p-user','allocation.release',{allocationId:a.id,reason:'stock-shortage',confirmedNoPhysicalHandoff:true});
 assert.equal(released.requestId,id);assert.equal(a.status,'cancelled');
 const matched=await act('citizen','request.match',{requestId:id});assert.equal(matched.remaining,0);
 assert.equal(s.allocations.find(a=>a.id===matched.allocationIds[0]).providerId,providers[1]);
 assert.equal(s.requests[0].id,id);assert.equal(s.requests[0].quantity,5);assert.equal(s.requests[0].status,'open');
 assert.ok(s.events.some(e=>e.action==='allocation.released'&&e.reference===a.id));
});

test('shortage during active mission does not silently cancel commitment or infer no physical handoff; explicit safe release cancels pre-handoff and preserves other histories',async()=>{
 const {s,act,providers,quality,request,rider}=await setup(),{id,a}=await request();
 const missionId=(await act('admin','mission.dispatch',{requestId:id,riderId:rider,deliveryFeePkr:100})).id;
 await act('sponsor','sponsor.pledge',{missionId,amountPkr:100});await act('rider','mission.accept',{missionId});
 const report=await act('p-user','stock.set',{providerId:providers[0],category,quantity:0,quality:{...quality[0],safeQuantity:0,condition:'unknown',reference:'loss-report'}});
 assert.deepEqual(report.blockedAllocationIds,[a.id]);assert.equal(s.missions[0].status,'accepted');assert.equal(s.requests[0].status,'dispatched');assert.equal(a.status,'accepted');
 await assert.rejects(act('p-user','allocation.release',{allocationId:a.id,reason:'stock-shortage',confirmedNoPhysicalHandoff:true}),status(403));
 await assert.rejects(act('admin','allocation.release',{allocationId:a.id,reason:'stock-shortage'}),status(400));
 await act('admin','allocation.release',{allocationId:a.id,reason:'stock-shortage',confirmedNoPhysicalHandoff:true});
 assert.equal(s.missions[0].status,'cancelled');assert.equal(s.pledges[0].status,'cancelled');assert.equal(s.requests[0].status,'open');assert.equal(a.status,'cancelled');assert.equal(s.providers[0].stock[category],0);
});

test('hub closes immediately with active requests; pre-handoff reassignment preserves original request and cancels only obsolete mission',async()=>{
 const {s,act,hubs,request,rider}=await setup(),{id,a}=await request();
 const missionId=(await act('admin','mission.dispatch',{requestId:id,riderId:rider})).id;
 const suspension=await act('admin','pilot.hub.review',{hubId:hubs[0],decision:'suspended',reviewReference:'closure-order'});
 assert.deepEqual(suspension.affectedRequestIds,[id]);
 assert.equal(s.pilot.hubs[0].status,'suspended');assert.equal(s.missions[0].status,'offered');
 await assert.rejects(act('citizen','request.create',{hubId:hubs[0],category,quantity:1}),status(409));
 await assert.rejects(act('rider','mission.accept',{missionId}),status(409));
 assert.throws(()=>pilotAssertRequestHub(s,s.requests[0]),status(409));
 await assert.rejects(act('citizen','request.reassignHub',{requestId:id,hubId:hubs[1],reason:'hub-suspended',confirmedNoPhysicalHandoff:true}),status(403));
 await assert.rejects(act('admin','request.reassignHub',{requestId:id,hubId:hubs[1],reason:'hub-suspended'}),status(400));
 await act('admin','request.reassignHub',{requestId:id,hubId:hubs[1],reason:'hub-suspended',confirmedNoPhysicalHandoff:true});
 assert.equal(s.requests[0].hubId,hubs[1]);assert.equal(s.requests[0].status,'open');assert.equal(s.requests[0].hubHistory[0].hubId,hubs[0]);assert.equal(s.missions[0].status,'cancelled');
 assert.equal(a.status,'accepted');assert.equal(s.requests[0].id,id);
 const next=(await act('admin','mission.dispatch',{requestId:id,riderId:rider})).id;assert.notEqual(next,missionId);
});

test('legacy handoff or actual custody prevents release/reassignment after a hub closure',async()=>{
 const {s,act,hubs,request,rider}=await setup(),{id,a}=await request();
 const mid=(await act('admin','mission.dispatch',{requestId:id,riderId:rider})).id;
 await act('rider','mission.accept',{missionId:mid});const mission=s.missions[0];
 // Persisted legacy handoff before aggregate pickup.
 mission.providerHandoffs={[a.id]:new Date().toISOString()};
 await act('admin','pilot.hub.review',{hubId:hubs[0],decision:'suspended',reviewReference:'facility-closed'});
 await assert.rejects(act('admin','allocation.release',{allocationId:a.id,reason:'reassign-provider',confirmedNoPhysicalHandoff:true}),status(409));
 await assert.rejects(act('admin','request.reassignHub',{requestId:id,hubId:hubs[1],reason:'hub-suspended',confirmedNoPhysicalHandoff:true}),status(409));
 delete mission.providerHandoffs;
 // New per-allocation custody transition.
 a.status='picked-up';a.custodyDebitedAt=new Date().toISOString();
 await assert.rejects(act('admin','request.reassignHub',{requestId:id,hubId:hubs[1],reason:'hub-suspended',confirmedNoPhysicalHandoff:true}),status(409));
 assert.equal(s.requests[0].hubId,hubs[0]);assert.equal(a.status,'picked-up');
});

test('expired/revoked guest bearer may be renewed only after fresh independent assigned in-person attestation; old bearer and pending OTP revoked',async()=>{
 const {s,act,hubs,rider}=await setup();
 await act('admin','pilot.worker.authorize',{memberId:'worker',authorized:true});await act('admin','pilot.worker.authorize',{memberId:'verifier',authorized:true});
 const issued=await act('worker','pilot.intake.create',{hubId:hubs[0],category,quantity:2,submissionReference:'intake-001'});
 await applyGuestAssistedAction(s,{action:'activate',claimReference:issued.claimReference},{pepper});
 const intake=s.pilot.intakes[0],request=s.requests[0];intake.claimExpiresAt=new Date(Date.now()-1000).toISOString();
 await assert.rejects(pilotGuestIntake(s,{action:'status',claimReference:issued.claimReference}),status(404));
 assert.throws(()=>pilotAssertGuestReference(s,request),status(409));
 await assert.rejects(act('admin','pilot.intake.renew',{intakeId:intake.id,confirmed:true}),status(409));
 await assert.rejects(act('admin','pilot.intake.recoveryRequest',{intakeId:intake.id,verifierMemberId:'worker'}),status(400));
 await assert.rejects(act('verifier','pilot.intake.recoveryAttest',{intakeId:intake.id,verifiedInPerson:true,verificationReference:'check-001'}),status(403));
 await act('admin','pilot.intake.recoveryRequest',{intakeId:intake.id,verifierMemberId:'verifier'});
 assert.equal(liveView(s,'verifier').pilot.intakes[0].id,intake.id);
 assert.equal(liveView(s,'worker').pilot.intakes[0].recovery,undefined);
 await assert.rejects(act('verifier','pilot.intake.recoveryAttest',{intakeId:intake.id,verifiedInPerson:false,verificationReference:'check-001'}),status(400));
 await assert.rejects(act('verifier','pilot.intake.recoveryAttest',{intakeId:intake.id,verifiedInPerson:true,verificationReference:'12345-1234567-1'}),status(400));
 assert.equal(intake.recovery.attestedAt,undefined);
 await act('verifier','pilot.intake.recoveryAttest',{intakeId:intake.id,verifiedInPerson:true,verificationReference:'offline-check-001'});
 // Revocation invalidates any recovery in progress, so require a fresh attestation.
 await act('admin','pilot.intake.revokeReference',{intakeId:intake.id,reason:'lost-or-exposed'});
 await assert.rejects(act('admin','pilot.intake.renew',{intakeId:intake.id,confirmed:true}),status(409));
 await act('admin','pilot.intake.recoveryRequest',{intakeId:intake.id,verifierMemberId:'verifier'});
 await act('verifier','pilot.intake.recoveryAttest',{intakeId:intake.id,verifiedInPerson:true,verificationReference:'offline-check-002'});
 // Explicitly emulate a receipt awaiting validation, including cumulative limits.
 s.missions.push({id:'active-mission',requestId:request.id,riderId:rider,status:'picked-up',allocationIds:[],code:{hash:'outstanding-code'},otpIssuesTotal:3,otpAttemptsTotal:2});
 request.status='dispatched';
 const renewed=await act('admin','pilot.intake.renew',{intakeId:intake.id,confirmed:true});
 assert.notEqual(renewed.claimReference,issued.claimReference);
 assert.equal(s.missions[0].code,undefined);assert.equal(s.missions[0].otpIssuesTotal,3);assert.equal(s.missions[0].otpAttemptsTotal,2);
 assert.doesNotThrow(()=>pilotAssertGuestReference(s,request));
 await assert.rejects(pilotGuestIntake(s,{action:'status',claimReference:issued.claimReference}),status(404));
 assert.equal((await pilotGuestIntake(s,{action:'status',claimReference:renewed.claimReference})).request.id,request.id);
 await assert.rejects(act('admin','pilot.intake.renew',{intakeId:intake.id,confirmed:true}),status(409));
 assert.ok(!JSON.stringify(liveView(s,'admin')).includes(renewed.claimReference));assert.ok(!JSON.stringify(liveView(s,'verifier')).includes(renewed.claimReference));
 assert.ok(intake.recoveryHistory.some(e=>e.action==='renewed'));assert.ok(intake.recoveryHistory.some(e=>e.action==='revoked'));
});

test('formatted sensitive identity and phone strings cannot enter pilot evidence or stock references',async()=>{
 const {s,act,providers,quality}=await setup();
 for(const reference of ['12345-1234567-1','CNIC_12345_1234567_1','CNIC1234512345671','PHONE-0300-1234567','0300_1234567','contact@example.test']){
   await assert.rejects(act('p-user','pilot.provider.submit',{providerId:providers[0],organizationName:'Organization',organizationType:'charity',contactName:'Contact',contactEmail:'contact@organization.example',evidenceReference:reference}),status(400));
   await assert.rejects(act('p-user','stock.set',{providerId:providers[0],category,quantity:10,quality:{...quality[0],reference}}),status(400));
   assert.ok(!JSON.stringify(s.events).includes(reference));
 }
});
