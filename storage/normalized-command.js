import {N2_TABLES,n2Key} from './normalized-projection.js';
import {n2Digest,n2ScopedDependencies} from './normalized-store-d1.js';
import {NetworkError,liveView,applyLiveAction} from '../network-engine.js';
import {trackAction,trackPrune} from '../tracking.js';

const n2CmdRoles=['admin','citizen','provider','rider','sponsor','observer'];
const n2CmdVersionKey=(table,id)=>n2Key(table,id);
const n2CmdScope=(...parts)=>n2Key(...parts);
function n2CmdTarget(action,p,member){
 const out=[];
 const add=(t,id)=>{if(typeof id==='string'&&id)out.push([t,id]);};
 if(action==='stock.set')add('stock_levels',n2Key(p.providerId,p.category));
 else if(['request.match','request.cancel','request.reschedule','request.reassignHub','mission.dispatch'].includes(action))add('requests',p.requestId);
 else if(action.startsWith('allocation.'))add('allocations',p.allocationId);
 else if(action.startsWith('mission.')||action.startsWith('delivery.')||action==='sponsor.pledge'||action.startsWith('tracking.'))add('missions',p.missionId);
 else if(action==='sponsor.cancelPledge')add('pledges',p.pledgeId);
 else if(action.startsWith('pilot.provider.')||action==='provider.approve')add('providers',p.providerId);
 else if(action==='rider.availability')add('riders',member.entityId);
 else if(action==='pilot.hub.review')add('hubs',p.hubId);
 else if(action.startsWith('pilot.intake.')&&p.intakeId)add('intakes',p.intakeId);
 else if(action==='member.revoke'||action==='pilot.worker.authorize')add('members',p.memberId);
 else if(action==='onboarding.review')add('applications',p.applicationId);
 else if(action==='onboarding.notification.retry')add('notification_outbox',p.notificationId);
 else if(action==='donation.review')add('donation_intents',p.id);
 if(['tracking.providerConfirm','tracking.providerUnsafeHandoff','mission.confirmReturn'].includes(action))add('allocations',p.allocationId);
 if(['mission.dispatch','mission.reassign'].includes(action))add('riders',p.riderId);
 return out;
}
export function n2ExpectedVersions(row,identity,action,payload){
 const member=row.state.members.find(m=>m.userId===identity);
 const view=n2View(row,identity,{bounded:false}),out={config:row.configVersion};
 for(const [table,target] of n2CmdTarget(action,payload,member)){
  const key=n2CmdVersionKey(table,target);if(Object.hasOwn(view.versions,key))out[key]=view.versions[key];
 }
 return out;
}
function n2CmdSafeResult(result){
 const {inviteCode,claimReference,deliveryCode,allowUncertain,...safe}=result||{};
 return {...safe,secretNotReplayable:!!(inviteCode||claimReference||deliveryCode)};
}
export function n2View(row,identity,{bounded=true}={}){
 const view=liveView(row.state,identity),versions={},historyCounts={};
 if(bounded){
  const terminal=r=>['cancelled','delivered','partially-delivered','declined'].includes(r?.status);
  const activeRequestIds=new Set(row.state.requests.filter(r=>!terminal(r)).map(r=>r.id));
  const activeMissionIds=new Set(row.state.missions.filter(m=>!terminal(m)).map(m=>m.id));
  const predicates={
   requests:r=>!terminal(r),allocations:r=>activeRequestIds.has(r.requestId)||!terminal(r),
   missions:r=>!terminal(r),providers:r=>r.active!==false&&!r.retiredAt,riders:r=>r.active!==false&&!r.retiredAt,
   pledges:r=>r.status==='pledged'&&activeMissionIds.has(r.missionId),
   events:()=>false
  };
  for(const [key,isActive] of Object.entries(predicates)){
   const all=view[key]||[],active=all.filter(isActive),history=all.filter(r=>!isActive(r));
   historyCounts[key]=history.length;
   view[key]=[...active,...history.slice(key==='events'?0:-25,key==='events'?50:undefined)];
  }
  if(view.pilot?.intakes){
   const all=view.pilot.intakes,active=all.filter(i=>i.status==='pending-recipient'||i.status==='expired'||activeRequestIds.has(i.requestId)),ids=new Set(active.map(i=>i.id)),history=all.filter(i=>!ids.has(i.id));
   historyCounts.intakes=history.length;view.pilot.intakes=[...active,...history.slice(-25)];
  }
  const shownMissionIds=new Set(view.missions.map(m=>m.id));
  if(view.tracking?.missions)view.tracking.missions=view.tracking.missions.filter(m=>!terminal(m)||shownMissionIds.has(m.id)).slice(0,250);
 }

 const add=(table,id)=>{const r=row.projection.records[table]?.get(id);if(r)versions[n2CmdVersionKey(table,id)]=r.version;};
 for(const [field,table] of Object.entries({members:'members',providers:'providers',riders:'riders',requests:'requests',allocations:'allocations',missions:'missions',pledges:'pledges',donationIntents:'donation_intents'})){
  for(const r of view[field]||[])add(table,r.id);
 }
 add('members',view.member.id);if(view.member.role==='rider')add('riders',view.member.entityId);
 for(const p of view.providers||[])for(const category of view.categories||[]){
  const id=n2Key(p.id,category),r=row.projection.records.stock_levels.get(id);
  if(view.member.role==='admin'||view.member.role==='provider')versions[n2CmdVersionKey('stock_levels',id)]=r?.version??-1;
 }
 for(const m of view.sponsorshipOptions||[])add('missions',m.missionId);
 for(const a of view.onboarding?.applications||[])add('applications',a.id);
 for(const n of view.onboarding?.notifications||[])add('notification_outbox',n.id);
 for(const h of view.pilot?.hubs||[])add('hubs',h.id);
 for(const i of view.pilot?.intakes||[])add('intakes',i.id);
 // Tracking participants can have a mission in the scoped tracking view without
 // a role-visible mission record (e.g. provider or sponsor).
 for(const t of view.tracking?.missions||[])if(view.member.role!=='observer')add('missions',t.id);
 return {...view,apiVersion:2,versions,configVersion:row.configVersion,historyCounts};
}
function n2CmdTracking(row,state,identity,action,payload){
 const m=state.members.find(x=>x.userId===identity),mission=state.missions.find(x=>x.id===payload.missionId);
 if(!m||m.role!=='rider'||!mission||mission.riderId!==m.entityId||(mission.riderMemberId&&mission.riderMemberId!==m.id))throw new NetworkError(403,'Only the assigned rider can share location.');
 if(!(action==='tracking.stop'&&payload.clearSaved===true)&&(typeof payload.shareId!=='string'||!/^[a-f0-9-]{36}$/i.test(payload.shareId)))throw new NetworkError(400,'Start an explicit GPS sharing session first.');
 const tr=mission._n2Tracking||{};
 if(action==='tracking.start'){
  if(payload.consent!==true||!['accepted','picked-up'].includes(mission.status)||mission.incident?.status==='open')throw new NetworkError(409,'Explicit consent and an active assigned mission are required.');
  // Idempotent new consent session; invalidate a previous device's upload.
  if(tr.shareId!==payload.shareId){delete mission.tracking;mission._n2Tracking={...tr,sharing:true,shareId:payload.shareId};}
  return {id:mission.id,sharing:true};
 }
 if(!(action==='tracking.stop'&&payload.clearSaved===true)&&(tr.shareId!==payload.shareId||!tr.sharing))throw new NetworkError(409,'GPS sharing session ended. Start sharing again.');
 const result=trackAction(state,identity,action,payload);
 if(action==='tracking.stop')mission._n2Tracking={...tr,sharing:false,shareId:null};
 return result;
}
export async function n2ExecuteCommand(store,id,identity,input,{pepper,commandPepper,assertMfa=()=>{}}={}){
 const {commandId,action,payload,expectedVersions}=input||{};
 if(typeof commandPepper!=='string'||commandPepper.length<32)throw new NetworkError(503,'Durable command protection unavailable.');
 if(typeof commandId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(commandId)||typeof action!=='string'||!payload||typeof payload!=='object'||Array.isArray(payload)||!expectedVersions||typeof expectedVersions!=='object'||Array.isArray(expectedVersions))throw new NetworkError(400,'Provide command ID, action, payload and target versions.');
 const proof=await n2Digest(commandPepper,{action,payload,expectedVersions});
 let recoveryGeneration;
 for(let attempt=0;attempt<4;attempt++){
  const row=await store.get(id),member=row?.state.members.find(m=>m.userId===identity);
  if(!member||!n2CmdRoles.includes(member.role))throw new NetworkError(404,'Workspace not found.');
  if(attempt===0)recoveryGeneration=row.recoveryFreezeId??null;
  else if((row.recoveryFreezeId??null)!==recoveryGeneration)throw new NetworkError(409,'Workspace recovered during this action. Refresh and review.');
  if(member.role==='admin')assertMfa();
  const prior=await store.receipt(id,identity,commandId);
  if(prior){
   if(prior.payload_proof===null||prior.action!==action||prior.payload_proof!==proof)throw new NetworkError(409,'Command already recorded or associated with different input.');
   const result=JSON.parse(prior.result||'{}');
   if(result.secretNotReplayable)throw new NetworkError(409,'Action already applied. Secret cannot be replayed; use the authorized recovery or reissue workflow.');
   return {row,result,replayed:true};
  }
  const trackingOnly=['tracking.start','tracking.location','tracking.stop'].includes(action);
  for(const [table,target] of n2CmdTarget(action,payload,member)){
   // Tracking uses its own consent epoch/row guard; a relevant changed mission
   // still invalidates the assignment and is checked server-side.
   if(trackingOnly)continue;
   const key=n2CmdVersionKey(table,target),actual=row.projection.records[table]?.get(target)?.version??-1;
   if(!Object.hasOwn(expectedVersions,key)||expectedVersions[key]!==actual)throw new NetworkError(409,'Target record changed. Refresh and review before retrying.');
  }
  if(['sla.configure','request.policy.configure','onboarding.public','pilot.enable'].includes(action)&&expectedVersions.config!==row.configVersion)throw new NetworkError(409,'Workspace policy changed. Refresh and review.');
  const state=structuredClone(row.state);
  let result,scopes;
  if(trackingOnly){
   result=n2CmdTracking(row,state,identity,action,payload);
   scopes=[n2CmdScope('member',identity),n2CmdScope('mission',payload.missionId)];
  }else{result=await applyLiveAction(state,identity,action,payload,{pepper});scopes=n2ScopedDependencies(row,identity,action,payload);}
  const safeResult=n2CmdSafeResult(result);
  if(await store.commit(row,state,{scopes,trackingOnly,command:{identity,commandId,action,proof,safeResult}})){
   const latest=await store.get(id);
   return {row:latest,result,replayed:false};
  }
 }
 throw new NetworkError(409,'Related records changed. Refresh and retry.');
}
