import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizedTestDb} from './normalized-test-helper.mjs';
import {D1LiveStore} from '../network-store-d1.js';
import {D1ModeAwareStore} from '../storage/mode-aware-store.js';
import {newLiveWorkspace,applyLiveAction,joinLiveWorkspace} from '../network-engine.js';
import {n2ExpectedVersions} from '../storage/normalized-command.js';
import {handleNetwork} from '../network-api.js';

for(const normalized of [false,true])test('Phase 4 receipt reconciliation is actor-scoped, MFA-gated and secret-free ('+(normalized?'v2':'v1')+')',async()=>{
 const {db,adapter}=await normalizedTestDb();
 try{
  const s=newLiveWorkspace('Isolated reconciliation','owner');
  const invitation=await applyLiveAction(s,'owner','member.invite',{role:'citizen'});
  await joinLiveWorkspace(s,'citizen',invitation.inviteCode);
  const store=normalized?new D1ModeAwareStore(adapter):new D1LiveStore(adapter);
  await store.create(s);
  const row=await store.get(s.id);
  const action='member.invite',payload={role:'observer'},commandId=crypto.randomUUID();
  const base='/api/network/workspaces/'+s.id;
  const command={commandId,action,payload,...(normalized?{expectedVersions:n2ExpectedVersions(row,'owner',action,payload)}:{revision:row.revision})};
  const request=(path,uid,mfa=true,body)=>handleNetwork(new Request('https://fixture.invalid'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),{store,identity:uid,requireCoordinatorMfa:true,coordinatorMfa:mfa,commandPepper:'fixture-command-pepper-not-production-123456'});
  const posted=await request((normalized?base.replace('/network/','/network/v2/'):base)+'/actions','owner',true,command);
  assert.equal(posted.status,200,await posted.clone().text());
  const secret=(await posted.json()).result.inviteCode;
  assert.ok(secret);
  const path=base+'/command-status/'+commandId;
  const own=await request(path,'owner');assert.equal(own.status,200);
  const txt=await own.text();assert.ok(!txt.includes(secret));assert.deepEqual(JSON.parse(txt),{outcome:'committed',secretNotReplayable:true});
  assert.deepEqual(await (await request(path,'citizen')).json(),{outcome:'unknown',secretNotReplayable:false});
  assert.equal((await request(path,'stranger')).status,404);
  assert.equal((await request(path,null)).status,401);
  assert.equal((await request(path,'owner',false)).status,403);
  const beforeReplay=await store.get(s.id);
  assert.equal((await request((normalized?base.replace('/network/','/network/v2/'):base)+'/actions','owner',true,command)).status,409);
  assert.deepEqual((await store.get(s.id)).state.invites,beforeReplay.state.invites);
  assert.equal((await store.get(s.id)).revision,beforeReplay.revision);
 }finally{db.close()}
});
