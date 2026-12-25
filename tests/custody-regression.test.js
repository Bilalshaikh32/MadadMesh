import test from 'node:test';import assert from 'node:assert/strict';
import {newLiveWorkspace,applyLiveAction,liveAvailable} from '../network-engine.js';
const fail=(p,status)=>assert.rejects(p,e=>e.status===status);
async function fixture(strict=false){
 const s=newLiveWorkspace('isolated custody regression','admin'),act=(uid,action,payload)=>applyLiveAction(s,uid,action,payload);
 if(strict)await act('admin','pilot.enable',{});
 const p=(await act('admin','provider.create',{name:'Provider',zone:'Lyari'})).id,r=(await act('admin','rider.create',{name:'Rider',zone:'Lyari'})).id;
 s.members.push({id:'provider-member',userId:'provider',role:'provider',entityId:p},{id:'rider-member',userId:'rider',role:'rider',entityId:r});
 let hubId,quality;
 if(strict){
  hubId=(await act('admin','pilot.hub.create',{name:'Community Centre',zone:'Lyari',placeType:'community-centre'})).id;
  await act('admin','pilot.hub.review',{hubId,decision:'approved',publicAccessConfirmed:true,reviewReference:'permission-123'});
  await act('provider','pilot.provider.submit',{providerId:p,organizationType:'charity',organizationName:'Provider',contactName:'Fixture Contact',contactEmail:'test@example.invalid',evidenceReference:'file-abc'});
  await act('admin','pilot.provider.review',{providerId:p,decision:'approved',evidenceReviewed:true,expiresAt:new Date(Date.now()+86400000).toISOString(),reviewReference:'review-abc'});
  quality={physicallyConfirmed:true,safeQuantity:15,condition:'intact',expiryAt:new Date(Date.now()+86400000).toISOString(),reference:'count-abc',batchId:'LOT-001',sourceReference:'source-abc'};
 }
 await act('provider','stock.set',{providerId:p,category:'ration packs',quantity:20,...strict?{quality}:{}});
 const req=(await act('admin','request.create',{category:'ration packs',quantity:10,zone:'Lyari',...(strict?{hubId}:{publicHub:'Test public hub'})})).id;
 const a=(await act('admin','request.match',{requestId:req})).allocationIds[0];
 await act('provider','allocation.decide',{allocationId:a,accept:true});
 const m=(await act('admin','mission.dispatch',{requestId:req,riderId:r})).id;await act('rider','mission.accept',{missionId:m});
 return {s,act,p,r,req,a,m,quality,provider:s.providers[0],allocation:s.allocations[0],mission:s.missions[0]};
}
test('provider custody debits at handoff, not aggregate pickup; physical recount between them is preserved',async()=>{
 const {s,act,p,a,m,provider,allocation}=await fixture(true);
 await act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true});
 assert.equal(allocation.status,'picked-up');assert.equal(allocation.custodyDebitQty,10);assert.equal(provider.stock['ration packs'],10);assert.equal(provider.pilotStock['ration packs'].safeQuantity,5);
 assert.equal(liveAvailable(s,p,'ration packs'),10);
 await fail(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true}),409);
 await fail(act('admin','mission.cancel',{missionId:m}),409);
 // Actual recount corrects stock while physical custody is already recorded.
 const quality={...provider.pilotStock['ration packs'],physicallyConfirmed:true,safeQuantity:3,reference:'actual-recount'};
 await act('provider','stock.set',{providerId:p,category:'ration packs',quantity:7,quality});
 await act('rider','mission.pickup',{missionId:m});
 assert.equal(provider.stock['ration packs'],7);assert.equal(provider.pilotStock['ration packs'].safeQuantity,3);
 assert.equal(s.missions[0].status,'picked-up');
 await fail(act('rider','mission.pickup',{missionId:m}),409);
});
test('strict pilot suspension rejects normal handoff; actual unsafe transfer is recorded and reconciles without a second debit',async()=>{
 const {s,act,p,a,m,provider,allocation,mission}=await fixture(true);
 await act('admin','pilot.provider.review',{providerId:p,decision:'suspended',reviewReference:'suspension-abc'});
 await fail(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true}),409);
 assert.equal(provider.stock['ration packs'],20);assert.equal(allocation.status,'accepted');assert.equal(mission.providerHandoffs,undefined);
 await fail(act('provider','tracking.providerUnsafeHandoff',{missionId:m,allocationId:a,confirmed:true}),400);
 await act('provider','tracking.providerUnsafeHandoff',{missionId:m,allocationId:a,confirmed:true,unsafeAcknowledged:true});
 assert.equal(allocation.status,'picked-up');assert.equal(provider.stock['ration packs'],10);assert.equal(provider.pilotStock['ration packs'].safeQuantity,0);
 assert.equal(provider.stockUpdatedAt['ration packs'],undefined);assert.equal(mission.incident.status,'open');assert.equal(mission.incident.reason,'unsafe-handoff');
 await fail(act('rider','mission.pickup',{missionId:m}),409);await fail(act('admin','mission.cancel',{missionId:m}),409);
 await act('provider','mission.confirmReturn',{missionId:m,allocationId:a,confirmed:true,quantity:4});
 await act('admin','mission.reconcile',{missionId:m,confirmed:true,outcomes:[{allocationId:a,returned:4,lost:6}]});
 assert.equal(provider.stock['ration packs'],10);assert.equal(mission.status,'cancelled');assert.equal(s.requests[0].status,'open');
});
test('already-accounted physical recount requires explicit timing evidence, no duplicate debit',async()=>{
 const {act,p,a,m,provider,allocation,mission}=await fixture(false);
 await fail(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true,inventoryAlreadyCounted:true}),409);
 const physicalHandoffAt=mission.acceptedAt;
 await act('provider','stock.set',{providerId:p,category:'ration packs',quantity:10});
 await act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true,inventoryAlreadyCounted:true,physicalHandoffAt});
 assert.equal(provider.stock['ration packs'],10);assert.equal(allocation.custodyDebitQty,0);assert.equal(allocation.custodyAccounting,'already-counted');
 await act('rider','mission.pickup',{missionId:m});assert.equal(provider.stock['ration packs'],10);
});
test('legacy provider attestation in an accepted mission is accounted once on aggregate pickup',async()=>{
 const {act,a,m,provider,allocation,mission}=await fixture(false);
 mission.providerHandoffs={[a]:new Date().toISOString()};
 assert.equal(allocation.status,'accepted');assert.equal(provider.stock['ration packs'],20);
 await act('rider','mission.pickup',{missionId:m});assert.equal(provider.stock['ration packs'],10);assert.equal(allocation.custodyAccounting,'legacy-pickup');
});
test('unsafe handoff records a short accounting discrepancy without negative stock',async()=>{
 const {act,a,m,provider,allocation,mission}=await fixture(false);
 provider.stock['ration packs']=3; // isolated state representing actual insufficient inventory declaration before late evidence
 await act('provider','tracking.providerUnsafeHandoff',{missionId:m,allocationId:a,confirmed:true,unsafeAcknowledged:true});
 assert.equal(provider.stock['ration packs'],0);assert.equal(allocation.custodyDebitQty,3);assert.equal(allocation.custodyAccountingDiscrepancy,7);assert.equal(mission.incident.status,'open');
 await act('admin','mission.reconcile',{missionId:m,confirmed:true,outcomes:[{allocationId:a,returned:0,lost:10}]});assert.equal(provider.stock['ration packs'],0);
});
test('strict pilot hub loses approval before physical handoff; normal attestation does not mutate custody',async()=>{
 const {s,act,a,m,provider,allocation}=await fixture(true);
 s.pilot.hubs[0].status='suspended'; // safety state independently changed while mission active
 await fail(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true}),409);
 assert.equal(provider.stock['ration packs'],20);assert.equal(allocation.status,'accepted');
 await act('provider','tracking.providerUnsafeHandoff',{missionId:m,allocationId:a,confirmed:true,unsafeAcknowledged:true});
 assert.equal(provider.stock['ration packs'],10);assert.equal(s.missions[0].incident.status,'open');
});
test('new accepted mission cancellation requires a verified no-handoff declaration',async()=>{
 const {act,m,mission,allocation}=await fixture(true);
 await fail(act('admin','mission.cancel',{missionId:m}),400);
 assert.equal(mission.status,'accepted');assert.equal(allocation.status,'accepted');
 await act('admin','mission.cancel',{missionId:m,confirmedNoPhysicalHandoff:true});
 assert.equal(mission.status,'cancelled');assert.equal(allocation.status,'accepted');
});
test('expired guest reference blocks additional normal custody handoff without hiding actual transfer',async()=>{
 const {s,act,a,m,provider,allocation}=await fixture(true);
 const req=s.requests[0];req.guestAssisted=true;req.requesterId=null;req.assistedIntakeId='guest-audit-intake';
 s.pilot.intakes.push({id:'guest-audit-intake',requestId:req.id,status:'guest-claimed',claimHash:'synthetic-test-only',claimExpiresAt:new Date(Date.now()-1000).toISOString()});
 const count=provider.stock['ration packs'];
 await fail(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true}),409);
 assert.equal(provider.stock['ration packs'],count);assert.equal(allocation.status,'accepted');
 await act('provider','tracking.providerUnsafeHandoff',{missionId:m,allocationId:a,confirmed:true,unsafeAcknowledged:true});
 assert.equal(allocation.status,'picked-up');assert.equal(s.missions[0].incident.status,'open');
});
