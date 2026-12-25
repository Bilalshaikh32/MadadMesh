import test from 'node:test';
import assert from 'node:assert/strict';
import {trackSummary} from '../tracking.js';
import {newLiveWorkspace} from '../network-engine.js';
import {missionAssertCancelable,missionAssertPickup,missionAssertNoIncident,missionAssertOtpIssue,missionRecordOtpIssue,missionRecordOtpAttempt,missionAssertOtpAttempt,missionSafetyAction,MISSION_OTP_COOLDOWN_MS,MISSION_OTP_ATTEMPT_LIMIT} from '../mission-safety.js';
const rejects=(f,status)=>assert.throws(f,e=>e.status===status);
function fixture(status='accepted'){
 const s=newLiveWorkspace('Safety isolated test','admin');
 s.members.push({id:'provider-member',userId:'provider',role:'provider',entityId:'p'},{id:'other-provider-member',userId:'other',role:'provider',entityId:'p2'},{id:'rider-member',userId:'rider',role:'rider',entityId:'r'});
 s.providers.push({id:'p',stock:{'ration packs':status==='picked-up'?5:15},stockUpdatedAt:{'ration packs':new Date().toISOString()}},{id:'p2',stock:{'ration packs':20},stockUpdatedAt:{'ration packs':new Date().toISOString()}});
 s.requests.push({id:'q',status:'dispatched',quantity:10});
 s.allocations.push({id:'a',providerId:'p',category:'ration packs',qty:10,status:status==='picked-up'?'picked-up':'accepted',requestId:'q'});
 s.missions.push({id:'m',requestId:'q',riderId:'r',status,allocationIds:['a'],handoffRequired:true,providerHandoffs:{a:new Date().toISOString()},code:{hash:'secret'},tracking:{lat:12,lon:13,receivedAt:new Date().toISOString()}});
 s.pledges.push({missionId:'m',status:'pledged'});return s;
}
test('new mission pickup requires every real provider handoff; normal cancel banned after any handoff; legacy remains explicit',()=>{
 const m={handoffRequired:true,allocationIds:['a','b'],providerHandoffs:{a:'recorded'}};
 rejects(()=>missionAssertPickup(m),409);rejects(()=>missionAssertCancelable(m),409);
 m.providerHandoffs.b='recorded';assert.doesNotThrow(()=>missionAssertPickup(m));
 const legacy={allocationIds:['a']};assert.doesNotThrow(()=>missionAssertPickup(legacy));assert.equal(legacy.providerHandoffs,undefined);
});
test('incident blocks normal actions and clears secrets/coordinates, only assigned or admin can report',()=>{
 const s=fixture();
 rejects(()=>missionSafetyAction(s,'other','mission.incident',{missionId:'m',reason:'recipient-unavailable'}),403);
 missionSafetyAction(s,'rider','mission.incident',{missionId:'m',reason:'recipient-unavailable'});
 const m=s.missions[0];assert.equal(m.incident.status,'open');assert.equal(m.code,undefined);assert.equal(m.tracking,undefined);
 for(const fn of [missionAssertNoIncident,missionAssertCancelable,missionAssertPickup,missionAssertOtpIssue,missionAssertOtpAttempt])rejects(()=>fn(m),409);
 rejects(()=>missionSafetyAction(s,'admin','mission.incident',{missionId:'m',reason:'recipient-unavailable'}),409);
});
test('incident reconciliation cannot falsely release collected stock; accepted handoff deducts until physical recount',()=>{
 const s=fixture();
 missionSafetyAction(s,'admin','mission.incident',{missionId:'m',reason:'handoff-dispute'});
 const outcome={missionId:'m',confirmed:true,outcomes:[{allocationId:'a',returned:8,lost:2}]};
 rejects(()=>missionSafetyAction(s,'admin','mission.reconcile',outcome),409);
 rejects(()=>missionSafetyAction(s,'other','mission.confirmReturn',{missionId:'m',allocationId:'a',quantity:8,confirmed:true}),403);
 missionSafetyAction(s,'provider','mission.confirmReturn',{missionId:'m',allocationId:'a',quantity:8,confirmed:true});
 rejects(()=>missionSafetyAction(s,'provider','mission.reconcile',outcome),403);
 rejects(()=>missionSafetyAction(s,'admin','mission.reconcile',{...outcome,outcomes:[{allocationId:'a',returned:7,lost:3}]}),409);
 const r=missionSafetyAction(s,'admin','mission.reconcile',outcome);
 assert.equal(r.stockRecountRequired,true);assert.equal(s.providers[0].stock['ration packs'],5);assert.equal(s.providers[0].stockUpdatedAt['ration packs'],undefined);
 assert.equal(s.missions[0].status,'cancelled');assert.equal(s.requests[0].status,'open');assert.equal(s.allocations[0].status,'cancelled');assert.equal(s.pledges[0].status,'cancelled');
 assert.equal(s.missions[0].incident.outcomes[0].returned,8);assert.equal(s.missions[0].incident.outcomes[0].lost,2);
 rejects(()=>missionSafetyAction(s,'admin','mission.reconcile',outcome),409);
});
test('picked-up incident does not double deduct or automatically restock provider',()=>{
 const s=fixture('picked-up');missionSafetyAction(s,'rider','mission.incident',{missionId:'m',reason:'goods-damaged-or-lost'});
 missionSafetyAction(s,'provider','mission.confirmReturn',{missionId:'m',allocationId:'a',quantity:10,confirmed:true});
 missionSafetyAction(s,'admin','mission.reconcile',{missionId:'m',confirmed:true,outcomes:[{allocationId:'a',returned:10,lost:0}]});
 assert.equal(s.providers[0].stock['ration packs'],5);assert.equal(s.providers[0].stockUpdatedAt['ration packs'],undefined);
});
test('OTP issue cooldown and cumulative mission-level attempt budget survive reissues',()=>{
 const m={},now=1_800_000_000_000;
 missionAssertOtpIssue(m,now);missionRecordOtpIssue(m,now);
 rejects(()=>missionAssertOtpIssue(m,now+1000),429);
 for(let i=0;i<5;i++){missionAssertOtpAttempt(m);missionRecordOtpAttempt(m);}
 missionAssertOtpIssue(m,now+MISSION_OTP_COOLDOWN_MS);missionRecordOtpIssue(m,now+MISSION_OTP_COOLDOWN_MS);
 for(let i=5;i<MISSION_OTP_ATTEMPT_LIMIT;i++){missionAssertOtpAttempt(m);missionRecordOtpAttempt(m);}
 rejects(()=>missionAssertOtpIssue(m,now+2*MISSION_OTP_COOLDOWN_MS),409);
 rejects(()=>missionAssertOtpAttempt(m),409);
 assert.equal(m.otpAttemptsTotal,MISSION_OTP_ATTEMPT_LIMIT);
});

test('incident projection scopes reason, provider allocation and reconciliation to authorized participants',()=>{
 const s=fixture('picked-up');
 s.members.push({id:'sponsor-member',userId:'sponsor',role:'sponsor',entityId:null},{id:'observer-member',userId:'observer',role:'observer',entityId:null});
 s.pledges[0].sponsorId='sponsor';missionSafetyAction(s,'rider','mission.incident',{missionId:'m',reason:'handoff-dispute'});
 const admin=trackSummary(s,'admin').missions[0],rider=trackSummary(s,'rider').missions[0],provider=trackSummary(s,'provider').missions[0],sponsor=trackSummary(s,'sponsor').missions[0];
 assert.equal(admin.incident.canReconcile,true);assert.equal(rider.incident.canReconcile,false);assert.equal(rider.incident.reason,'handoff-dispute');assert.equal(provider.incident.reason,undefined);assert.equal(provider.incident.allocations[0].canConfirmReturn,true);
 assert.equal(sponsor.incident.status,'open');assert.equal(sponsor.incident.reason,undefined);assert.deepEqual(sponsor.incident.allocations,[]);assert.equal(sponsor.location,null);assert.equal(admin.location,null);assert.equal(rider.canShare,false);
 assert.equal(trackSummary(s,'other').missions.length,0);assert.equal(trackSummary(s,'observer').missions.length,0);
});
