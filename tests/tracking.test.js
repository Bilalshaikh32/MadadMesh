import test from 'node:test';
import assert from 'node:assert/strict';
import {newLiveWorkspace,applyLiveAction,liveView} from '../network-engine.js';
import {trackAction,trackSummary,trackClear,trackPrune,TRACK_LOCATION_TTL_MS,TRACK_MIN_INTERVAL_MS} from '../tracking.js';

const createFixture=()=>{
 const s=newLiveWorkspace('Tracking workspace test','admin');
 for(const m of [
 {userId:'citizen',role:'citizen',entityId:null},{userId:'citizen-other',role:'citizen',entityId:null},
 {userId:'rider',role:'rider',entityId:'rider-1'},{userId:'rider-other',role:'rider',entityId:'rider-2'},
 {userId:'provider',role:'provider',entityId:'provider-1'},{userId:'provider-other',role:'provider',entityId:'provider-2'},
 {userId:'sponsor',role:'sponsor',entityId:null},{userId:'sponsor-other',role:'sponsor',entityId:null},{userId:'observer',role:'observer',entityId:null}
 ])s.members.push({...m,id:crypto.randomUUID()});
 s.riders.push({id:'rider-1',name:'Fixture rider',zone:'Lyari',active:true});
 s.providers.push({id:'provider-1',name:'Fixture provider',zone:'Lyari',approved:true,active:true,stock:{'ration packs':15},stockUpdatedAt:{'ration packs':new Date().toISOString()}});
 s.requests.push({id:'request-1',requesterId:'citizen',category:'ration packs',quantity:10,zone:'Lyari',publicHub:'Fixture hall',status:'dispatched',createdAt:new Date().toISOString()});
 s.allocations.push({id:'allocation-1',requestId:'request-1',providerId:'provider-1',category:'ration packs',qty:10,status:'accepted'});
 s.missions.push({id:'mission-1',requestId:'request-1',riderId:'rider-1',allocationIds:['allocation-1'],status:'accepted',deliveryFeePkr:100,createdAt:new Date().toISOString(),acceptedAt:new Date().toISOString(),code:null});
 s.pledges.push({id:'pledge-1',sponsorId:'sponsor',missionId:'mission-1',amountPkr:100,status:'pledged'});
 return s;
};
const now=1_800_000_000_000;
const location=(extra={})=>({missionId:'mission-1',consent:true,lat:24.87,lon:67.04,accuracyM:18,capturedAt:new Date(now).toISOString(),...extra});
const fails=(fn,status)=>assert.throws(fn,e=>e.status===status);
test('GPS requires consent, assigned rider, live mission, recent accurate fix and server update interval',()=>{
 const s=createFixture();
 for(const other of ['admin','citizen','provider','sponsor','observer','rider-other','outsider'])fails(()=>trackAction(s,other,'tracking.location',location(),now),403);
 fails(()=>trackAction(s,'rider','tracking.location',location({consent:false}),now),400);
 fails(()=>trackAction(s,'rider','tracking.location',location({lat:97}),now),400);
 fails(()=>trackAction(s,'rider','tracking.location',location({accuracyM:2001}),now),400);
 fails(()=>trackAction(s,'rider','tracking.location',location({capturedAt:new Date(now-61_000).toISOString()}),now),400);
 s.missions[0].status='offered';fails(()=>trackAction(s,'rider','tracking.location',location(),now),409);
 s.missions[0].status='accepted';assert.equal(trackAction(s,'rider','tracking.location',location(),now).sharing,true);
 fails(()=>trackAction(s,'rider','tracking.location',location(),now+1000),429);
 trackAction(s,'rider','tracking.location',location({lat:24.89,capturedAt:new Date(now+TRACK_MIN_INTERVAL_MS).toISOString()}),now+TRACK_MIN_INTERVAL_MS);
 assert.equal(s.missions[0].tracking.lat,24.89);
 assert.equal(s.events.filter(e=>e.action==='tracking.started').length,1);
 assert.ok(!JSON.stringify(s.events).includes('24.89'));
});
test('precise GPS is scoped to participants, expires; sponsor sees own pledge progress only, observer aggregate only',()=>{
 const s=createFixture();trackAction(s,'rider','tracking.location',location(),now);
 for(const uid of ['admin','rider','citizen','provider'])assert.equal(trackSummary(s,uid,now).missions[0].location.lat,24.87);
 for(const uid of ['citizen-other','provider-other','rider-other','sponsor-other'])assert.equal(trackSummary(s,uid,now).missions.length,0);
 const sponsor=trackSummary(s,'sponsor',now);assert.equal(sponsor.missions.length,1);assert.equal(sponsor.missions[0].location,null);assert.equal(sponsor.missions[0].publicHub,undefined);assert.equal(sponsor.missions[0].zone,'Lyari');assert.equal(sponsor.missions[0].handoffs.length,0);
 const obs=trackSummary(s,'observer',now);assert.equal(obs.missions.length,0);assert.equal(obs.aggregate.currentlySharing,1);assert.ok(!JSON.stringify(obs).includes('24.87'));
 fails(()=>trackSummary(s,'outsider',now),403);
 assert.equal(trackSummary(s,'admin',now+TRACK_LOCATION_TTL_MS+1).missions[0].location,null);
 s.missions[0].status='delivered';assert.equal(trackSummary(s,'admin',now).missions[0].location,null);
 trackClear(s,'mission-1');assert.equal(s.missions[0].tracking,undefined);
});
test('provider handoff requires own allocation, explicit confirmation, and active mission; recording is immutable',()=>{
 const s=createFixture(),p={missionId:'mission-1',allocationId:'allocation-1',confirmed:true};
 fails(()=>trackAction(s,'provider-other','tracking.providerConfirm',p,now),403);
 fails(()=>trackAction(s,'admin','tracking.providerConfirm',p,now),403);
 fails(()=>trackAction(s,'provider','tracking.providerConfirm',{...p,confirmed:false},now),400);
 assert.equal(trackAction(s,'provider','tracking.providerConfirm',p,now).confirmedAt,new Date(now).toISOString());
 assert.equal(trackSummary(s,'admin',now).missions[0].confirmedHandoffs,1);assert.equal(trackSummary(s,'citizen',now).missions[0].handoffs[0].confirmedAt,new Date(now).toISOString());
 fails(()=>trackAction(s,'provider','tracking.providerConfirm',p,now),409);
 s.missions[0].status='delivered';fails(()=>trackAction(s,'provider','tracking.providerConfirm',p,now),409);
});
test('assigned rider can clear location immediately, others cannot',()=>{
 const s=createFixture();trackAction(s,'rider','tracking.location',location(),now);
 fails(()=>trackAction(s,'admin','tracking.stop',{missionId:'mission-1'},now),403);
 assert.equal(trackAction(s,'rider','tracking.stop',{missionId:'mission-1'},now).sharing,false);
 assert.equal(s.missions[0].tracking,undefined);assert.equal(trackSummary(s,'citizen',now).missions[0].location,null);
});
test('live action and role view strip raw GPS and provider confirmation fields, cancel removes stored point',async()=>{
 const s=createFixture(),actual=new Date().toISOString();
 await applyLiveAction(s,'rider','tracking.location',location({capturedAt:actual}));
 const admin=liveView(s,'admin'),citizen=liveView(s,'citizen'),provider=liveView(s,'provider'),sponsor=liveView(s,'sponsor'),observer=liveView(s,'observer');
 for(const view of [admin,citizen,provider])assert.equal(view.tracking.missions[0].location.lat,24.87);
 for(const view of [admin,citizen])assert.equal(Object.hasOwn(view.missions[0],'tracking'),false);
 for(const view of [sponsor,observer])assert.ok(!JSON.stringify(view).includes('24.87'));
 await applyLiveAction(s,'admin','mission.cancel',{missionId:'mission-1'});
 assert.equal(s.missions[0].tracking,undefined);assert.equal(liveView(s,'citizen').tracking.missions[0].location,null);
});
test('verified recipient delivery removes GPS point and retains only physical event times',async()=>{
 const s=createFixture(),pepper='test-only-network-pepper-123456789';
 await applyLiveAction(s,'rider','mission.pickup',{missionId:'mission-1'});
 await applyLiveAction(s,'rider','tracking.location',location({capturedAt:new Date().toISOString()}));
 const c=await applyLiveAction(s,'citizen','delivery.issueCode',{missionId:'mission-1'},{pepper});
 await applyLiveAction(s,'rider','delivery.verify',{missionId:'mission-1',code:c.deliveryCode},{pepper});
 assert.equal(s.missions[0].tracking,undefined);
 const m=liveView(s,'citizen').tracking.missions[0];assert.equal(m.location,null);assert.ok(m.pickedUpAt);assert.ok(m.deliveredAt);
 assert.ok(!JSON.stringify(liveView(s,'admin')).includes('24.87'));
});

test('capture-based TTL expires before receive-only TTL; prune deletes stored stale GPS and stop preserves rate limit',()=>{
 const s=createFixture();
 trackAction(s,'rider','tracking.location',location({capturedAt:new Date(now-50_000).toISOString()}),now);
 assert.equal(trackSummary(s,'admin',now+40_001).missions[0].location,null);
 trackPrune(s,now+40_001);assert.equal(s.missions[0].tracking,undefined);
 trackAction(s,'rider','tracking.location',location({capturedAt:new Date(now+40_001).toISOString()}),now+40_001);
 trackAction(s,'rider','tracking.stop',{missionId:'mission-1'},now+40_002);
 fails(()=>trackAction(s,'rider','tracking.location',location({capturedAt:new Date(now+40_003).toISOString()}),now+40_003),429);
});
test('provider loses precise rider location after own handoff attestation',()=>{
 const s=createFixture();trackAction(s,'rider','tracking.location',location(),now);
 assert.equal(trackSummary(s,'provider',now).missions[0].location.lat,24.87);
 trackAction(s,'provider','tracking.providerConfirm',{missionId:'mission-1',allocationId:'allocation-1',confirmed:true},now);
 assert.equal(trackSummary(s,'provider',now).missions[0].location,null);
 assert.ok(trackSummary(s,'citizen',now).missions[0].location);
});
