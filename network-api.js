import {n2QueryPage} from './storage/normalized-query.js';
import {n2ExecuteCommand,n2View} from './storage/normalized-command.js';
// Live API. The caller passes trusted platform identity, never client-provided role claims.
import {NetworkError,newLiveWorkspace,joinLiveWorkspace,applyLiveAction,liveView,liveIsMember,liveWorkspaceSummary,liveImpactCSV,applyGuestAssistedAction} from './network-engine.js';
import {onboardingApply,onboardingMine} from './onboarding.js';
import {donationCreate,donationPublic} from './donations.js';
import {trackPrune} from './tracking.js';
import {flushApprovalNotification} from './approval-outbox.js';
import {networkPageDecode,NETWORK_PAGE_MAX} from './network-pagination.js';
const networkHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function networkJSON(body,status=200){return new Response(JSON.stringify(body),{status,headers:networkHeaders})}
async function networkBody(request){if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))throw new NetworkError(415,'Expected application/json.');const max=8192;if(Number(request.headers.get('Content-Length'))>max)throw new NetworkError(413,'Request body too large.');if(!request.body)throw new NetworkError(400,'Missing request body.');let size=0;const chunks=[];const reader=request.body.getReader();try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw new NetworkError(413,'Request body too large.')}chunks.push(value)}}finally{reader.releaseLock()}const buffer=new Uint8Array(size);let at=0;for(const c of chunks){buffer.set(c,at);at+=c.byteLength}try{const obj=JSON.parse(new TextDecoder().decode(buffer));if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error();return obj}catch{throw new NetworkError(400,'Invalid JSON request.')}}
function networkPaging(url){
 const raw=url.searchParams.get('limit'),limit=raw===null?NETWORK_PAGE_MAX:Number(raw);
 if(!Number.isInteger(limit)||limit<1||limit>NETWORK_PAGE_MAX)throw new NetworkError(400,'Page limit must be between 1 and 50.');
 try{return {limit,cursor:networkPageDecode(url.searchParams.get('cursor'))}}catch{throw new NetworkError(400,'Invalid page cursor.')}
}
async function networkPage(store,url,options){
 const paging=networkPaging(url);
 if(typeof store.listPage==='function')return store.listPage({...options,...paging});
 // Compatibility for lightweight local/test stores; never misreport cursor support.
 if(paging.cursor)throw new NetworkError(503,'Pagination unavailable.');
 const rows=options.kind==='public'?await store.listPublic():options.kind==='applications'?await store.listApplications(options.uid):await store.list(options.uid);
 return {rows:rows.slice(0,paging.limit),nextCursor:null};
}
const networkIdValid=id=>/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id||'');
async function networkMemberView(store,id,uid){const r=await store.get(id);if(!r||!liveIsMember(r.state,uid))throw new NetworkError(404,'Workspace not found.');return r}
function networkTokenMatch(expected,given){if(typeof expected!=='string'||!expected||typeof given!=='string'||given.length>256)return false;let mismatch=expected.length^given.length;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^(given.charCodeAt(i)||0);return mismatch===0}
export async function handleNetwork(request,{store,identity,pepper,smokeToken,adminSetupToken,requireAdminSetup=false,requireAdminClaim=false,requireCoordinatorMfa=false,coordinatorMfa=false,maintenanceToken,rateLimitPublic,rateLimitAdmin,requireDurableLimits=false,devMode=false,notificationOptions,commandPepper}={}){
 try{
  const url=new URL(request.url),v2=url.pathname.startsWith('/api/network/v2/'),path=v2?url.pathname.replace('/api/network/v2/','/api/network/'):url.pathname;const method=request.method;
  if(v2&&!store?.normalized)return networkJSON({error:'Normalized workspace API is not enabled.'},503);
  if(path==='/api/network/status'&&method==='GET')return networkJSON({ready:!!store,authenticated:!!identity,mode:devMode?'local-development':'live',verificationConfigured:!!pepper,apiVersion:store?.normalized?2:1});
  if(path==='/api/network/smoke'&&method==='POST'){
   if(!networkTokenMatch(smokeToken||'',request.headers.get('X-MadadMesh-Smoke-Token')||''))return networkJSON({error:'Not found.'},404);
   if(!store||typeof store.smoke!=='function')return networkJSON({pass:false,ready:false},503);
   const result=await store.smoke();return networkJSON(result,result.pass?200:502);
  }
  if(path==='/api/network/maintenance'&&method==='POST'){if(!networkTokenMatch(maintenanceToken||'',request.headers.get('X-MadadMesh-Maintenance-Token')||''))return networkJSON({error:'Not found.'},404);if(!store||typeof store.pruneExpiredLocations!=='function')return networkJSON({error:'Maintenance unavailable.'},503);return networkJSON(await (typeof store.runMaintenance==='function'?store.runMaintenance():store.pruneExpiredLocations()));}
  if(path==='/api/network/maintenance/status'&&method==='GET'){if(!networkTokenMatch(maintenanceToken||'',request.headers.get('X-MadadMesh-Maintenance-Token')||''))return networkJSON({error:'Not found.'},404);if(!store||typeof store.maintenanceHealth!=='function')return networkJSON({error:'Maintenance health unavailable.'},503);return networkJSON(await store.maintenanceHealth());}
  if(method==='POST'){const origin=request.headers.get('Origin');if((origin&&origin!==url.origin)||(requireAdminClaim&&identity&&origin!==url.origin))return networkJSON({error:'Cross-origin or missing-origin state-changing request is not accepted.'},403)}
  if(path==='/api/network/public'&&method==='GET'){
    if(!store)return networkJSON({error:'Live network database is not configured.'},503);
    const {rows,nextCursor}=await networkPage(store,url,{kind:'public'});return networkJSON({workspaces:rows.map(r=>donationPublic(r.state)).filter(Boolean),paymentProcessing:false,nextCursor});
  }
  const donationPath=path.match(/^\/api\/network\/public\/([^/]+)\/donation$/);
  if(donationPath&&method==='POST'){
    if(!store)return networkJSON({error:'Live network database is not configured.'},503);
    const id=donationPath[1];if(!networkIdValid(id))throw new NetworkError(404,'Network not found.');if(requireDurableLimits&&!rateLimitPublic)throw new NetworkError(503,'Abuse protection temporarily unavailable.');if(rateLimitPublic&&!await rateLimitPublic('donation',id))throw new NetworkError(429,'Too many contribution attempts. Try again later.');
    const input=await networkBody(request);
    for(let i=0;i<3;i++){const row=await store.get(id);if(!row)throw new NetworkError(404,'Network not found.');const state=structuredClone(row.state);trackPrune(state);const result=await donationCreate(state,input);if(result.replayed)return networkJSON(result,200);if(await store.save(id,row.revision,state))return networkJSON(result,201)}
    return networkJSON({error:'Network changed. Please retry.'},409);
  }
  const assistedPath=path.match(/^\/api\/network\/public\/([^/]+)\/assisted$/);
  if(assistedPath&&method==='POST'){
    if(!store||!networkIdValid(assistedPath[1]))throw new NetworkError(404,'Assisted request reference unavailable.');
    const input=await networkBody(request),id=assistedPath[1];if(requireDurableLimits&&!rateLimitPublic)throw new NetworkError(503,'Abuse protection temporarily unavailable.');if(rateLimitPublic&&!await rateLimitPublic('assisted',id))throw new NetworkError(429,'Too many request checks. Try again later.');
    for(let i=0;i<3;i++){const row=await store.get(id);if(!row)throw new NetworkError(404,'Assisted request reference unavailable.');const state=structuredClone(row.state);const result=await applyGuestAssistedAction(state,input,{pepper});if(input.action==='status')return networkJSON(result);trackPrune(state);if(await store.save(id,row.revision,state))return networkJSON(result)}
    return networkJSON({error:'Network changed. Please retry.'},409);
  }
  if(!identity||typeof identity!=='string')return networkJSON({error:'Sign in to use Live Workspace.'},401);
  if(!store)return networkJSON({error:'Live network database is not configured.'},503);
  const workspaceView=row=>(row.mode==='normalized'||row.mode==='rollback-frozen')?n2View(row,identity):liveView(row.state,identity);
  const assertMfa=()=>{if(requireCoordinatorMfa&&!coordinatorMfa)throw new NetworkError(403,'Complete coordinator two-step verification first.');};
  const memberView=async id=>{const row=await networkMemberView(store,id,identity);if(liveWorkspaceSummary(row.state,identity)?.role==='admin')assertMfa();return row;};
  if(path==='/api/network/applications'&&method==='GET'){const {rows,nextCursor}=await networkPage(store,url,{kind:'applications',uid:identity});return networkJSON({applications:rows.map(r=>({workspaceId:r.state.id,workspaceName:r.state.name,...onboardingMine(r.state,identity)})),nextCursor});}
  if(path==='/api/network/workspaces'){
   if(method==='GET'){const scope=url.searchParams.get('scope');if(scope==='admin')assertMfa();const {rows,nextCursor}=await networkPage(store,url,{kind:'member',uid:identity,scope,includeAdmin:!requireCoordinatorMfa||coordinatorMfa});const summaries=rows.map(r=>({...liveWorkspaceSummary(r.state,identity),revision:r.revision}));return networkJSON({workspaces:summaries.filter(w=>(!requireCoordinatorMfa||coordinatorMfa||w.role!=='admin')&&(scope==='admin'?w.role==='admin':scope==='participant'?w.role!=='admin':true)),nextCursor});}
   if(method==='POST'){
    assertMfa();
    const input=await networkBody(request);
    if(requireDurableLimits&&!rateLimitAdmin)throw new NetworkError(503,'Abuse protection temporarily unavailable.');if(rateLimitAdmin&&!await rateLimitAdmin(identity))throw new NetworkError(429,'Too many coordinator setup attempts. Wait before retrying.');
    if(requireAdminSetup&&!networkTokenMatch(adminSetupToken||'',input.adminSetupCode))throw new NetworkError(403,'Administrator setup requires the private setup code.');
    const s=newLiveWorkspace(input.name,identity);
    let r;
    if(requireAdminClaim){
      if(typeof store.createClaimedAdminWorkspace!=='function')throw new NetworkError(503,'Verified coordinator setup is temporarily unavailable.');
      s.pilot={enabled:true,hubs:[],intakes:[],workers:[]};
      r=await store.createClaimedAdminWorkspace(s,identity,3);
      if(!r.created)throw new NetworkError(r.reason==='quota'?409:403,r.reason==='quota'?'Workspace limit reached.':'This private administrator setup code is already claimed by the authorized account.');
    }else{
      const rows=await store.list(identity);if(rows.filter(x=>liveWorkspaceSummary(x.state,identity)?.role==='admin').length>=3)throw new NetworkError(409,'Workspace limit reached.');
      r=await store.create(s);
    }
    return networkJSON({revision:r.revision,workspace:workspaceView(r)},201);
   }
   return networkJSON({error:'Method not allowed.'},405);
  }
  const recordPage=path.match(/^\/api\/network\/workspaces\/([^/]+)\/records\/([a-z]+)$/);
  if(v2&&recordPage&&method==='GET'){
   const row=await memberView(recordPage[1]);if(row.mode!=='normalized'&&row.mode!=='rollback-frozen')throw new NetworkError(409,'Workspace has not migrated.');
   const limit=url.searchParams.has('limit')?Number(url.searchParams.get('limit')):25;
   return networkJSON(await n2QueryPage(store.normalized,row,identity,recordPage[2],{limit,cursor:url.searchParams.get('cursor'),filter:url.searchParams.get('filter')||'all',pepper:commandPepper}));
  }
  // An actor may reconcile only their own committed command; no payload or secret is returned.
  const receiptPath=path.match(/^\/api\/network\/workspaces\/([^/]+)\/command-status\/([A-Za-z0-9_-]{8,100})$/);
  if(receiptPath&&method==='GET'){
   if(!networkIdValid(receiptPath[1]))throw new NetworkError(404,'Workspace not found.');
   const row=await memberView(receiptPath[1]);let receipt;
   if(row.mode==='normalized'||row.mode==='rollback-frozen'){
    const prior=await store.normalized.receipt(receiptPath[1],identity,receiptPath[2]);
    if(prior){const result=JSON.parse(prior.result||'{}');receipt={outcome:prior.result==null?'recorded':result.error?'rejected':'committed',secretNotReplayable:!!result.secretNotReplayable};}
   }else{
    const prior=row.state.commands?.find(c=>c.id===receiptPath[2]&&c.userId===identity);
    if(prior)receipt={outcome:prior.outcome||'recorded',secretNotReplayable:!!prior.secretNotReplayable};
   }
   return networkJSON(receipt||{outcome:'unknown',secretNotReplayable:false});
  }
  const suffix=path.match(/^\/api\/network\/workspaces\/([^/]+)(?:\/(join|actions|report|application))?$/);if(!suffix||!networkIdValid(suffix[1]))return networkJSON({error:'Not found.'},404);const [,id,operation]=suffix;
  if(operation==='application'&&['GET','POST'].includes(method)){
    if(method==='GET'){const row=await store.get(id);if(!row)throw new NetworkError(404,'Network not found.');const mine=onboardingMine(row.state,identity);if(!mine.registrationOpen&&!mine.application&&!mine.memberRole)throw new NetworkError(404,'Network not found.');return networkJSON(mine)}
    const input=await networkBody(request);
    if(requireDurableLimits&&!rateLimitPublic)throw new NetworkError(503,'Abuse protection temporarily unavailable.');if(rateLimitPublic&&(!await rateLimitPublic('application-ip',id)||!await rateLimitPublic('application',id+'|'+identity)))throw new NetworkError(429,'Too many application attempts. Try again later.');
    for(let i=0;i<3;i++){const row=await store.get(id);if(!row)throw new NetworkError(404,'Network not found.');const state=structuredClone(row.state);trackPrune(state);const result=await onboardingApply(state,identity,input);if(await store.save(id,row.revision,state))return networkJSON({...onboardingMine(state,identity),result},201)}
    return networkJSON({error:'Network changed. Please retry.'},409);
  }
  if(!operation&&method==='GET'){const row=await memberView(id);const scope=url.searchParams.get('scope'),role=liveWorkspaceSummary(row.state,identity)?.role;if((scope==='admin'&&role!=='admin')||(scope==='participant'&&role==='admin'))throw new NetworkError(403,'This account does not have access to this portal.');return networkJSON({revision:row.revision,workspace:workspaceView(row)});}
  if(operation==='report'&&method==='GET'){const row=await memberView(id);const role=liveWorkspaceSummary(row.state,identity).role;if(!['admin','observer','sponsor'].includes(role))return networkJSON({error:'This role cannot download aggregate reports.'},403);return new Response(liveImpactCSV(row.state),{status:200,headers:{...networkHeaders,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="madadmesh-live-impact.csv"'}});}
  if(operation==='join'&&method==='POST'){const {inviteCode}=await networkBody(request);for(let i=0;i<3;i++){const row=await store.get(id);if(!row)return networkJSON({error:'Invalid or expired invitation.'},403);if(liveWorkspaceSummary(row.state,identity)?.role==='admin')assertMfa();const state=structuredClone(row.state);trackPrune(state);const joined=await joinLiveWorkspace(state,identity,inviteCode);if(joined.alreadyMember)return networkJSON({revision:row.revision,workspace:workspaceView(row)});if(await store.save(id,row.revision,state)){const saved=await store.get(id);return networkJSON({revision:saved.revision,workspace:workspaceView(saved)});}}return networkJSON({error:'Workspace changed. Retry invitation.'},409);}
  if(operation==='actions'&&method==='POST'){
    if(store.normalized){
     const initial=await memberView(id);
     if(initial.mode==='frozen'||initial.mode==='rollback-frozen')throw new NetworkError(503,'Workspace writes are paused for maintenance.');
     if(initial.mode==='normalized'){
      if(!v2)return networkJSON({error:'Reload the updated workspace before submitting changes.',code:'workspace-upgrade-required'},426);
      const input=await networkBody(request);
      const applied=await n2ExecuteCommand(store.normalized,id,identity,input,{pepper,commandPepper,assertMfa});
      let latest=applied.row,result=applied.result;
      if(result.error)return networkJSON({error:result.error.message,attemptsRemaining:result.error.attemptsRemaining,revision:latest.revision},result.error.status);
      if(!applied.replayed&&['onboarding.review','onboarding.notification.retry'].includes(input.action)&&notificationOptions&&result.notificationId){
       let notice={status:'uncertain'};try{notice=await flushApprovalNotification(store,id,{...notificationOptions,notificationId:result.notificationId,allowUncertain:result.allowUncertain===true});latest=await store.get(id)}catch{}
       const {allowUncertain,...safeResult}=result;result={...safeResult,notificationStatus:notice.status};
      }
      return networkJSON({revision:latest.revision,result,workspace:workspaceView(latest),...(applied.replayed?{replayed:true}:{})});
     }
     if(v2)return networkJSON({error:'Workspace has not migrated; use the legacy workspace API.'},409);
    }
    const {revision,commandId,action,payload}=await networkBody(request);if(!Number.isInteger(revision)||revision<0||typeof commandId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(commandId)||typeof action!=='string')throw new NetworkError(400,'Provide revision, unique commandId, action and payload.');const row=await memberView(id);if(row.state.commands.some(c=>c.id===commandId&&c.userId===identity))return networkJSON({error:'Action already applied. Refresh workspace.',revision:row.revision},409);if(row.revision!==revision)return networkJSON({error:'Workspace changed. Refresh and retry.',revision:row.revision},409);const state=structuredClone(row.state);const result=await applyLiveAction(state,identity,action,payload,{pepper});state.commands.push({id:commandId,userId:identity,outcome:result.error?'rejected':'committed',secretNotReplayable:!!(result.inviteCode||result.claimReference||result.deliveryCode)});if(state.commands.length>500)state.commands.splice(0,state.commands.length-500);if(!await store.save(id,row.revision,state))return networkJSON({error:'Workspace changed. Refresh and retry.'},409);if(result.error)return networkJSON({error:result.error.message,attemptsRemaining:result.error.attemptsRemaining,revision:revision+1},result.error.status);if(['onboarding.review','onboarding.notification.retry'].includes(action)&&notificationOptions){const notificationId=result.notificationId;if(notificationId){let notice={status:'uncertain'},latest=null;try{notice=await flushApprovalNotification(store,id,{...notificationOptions,notificationId,allowUncertain:result.allowUncertain===true});latest=await store.get(id)}catch{}const {allowUncertain,...safeResult}=result;return networkJSON({revision:latest?.revision??revision+1,result:{...safeResult,notificationStatus:notice.status},workspace:liveView(latest?.state??state,identity)})}}return networkJSON({revision:revision+1,result,workspace:liveView(state,identity)});}
  return networkJSON({error:'Method not allowed.'},405);
 }catch(error){return error instanceof NetworkError?networkJSON({error:error.message},error.status):networkJSON({error:'Live network temporarily unavailable.'},503)}
}
