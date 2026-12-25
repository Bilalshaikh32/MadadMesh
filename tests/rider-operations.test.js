import test from 'node:test';import assert from 'node:assert/strict';
import {newLiveWorkspace,applyLiveAction,liveView} from '../network-engine.js';
import {trackSummary} from '../tracking.js';
const reject=(p,status)=>assert.rejects(p,e=>e.status===status);
async function fixture(){
 const s=newLiveWorkspace('isolated rider ops','admin'),act=(u,a,p)=>applyLiveAction(s,u,a,p);
 const p=(await act('admin','provider.create',{name:'Provider',zone:'Lyari'})).id;
 const r1=(await act('admin','rider.create',{name:'Rider one',zone:'Lyari'})).id,r2=(await act('admin','rider.create',{name:'Rider two',zone:'Lyari'})).id;
 s.members.push({id:'p-member',userId:'provider',role:'provider',entityId:p},{id:'r1-member',userId:'r1',role:'rider',entityId:r1},{id:'r2-member',userId:'r2',role:'rider',entityId:r2},{id:'sp-member',userId:'sponsor',role:'sponsor',entityId:null});
 await act('provider','stock.set',{providerId:p,category:'ration packs',quantity:20});
 const req=(await act('admin','request.create',{category:'ration packs',quantity:10,zone:'Lyari',publicHub:'Public test centre'})).id;
 const a=(await act('admin','request.match',{requestId:req})).allocationIds[0];
 await act('provider','allocation.decide',{allocationId:a,accept:true});
 return {s,act,p,r1,r2,req,a};
}
test('self availability blocks dispatch and offer acceptance but does not cancel existing physical operations',async()=>{
 const {s,act,p,r1,req,a}=await fixture();
 await reject(act('provider','rider.availability',{available:false}),403);
 await act('r1','rider.availability',{available:false});
 await reject(act('admin','mission.dispatch',{requestId:req,riderId:r1}),409);
 await act('r1','rider.availability',{available:true});
 const m=(await act('admin','mission.dispatch',{requestId:req,riderId:r1})).id;
 await act('r1','rider.availability',{available:false});await reject(act('r1','mission.accept',{missionId:m}),409);assert.equal(s.missions[0].status,'offered');
 await act('r1','rider.availability',{available:true});await act('r1','mission.accept',{missionId:m});
 await act('r1','rider.availability',{available:false});assert.equal(s.missions[0].status,'accepted');
 await act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true});await act('r1','mission.pickup',{missionId:m});
 assert.equal(s.missions[0].status,'picked-up');assert.equal(s.providers.find(x=>x.id===p).stock['ration packs'],10);
});
test('decline and coordinator reassignment retain allocation/pledge/mission ID and strip previous rider access',async()=>{
 const {s,act,r1,r2,req,a}=await fixture();const m=(await act('admin','mission.dispatch',{requestId:req,riderId:r1,deliveryFeePkr:500})).id;
 const pledge=(await act('sponsor','sponsor.pledge',{missionId:m,amountPkr:200})).id;
 await reject(act('r2','mission.decline',{missionId:m,confirmedNoPhysicalHandoff:true,reason:'unavailable'}),403);
 await reject(act('r1','mission.decline',{missionId:m,reason:'unavailable'}),400);
 await act('r1','mission.decline',{missionId:m,confirmedNoPhysicalHandoff:true,reason:'unavailable'});
 assert.equal(s.missions[0].status,'awaiting-reassignment');assert.equal(s.requests[0].status,'dispatched');assert.equal(s.allocations[0].status,'accepted');assert.equal(s.pledges[0].status,'pledged');
 assert.equal(liveView(s,'r1').missions.length,0);assert.equal(trackSummary(s,'r1').missions.length,0);
 await reject(act('sponsor','sponsor.pledge',{missionId:m,amountPkr:1}),409);
 await act('r2','rider.availability',{available:false});
 await reject(act('admin','mission.reassign',{missionId:m,riderId:r2,confirmedNoPhysicalHandoff:true,reason:'rider-declined'}),409);
 await act('r2','rider.availability',{available:true});
 await act('admin','mission.reassign',{missionId:m,riderId:r2,confirmedNoPhysicalHandoff:true,reason:'rider-declined'});
 const mission=s.missions[0];assert.equal(mission.id,m);assert.equal(mission.riderId,r2);assert.equal(mission.status,'offered');assert.equal(mission.deliveryFeePkr,500);assert.deepEqual(mission.allocationIds,[a]);assert.equal(s.pledges[0].id,pledge);
 assert.equal(liveView(s,'admin').missions[0].assignmentHistory[0].riderId,r1);assert.equal(liveView(s,'r2').missions[0].assignmentHistory,undefined);
 await reject(act('r1','mission.accept',{missionId:m}),403);
 await act('r2','mission.accept',{missionId:m});
 await reject(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true,actualRiderId:r1}),409);
 await reject(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true}),400);
 await act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true,actualRiderId:r2});
 assert.equal(s.allocations[0].custodyRiderId,r2);
 await reject(act('admin','mission.reassign',{missionId:m,riderId:r1,confirmedNoPhysicalHandoff:true,reason:'other'}),409);
});
test('late evidence of handoff to prior rider opens incident even after reassignment, blocks new rider acceptance, keeps custody identity',async()=>{
 const {s,act,r1,r2,req,a}=await fixture();const m=(await act('admin','mission.dispatch',{requestId:req,riderId:r1})).id;await act('r1','mission.accept',{missionId:m});
 const actualTime=s.missions[0].acceptedAt;
 await act('admin','mission.reassign',{missionId:m,riderId:r2,confirmedNoPhysicalHandoff:true,reason:'rider-unavailable'});
 await act('provider','tracking.providerUnsafeHandoff',{missionId:m,allocationId:a,confirmed:true,unsafeAcknowledged:true,actualRiderId:r1,physicalHandoffAt:actualTime});
 assert.equal(s.allocations[0].custodyRiderId,r1);assert.equal(s.missions[0].incident.status,'open');
 await reject(act('r2','mission.accept',{missionId:m}),409);
 await act('provider','mission.confirmReturn',{missionId:m,allocationId:a,quantity:2,confirmed:true});
 await act('admin','mission.reconcile',{missionId:m,confirmed:true,outcomes:[{allocationId:a,returned:2,lost:8}]});
 assert.equal(s.missions[0].status,'cancelled');assert.equal(s.allocations[0].status,'cancelled');assert.equal(s.providers[0].stock['ration packs'],10);
});
test('new pickup schedule is enforced for normal attestation and pickup; actual early transfer is retained as incident',async()=>{
 const {s,act,r1,req,a}=await fixture();const m=(await act('admin','mission.dispatch',{requestId:req,riderId:r1})).id;await act('r1','mission.accept',{missionId:m});
 const future=new Date(Date.now()+3600000).toISOString();
 await reject(act('admin','mission.reschedule',{missionId:m,pickupAt:future}),400);
 await act('admin','mission.reschedule',{missionId:m,pickupAt:future,confirmedNoPhysicalHandoff:true});
 await reject(act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true}),409);
 await reject(act('r1','mission.pickup',{missionId:m}),409);
 assert.equal(s.allocations[0].status,'accepted');assert.equal(s.providers[0].stock['ration packs'],20);
 await act('provider','tracking.providerUnsafeHandoff',{missionId:m,allocationId:a,confirmed:true,unsafeAcknowledged:true});
 assert.equal(s.allocations[0].status,'picked-up');assert.equal(s.missions[0].incident.status,'open');
});
test('legacy schedule is advisory; newly scheduled mission can hand off after time arrives',async()=>{
 const {s,act,r1,req,a}=await fixture();const m=(await act('admin','mission.dispatch',{requestId:req,riderId:r1})).id;
 s.missions[0].scheduledPickupAt=new Date(Date.now()+3600000).toISOString(); // historical metadata without enforce flag
 await act('r1','mission.accept',{missionId:m});await act('provider','tracking.providerConfirm',{missionId:m,allocationId:a,confirmed:true});await act('r1','mission.pickup',{missionId:m});
 assert.equal(s.missions[0].status,'picked-up');
});
