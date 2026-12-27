import {normalizedCapacity} from './storage/active-capacity.js';
// Role-specific account applications. Registration is opt-in per workspace.
// Only the authenticated identity supplied by the server can apply.
import {NetworkError} from './network-engine.js';
import {ZONES} from './geography.js';
import {redactPrivateDetails} from './intake.js';
import {queueApplicationDecision} from './approval-outbox.js';

const ONBOARDING_LIMIT=100;
const ONBOARDING_PENDING_TTL=30*86400000,ONBOARDING_HISTORY_TTL=90*86400000,ONBOARDING_HISTORY_LIMIT=500;
function onboardingEffectiveStatus(a,now=Date.now()){
 return a.status==='pending'&&(!Number.isFinite(Date.parse(a.createdAt))||now-Date.parse(a.createdAt)>=ONBOARDING_PENDING_TTL)?'expired':a.status;
}
function onboardingPrune(s,now=Date.now(),keepId=null){
 const state=onboardingEnsure(s);
 for(const a of state.applications){
  if(onboardingEffectiveStatus(a,now)==='expired'&&a.status==='pending'){a.status='expired';a.reviewedAt=new Date(now).toISOString()}
 }
 // Current approved members retain their decision history. Completed/non-member
 // decisions remain discoverable for up to 90d, bounded to the newest 500.
 const active=a=>a.status==='approved'&&s.members.some(m=>m.userId===a.userId&&m.id===a.memberId);
 const pending=state.applications.filter(a=>a.status==='pending'||active(a));
 const history=state.applications.filter(a=>a.status!=='pending'&&!active(a)&&now-Date.parse(a.reviewedAt||a.createdAt)<ONBOARDING_HISTORY_TTL).sort((a,b)=>(b.id===keepId)-(a.id===keepId)||Date.parse(b.reviewedAt||b.createdAt)-Date.parse(a.reviewedAt||a.createdAt)).slice(0,ONBOARDING_HISTORY_LIMIT);
 state.applications=[...pending,...history];
 return state;
}
const onboardingRoles=['citizen','provider','rider','sponsor','observer'];
const onboardingFail=(status,message)=>{throw new NetworkError(status,message)};
const onboardingEntries=s=>s.onboarding?.applications||[];
function onboardingView(application){
  if(!application)return null;
  const {userId,...safe}=application;
  return {...safe,status:onboardingEffectiveStatus(application)};
}
function onboardingEnsure(s){
  if(!s.onboarding)s.onboarding={registrationOpen:false,applications:[]};
  return s.onboarding;
}
function onboardingActor(s,uid){
  const member=s.members.find(m=>m.userId===uid);
  if(member?.role!=='admin')onboardingFail(403,'Only the coordinator can manage applications.');
  return member;
}
function onboardingAudit(s,member,action,reference){
  s.events.unshift({id:crypto.randomUUID(),time:new Date().toISOString(),actorRole:member.role,actorMemberId:member.id,action,reference});
  if(s.events.length>500)s.events.length=500;
}
export function onboardingMine(s,uid){
  if(typeof uid!=='string'||!uid)onboardingFail(401,'Sign in to view your application.');
  const member=s.members.find(m=>m.userId===uid);
  return {registrationOpen:s.onboarding?.registrationOpen===true,application:onboardingView(onboardingEntries(s).find(a=>a.userId===uid)),memberRole:member?.role||null};
}
export function onboardingAdmin(s){
  return {registrationOpen:s.onboarding?.registrationOpen===true,applications:onboardingEntries(s).map(onboardingView)};
}
export function onboardingPublic(s){
  return s.onboarding?.registrationOpen===true?{id:s.id,name:s.name}:null;
}
export function onboardingApply(s,uid,payload){
  if(typeof uid!=='string'||!uid)onboardingFail(401,'Sign in before applying.');
  if(s.members.some(m=>m.userId===uid))onboardingFail(409,'You are already a member of this workspace.');
  if(s.onboarding?.registrationOpen!==true)onboardingFail(403,'This workspace is not accepting public applications.');
  if(!payload||typeof payload!=='object'||Array.isArray(payload))onboardingFail(400,'Invalid application.');
  const role=payload.role;if(!onboardingRoles.includes(role))onboardingFail(400,'Choose a supported participant role.');
  const raw=payload.displayName;
  if(typeof raw!=='string'||!raw.trim()||raw.trim().length>80)onboardingFail(400,'Enter a display or organization name (1–80 characters).');
  const displayName=redactPrivateDetails(raw.trim());
  if(!displayName.trim()||/\[redacted (?:email|phone|ID)\]/i.test(displayName))onboardingFail(400,'Enter a display or organization name without contact or identity details.');
  const zone=payload.zone;
  if(!ZONES.includes(zone))onboardingFail(400,'Choose a supported neighborhood.');
  if(payload.consent!==true)onboardingFail(400,'Confirm that your display name and selected role can be reviewed by the coordinator.');
  const state=onboardingPrune(s),prior=state.applications.find(a=>a.userId===uid);
  if(prior?.status==='pending')onboardingFail(409,'An application already awaits review.');
  // Reapplication after a decision is allowed; replace the applicant's record.
  // This also prevents one account filling the bounded review queue by reapplying.
  if(state.applications.filter(a=>a.status==='pending').length>=ONBOARDING_LIMIT)onboardingFail(409,'This pilot workspace has reached its application limit.');
  const application={id:crypto.randomUUID(),userId:uid,role,displayName,zone,status:'pending',createdAt:new Date().toISOString()};
  if(prior)state.applications[state.applications.indexOf(prior)]=application;
  else state.applications.push(application);
  return onboardingMine(s,uid);
}
export function onboardingReview(s,uid,action,payload){
  const member=onboardingActor(s,uid);
  if(!payload||typeof payload!=='object'||Array.isArray(payload))onboardingFail(400,'Invalid application action.');
  if(action==='onboarding.public'){
    if(typeof payload.open!=='boolean')onboardingFail(400,'Choose an application visibility setting.');
    onboardingEnsure(s).registrationOpen=payload.open;
    onboardingAudit(s,member,payload.open?'onboarding.open':'onboarding.close',s.id);
    return {registrationOpen:payload.open};
  }
  if(action!=='onboarding.review')onboardingFail(400,'Unknown application action.');
  const application=onboardingEntries(s).find(a=>a.id===payload.applicationId);
  if(!application)onboardingFail(404,'Application not found.');
  if(onboardingEffectiveStatus(application)!=='pending')onboardingFail(409,'This application has already been reviewed.');
  if(typeof payload.approve!=='boolean')onboardingFail(400,'Choose approve or decline.');
  if(payload.approve){
    if(!onboardingRoles.includes(application.role))onboardingFail(409,'Application role is no longer supported.');
    if(s.members.some(m=>m.userId===application.userId))onboardingFail(409,'This account already joined. Decline the duplicate application.');
    if(s.members.length>=100)onboardingFail(409,'Member capacity reached.');
    let entityId=null;
    if(application.role==='provider'){
      if(normalizedCapacity(s,'providers')>=50)onboardingFail(409,'Provider capacity reached.');
      entityId=crypto.randomUUID();
      s.providers.push({id:entityId,name:application.displayName,zone:application.zone,active:true,approved:true,stock:{},stockUpdatedAt:{}});
    }
    if(application.role==='rider'){
      if(normalizedCapacity(s,'riders')>=50)onboardingFail(409,'Rider capacity reached.');
      entityId=crypto.randomUUID();
      s.riders.push({id:entityId,name:application.displayName,zone:application.zone,active:true});
    }
    const joined={id:crypto.randomUUID(),userId:application.userId,role:application.role,entityId};
    s.members.push(joined);
    application.memberId=joined.id;
  }
  application.status=payload.approve?'approved':'rejected';
  application.reviewedAt=new Date().toISOString();
  const notice=queueApplicationDecision(s,application);
  onboardingAudit(s,member,payload.approve?'onboarding.approved':'onboarding.rejected',application.id);
  onboardingPrune(s,Date.now(),application.id);
  return {id:application.id,status:application.status,memberId:application.memberId||null,...notice};
}
