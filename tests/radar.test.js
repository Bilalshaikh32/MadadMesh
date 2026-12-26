import test from 'node:test';
import assert from 'node:assert/strict';
import {applyLiveAction,joinLiveWorkspace,newLiveWorkspace,liveView,liveNeedRadar,liveStockFreshness,liveDeadline,liveImpactCSV} from '../network-engine.js';
const H=3600000;
async function setup(){
 const s=newLiveWorkspace('Radar isolated test','admin');
 async function invite(role,uid,entityId=null){const code=(await applyLiveAction(s,'admin','member.invite',{role,entityId})).inviteCode;await joinLiveWorkspace(s,uid,code)}
 async function provider(name,zone,uid,qty){const p=(await applyLiveAction(s,'admin','provider.create',{name,zone})).id;await invite('provider',uid,p);await applyLiveAction(s,'admin','provider.approve',{providerId:p,approved:true});await applyLiveAction(s,uid,'stock.set',{providerId:p,category:'ration packs',quantity:qty});return s.providers.find(x=>x.id===p)}
 await invite('citizen','citizen');await invite('observer','observer');await invite('sponsor','sponsor');const fresh=await provider('Pantry A','Lyari','pa',60),stale=await provider('Pantry B','Saddar','pb',50),legacy=await provider('Pantry C','Korangi','pc',20);await provider('Water hub','Gulshan','pd',0);
 const now=Date.now(),iso=t=>new Date(t).toISOString();stale.stockUpdatedAt['ration packs']=iso(now-25*H);delete legacy.stockUpdatedAt;
 await applyLiveAction(s,'admin','request.policy.configure',{activeRequests:3,outstandingUnitsPerCategory:150});
 const request=(category,quantity,zone,neededBy)=>applyLiveAction(s,'citizen','request.create',{category,quantity,zone,publicHub:'Test public hall',neededBy});
 const first=(await request('ration packs',100,'Lyari',iso(now+H))).id;const second=(await request('ration packs',30,'Saddar',iso(now+3*H))).id;await request('bottled water',7,'Gulshan',null);
 // Simulate a past deadline in persistent state without submitting an invalid past request.
 s.requests.find(r=>r.id===second).neededBy=iso(now-1000);
 return {s,fresh,stale,legacy,first,second,now};
}
test('Need Radar reconciles zone demand, category network gap, fresh stock and deadline counts without mixing units',async()=>{
 const {s,first,now}=await setup();const radar=liveNeedRadar(s,{includeAdminDetails:true,now});
 const ration=radar.categories.find(c=>c.category==='ration packs'),lyari=radar.zones.find(r=>r.zone==='Lyari'&&r.category==='ration packs'),saddar=radar.zones.find(r=>r.zone==='Saddar'&&r.category==='ration packs');
 assert.equal(ration.unmatched,130);assert.equal(ration.freshAvailable,60);assert.equal(ration.unconfirmedAvailable,70);assert.equal(ration.networkGap,70);assert.equal(lyari.localGap,40);assert.equal(saddar.localGap,30);
 assert.equal(radar.summary.openRequests,3);assert.equal(radar.summary.overdueRequests,1);assert.equal(radar.summary.dueSoonRequests,1);assert.equal(radar.summary.withoutDeadline,1);
 assert.equal(radar.summary.unconfirmedListings,2);assert.equal(radar.actions[0].deadlineStatus,'overdue');assert.equal(radar.actions[1].requestId,first);assert.equal(radar.actions[1].nextAction,'approve-request');
 assert.equal(radar.categories.find(c=>c.category==='bottled water').networkGap,7);assert.equal(radar.stockAlerts.length,2);
 // A single reservation reduces both open demand and free fresh stock by the same amount.
 const match=await applyLiveAction(s,'admin','request.match',{requestId:first});assert.equal(match.remaining,40);assert.equal(s.allocations.length,1);assert.equal(s.allocations[0].qty,60);
 const next=liveNeedRadar(s,{now});assert.equal(next.categories[0].networkGap,70);assert.equal(next.categories[0].freshAvailable,0);assert.equal(next.categories[0].unmatched,70);
});
test('stale and old untimestamped stock never matches until actual count is reconfirmed',async()=>{
 const {s,fresh,stale,legacy,first,now}=await setup();
 assert.equal(liveStockFreshness(fresh,'ration packs',now).status,'fresh');assert.equal(liveStockFreshness(stale,'ration packs',now).status,'stale');assert.equal(liveStockFreshness(legacy,'ration packs',now).status,'unknown');assert.equal(liveStockFreshness(legacy,'blankets',now).status,'unreported');
 const initial=await applyLiveAction(s,'admin','request.match',{requestId:first});assert.equal(initial.remaining,40);assert.equal(s.allocations.some(a=>a.providerId===stale.id||a.providerId===legacy.id),false);
 await assert.rejects(()=>applyLiveAction(s,'pa','stock.set',{providerId:stale.id,category:'ration packs',quantity:50}),/belongs to another/);
 const confirmation=await applyLiveAction(s,'pb','stock.set',{providerId:stale.id,category:'ration packs',quantity:50});assert.ok(confirmation.lastConfirmedAt);assert.equal(liveStockFreshness(stale,'ration packs').status,'fresh');
 const rematch=await applyLiveAction(s,'admin','request.match',{requestId:first});assert.equal(rematch.remaining,0);assert.equal(s.allocations.some(a=>a.providerId===stale.id&&a.qty===40),true);
 const original=stale.stockUpdatedAt['ration packs'];stale.stockUpdatedAt['ration packs']=new Date(Date.now()+H).toISOString();assert.equal(liveStockFreshness(stale,'ration packs').status,'unknown');stale.stockUpdatedAt['ration packs']=original;
});
test('observer and sponsor see safe aggregates only; citizen/provider cannot see cross-workspace alerts',async()=>{
 const {s,first,now}=await setup();const admin=liveView(s,'admin'),observer=liveView(s,'observer'),sponsor=liveView(s,'sponsor'),citizen=liveView(s,'citizen'),provider=liveView(s,'pa');
 assert.ok(admin.radar.actions.length>0);assert.ok(admin.radar.stockAlerts.length>0);
 for(const role of [observer,sponsor]){assert.equal(role.radar.actions.length,0);assert.equal(role.radar.stockAlerts.length,0);assert.equal(role.requests.length,0);assert.equal(role.providers.length,0);const txt=JSON.stringify(role.radar);assert.ok(!txt.includes(first));assert.ok(!txt.includes('Test public hall'));assert.ok(!txt.includes('Pantry A'));}
 assert.equal(citizen.radar,null);assert.equal(provider.radar,null);assert.equal(provider.providers.length,1);assert.equal(provider.providers[0].stockFreshness['ration packs'].status,'fresh');
 assert.equal(citizen.requests.find(r=>r.id===first).deadlineStatus,'due-soon');assert.equal(liveDeadline({status:'delivered',neededBy:new Date(now-1000).toISOString()},now),'closed');
 const csv=liveImpactCSV(s);assert.match(csv,/Need Radar as of/);assert.match(csv,/Network minimum shortage/);assert.match(csv,/Local coverage gap/);assert.ok(!csv.includes(first));assert.ok(!csv.includes('Test public hall'));assert.ok(!csv.includes('Pantry A'));
});
test('cancelled and delivered requests are excluded from radar and stale stock does not cancel confirmed commitments',async()=>{
 const {s,fresh,first,second,now}=await setup();
 await applyLiveAction(s,'admin','request.match',{requestId:first});const allocation=s.allocations.find(a=>a.requestId===first);
 fresh.stockUpdatedAt['ration packs']=new Date(now-25*H).toISOString();
 await applyLiveAction(s,'pa','allocation.decide',{allocationId:allocation.id,accept:true});
 assert.equal(s.allocations.find(a=>a.id===allocation.id).status,'accepted');
 await applyLiveAction(s,'citizen','request.cancel',{requestId:second});
 const r=liveNeedRadar(s,{now});assert.equal(r.summary.openRequests,2);assert.equal(r.summary.overdueRequests,0);
});
