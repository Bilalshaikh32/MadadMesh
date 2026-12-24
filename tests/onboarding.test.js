import test from 'node:test';
import assert from 'node:assert/strict';
import {newLiveWorkspace,liveIsMember} from '../network-engine.js';
import {onboardingApply,onboardingMine,onboardingAdmin,onboardingPublic,onboardingReview} from '../onboarding.js';

const payload=(role,displayName='Community Participant')=>({role,displayName,zone:'Lyari',consent:true});

test('workspace public registration must be enabled by admin',()=>{
  const state=newLiveWorkspace('Real Network','owner');
  assert.equal(onboardingPublic(state),null);
  assert.deepEqual(onboardingAdmin(state),{registrationOpen:false,applications:[]});
  assert.throws(()=>onboardingApply(state,'applicant',payload('rider')),e=>e.status===403);
  assert.throws(()=>onboardingReview(state,'applicant','onboarding.public',{open:true}),e=>e.status===403);
  onboardingReview(state,'owner','onboarding.public',{open:true});
  assert.deepEqual(onboardingPublic(state),{id:state.id,name:state.name});
  assert.throws(()=>onboardingApply(state,null,payload('rider')),e=>e.status===401);
  assert.throws(()=>onboardingApply(state,'applicant',payload('admin')),e=>e.status===400);
  assert.throws(()=>onboardingApply(state,'applicant',{...payload('citizen'),consent:false}),e=>e.status===400);
});

test('pending applications do not grant access, expose no account identifiers, and require administrator review',()=>{
  const state=newLiveWorkspace('Real Network','owner');
  onboardingReview(state,'owner','onboarding.public',{open:true});
  let result=onboardingApply(state,'rider-private-identity',{...payload('rider','Rider A'),userId:'attempt-spoof'});
  assert.equal(result.application.status,'pending');
  assert.equal(liveIsMember(state,'rider-private-identity'),false);
  assert.equal(onboardingMine(state,'another-person').application,null);
  assert.equal(onboardingMine(state,'rider-private-identity').application.userId,undefined);
  assert.equal(onboardingAdmin(state).applications[0].userId,undefined);
  assert.throws(()=>onboardingApply(state,'rider-private-identity',payload('observer')),e=>e.status===409);
  assert.throws(()=>onboardingReview(state,'rider-private-identity','onboarding.review',{applicationId:result.application.id,approve:true}),e=>e.status===403);
  onboardingReview(state,'owner','onboarding.review',{applicationId:result.application.id,approve:true});
  assert.equal(onboardingMine(state,'rider-private-identity').memberRole,'rider');
  assert.equal(onboardingMine(state,'attempt-spoof').memberRole,null);
  const member=state.members.find(m=>m.userId==='rider-private-identity');
  assert.equal(state.riders.find(r=>r.id===member.entityId).active,true);
  assert.equal(state.riders.length,1);
  assert.throws(()=>onboardingReview(state,'owner','onboarding.review',{applicationId:result.application.id,approve:true}),e=>e.status===409);
  assert.throws(()=>onboardingApply(state,'rider-private-identity',payload('citizen')),e=>e.status===409);
});

test('approval creates distinct provider entities and decline never grants membership',()=>{
  const state=newLiveWorkspace('Real Network','owner');
  onboardingReview(state,'owner','onboarding.public',{open:true});
  const a=onboardingApply(state,'provider1',payload('provider','Provider ABC')).application;
  const b=onboardingApply(state,'provider2',payload('provider','Provider ABC')).application;
  const c=onboardingApply(state,'observer1',payload('observer')).application;
  onboardingReview(state,'owner','onboarding.review',{applicationId:a.id,approve:true});
  onboardingReview(state,'owner','onboarding.review',{applicationId:b.id,approve:true});
  onboardingReview(state,'owner','onboarding.review',{applicationId:c.id,approve:false});
  assert.equal(state.providers.length,2);
  assert.notEqual(state.providers[0].id,state.providers[1].id);
  assert.equal(state.providers[0].approved,true);
  assert.equal(state.providers[0].active,true);
  assert.deepEqual(state.providers[0].stock,{});
  assert.equal(onboardingMine(state,'observer1').memberRole,null);
  assert.equal(onboardingMine(state,'observer1').application.status,'rejected');
  const limitBefore=state.onboarding.applications.length;
  const fresh=onboardingApply(state,'observer1',payload('observer')).application;
  assert.equal(fresh.status,'pending');
  assert.equal(state.onboarding.applications.length,limitBefore);
});

test('closing registration preserves pending status and permits review but not new applications',()=>{
  const state=newLiveWorkspace('Real Network','owner');
  onboardingReview(state,'owner','onboarding.public',{open:true});
  const result=onboardingApply(state,'citizen',payload('citizen'));
  onboardingReview(state,'owner','onboarding.public',{open:false});
  assert.equal(onboardingPublic(state),null);
  assert.equal(onboardingMine(state,'citizen').application.status,'pending');
  assert.throws(()=>onboardingApply(state,'sponsor',payload('sponsor')),e=>e.status===403);
  onboardingReview(state,'owner','onboarding.review',{applicationId:result.application.id,approve:true});
  assert.equal(onboardingMine(state,'citizen').memberRole,'citizen');
  assert.equal(state.members.find(m=>m.userId==='citizen').entityId,null);
});

import {handleNetwork} from '../network-api.js';
import {FileLiveStore} from '../network-store-node.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('public discovery → authenticated application → administrator review → role-authorized workspace',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'madadmesh-onboarding-'));
  try{
    const store=new FileLiveStore(join(dir,'state.json'));
    const owner='owner-private',applicant='applicant-private';
    const call=(user,path,body)=>handleNetwork(new Request('https://madadmesh.test/api/network'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),{store,identity:user});
    const read=async(response,status=200)=>{assert.equal(response.status,status,await response.clone().text());return response.json()};
    const created=await read(await call(owner,'/workspaces',{name:'Community Network'}),201);
    const id=created.workspace.id,base='/workspaces/'+id;
    assert.equal((await read(await call(null,'/public'))).workspaces.length,0);
    assert.equal((await call(applicant,base+'/application')).status,404);
    const act=async(action,payload)=>{const row=await store.get(id);return read(await call(owner,base+'/actions',{revision:row.revision,commandId:crypto.randomUUID(),action,payload}))};
    await act('onboarding.public',{open:true});
    const dirView=await read(await call(null,'/public'));
    assert.equal(dirView.workspaces[0].id,id);
    assert.equal(JSON.stringify(dirView).includes(owner),false);
    assert.equal((await call(null,base+'/application',payload('rider'))).status,401);
    const submitted=await read(await call(applicant,base+'/application',payload('rider','Volunteer')) ,201);
    assert.equal(submitted.application.status,'pending');
    assert.equal((await call(applicant,base)).status,404);
    const ownerView=await read(await call(owner,base));
    assert.equal(ownerView.workspace.onboarding.applications[0].id,submitted.application.id);
    assert.equal(JSON.stringify(ownerView).includes(applicant),false);
    await act('onboarding.review',{applicationId:submitted.application.id,approve:true});
    const status=await read(await call(applicant,base+'/application'));
    assert.equal(status.memberRole,'rider');
    const joined=await read(await call(applicant,base));
    assert.equal(joined.workspace.member.role,'rider');
    assert.equal(joined.workspace.onboarding,undefined);
  }finally{await rm(dir,{recursive:true,force:true})}
});
