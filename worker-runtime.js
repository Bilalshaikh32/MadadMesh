import {D1ModeAwareStore} from './storage/mode-aware-store.js';
// Worker runtime source. Built into a single module by build-worker.mjs.
// Platform identity and site audience remain separate. The hosted release never serves simulated records.
import {MAX_INTAKE_BYTES,MAX_RESTRICTED_INTAKE_BYTES,intakeStatus,validateIntakeRequest,resolveIntake} from './intake-service.js';
import {parseGeminiIntake,DEFAULT_GEMINI_MODEL} from './gemini-handler.js';
import {prepareGeminiPreview,restrictedGeminiConfigured} from './intake-privacy.js';
import {handleNetwork} from './network-api.js';
import {D1AppAuthStore,appAuthIdentity,handleAppAuth} from './app-auth.js';
import {createTransactionalMailer,mailPublicOrigin} from './mail-service.js';
import {D1LiveStore} from './network-store-d1.js';
const responseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'geolocation=(self)'};
const pageSecurityHeaders={'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src https://www.openstreetmap.org; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com; object-src 'none'; base-uri 'none'; form-action 'self'"};
const sendJSON=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{...responseHeaders,'Content-Type':'application/json; charset=utf-8'}});
const methodNotAllowed=(allowed)=>new Response(JSON.stringify({error:'Method not allowed.'}),{status:405,headers:{...responseHeaders,Allow:allowed,'Content-Type':'application/json; charset=utf-8'}});
const notFound=()=>new Response('Not found',{status:404,headers:responseHeaders});
async function boundedBody(request,max=MAX_INTAKE_BYTES){if(!request.body)return '';const reader=request.body.getReader();const chunks=[];let length=0;try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){await reader.cancel();throw new RangeError('Input too long.')}chunks.push(value)}}finally{reader.releaseLock()}const data=new Uint8Array(length);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength}return new TextDecoder().decode(data);}
function tokenMatches(expected,given){if(!expected)return false;let mismatch=expected.length^given.length;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^(given.charCodeAt(i)||0);return mismatch===0;}
export function createWorker(assets,{fetcher=globalThis.fetch,releaseInfo=null}={}){return {
 async scheduled(_event,env={}){
  if(!env.DB)throw new Error('Maintenance database unavailable');
  const result=await (env.NETWORK_V2_ENABLED==='1'?new D1ModeAwareStore(env.DB):new D1LiveStore(env.DB)).runMaintenance();
  // Counts only. Never log workspace records, donor contacts or GPS.
  console.info('madadmesh_maintenance',JSON.stringify(result));
  if(result.conflicts)console.warn('madadmesh_maintenance_conflicts',result.conflicts);
 },
 async fetch(request,env={},ctx){
 const url=new URL(request.url);const path=url.pathname;
 if(path==='/api/release')return request.method==='GET'?sendJSON(releaseInfo||{version:null,buildId:null}):methodNotAllowed('GET');
 const authStore=env.DB?new D1AppAuthStore(env.DB):null;
 const requireVerified=env.APP_AUTH_REQUIRE_VERIFIED==='1',mfaEnabled=requireVerified,mailer=createTransactionalMailer(env,fetcher),publicOrigin=mailPublicOrigin(env);
 if(path.startsWith('/api/auth/'))return handleAppAuth(request,{store:authStore,pepper:env.APP_AUTH_PEPPER,requireVerified,mailer,publicOrigin,waitUntil:ctx?.waitUntil?.bind(ctx),mfaEnabled});
 const appIdentity=path.startsWith('/api/')?await appAuthIdentity(request,authStore,{mfaEnabled}):null;
 const rateLimitPublic=authStore&&typeof env.APP_AUTH_PEPPER==='string'&&env.APP_AUTH_PEPPER.length>=32?async(kind,id)=>{const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.APP_AUTH_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);const ip=request.headers.get('CF-Connecting-IP')||'unknown';const digest=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(kind+'|'+id+'|'+ip))),b=>b.toString(16).padStart(2,'0')).join('');const bucket=Math.floor(Date.now()/900000);return await authStore.hit('public:'+digest,bucket)<=(kind==='donation'?10:30);}:null;
 const rateLimitAdmin=authStore&&typeof env.APP_AUTH_PEPPER==='string'&&env.APP_AUTH_PEPPER.length>=32?async uid=>{
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.APP_AUTH_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const opaque=async value=>Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
  const bucket=Math.floor(Date.now()/900000),ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const userKey=await opaque('coordinator-account|'+uid),ipKey=await opaque('coordinator-ip|'+ip);
  return (await authStore.hit('coordinator:'+userKey,bucket))<=10&&(await authStore.hit('coordinator:'+ipKey,bucket))<=30;
 }:null;
 const identity=requireVerified?(appIdentity?.emailVerified&&(!appIdentity.mfa?.enrolled||appIdentity.mfa.verified)?appIdentity.id:null):(appIdentity?.id||null);const authenticated=!!identity;
 // Explicit configuration and exact allowlisted verified coordinator ID.
 // The operator must confirm project eligibility/paid status and terms outside
 // the app. Flags are a fail-closed attestation, not a claim of verification.
 const intakeMember=async(workspaceId)=>{
  if(!restrictedGeminiConfigured(env)||!requireVerified||!identity||!appIdentity?.emailVerified||appIdentity?.mfa?.enrolled!==true||appIdentity?.mfa?.verified!==true||!env.DB||!authStore||typeof env.APP_AUTH_PEPPER!=='string'||env.APP_AUTH_PEPPER.length<32)return false;
  if(typeof workspaceId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(workspaceId))return false;
  const allowlisted=typeof env.GEMINI_ALLOWED_COORDINATORS==='string'?env.GEMINI_ALLOWED_COORDINATORS.split(',').map(x=>x.trim()).filter(x=>/^email:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x)):[];
  if(!allowlisted.includes(identity))return false;
  try{
   const store=env.NETWORK_V2_ENABLED==='1'?new D1ModeAwareStore(env.DB):new D1LiveStore(env.DB),row=await store.get(workspaceId);
   if(!row||['frozen','rollback-frozen'].includes(row.mode))return false;
   return row.state?.members?.some(member=>member.userId===identity&&member.role==='admin')===true;
  }catch{return false}
 };
 const intakePreviewProof=async(workspaceId,preview,expires)=>{
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.APP_AUTH_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify(['intake-preview-v1',identity,workspaceId,preview,expires])))),b=>b.toString(16).padStart(2,'0')).join('');
 };
 const intakePreviewToken=async(workspaceId,preview)=>{const expires=Date.now()+5*60000;return expires+'.'+await intakePreviewProof(workspaceId,preview,expires);};
 const intakeTokenValid=async(token,workspaceId,preview)=>{
  if(typeof token!=='string'||!/^\d{13}\.[a-f0-9]{64}$/.test(token))return false;
  const [stamp,proof]=token.split('.'),expires=Number(stamp),now=Date.now();
  if(!Number.isSafeInteger(expires)||expires<=now||expires>now+5*60000)return false;
  try{return tokenMatches(await intakePreviewProof(workspaceId,preview,expires),proof);}catch{return false;}
 };
 const intakeBudget=async()=>{
  try{
   const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.APP_AUTH_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);
   const digest=async(kind,value)=>Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('intake|'+kind+'|'+value))),b=>b.toString(16).padStart(2,'0')).join('');
   const bucket=Math.floor(Date.now()/900000);
   // Account and ingress IP budgets are independent so changing one does not
   // reset the other. Missing trusted IP shares a conservative unknown bucket.
   const ip=request.headers.get('CF-Connecting-IP')||'unknown';
   const accountCount=await authStore.hit('intake:'+await digest('account',identity),bucket);
   if(accountCount>12)return false;
   const ipCount=await authStore.hit('intake:'+await digest('ip',ip),bucket);
   if(ipCount>30)return false;
   return await authStore.hit('intake:'+await digest('global','budget'),bucket)<=120;
  }catch{return false}
 };
 if(path==='/api/network'||path.startsWith('/api/network/'))return handleNetwork(request,{store:env.DB?(env.NETWORK_V2_ENABLED==='1'?new D1ModeAwareStore(env.DB):new D1LiveStore(env.DB)):null,identity,commandPepper:env.APP_AUTH_PEPPER,pepper:env.NETWORK_CODE_PEPPER,smokeToken:env.GEMINI_SMOKE_TOKEN,adminSetupToken:env.NETWORK_ADMIN_SETUP,requireAdminSetup:true,requireAdminClaim:requireVerified,requireCoordinatorMfa:mfaEnabled,coordinatorMfa:appIdentity?.mfa?.verified===true,maintenanceToken:env.NETWORK_MAINTENANCE_TOKEN,rateLimitPublic,rateLimitAdmin,requireDurableLimits:true,notificationOptions:mailer&&publicOrigin&&env.DB?{mailer,publicOrigin,lookup:async uid=>{if(!uid.startsWith('email:'))return null;const account=await env.DB.prepare('SELECT email,verified_at FROM app_accounts WHERE id=?').bind(uid.slice(6)).first();return account?{email:account.email,emailVerified:!!account.verified_at}:null}}:null});
 if(path==='/api/intake/status')return request.method==='GET'?sendJSON(intakeStatus(env,await intakeMember(url.searchParams.get('workspaceId')||undefined))):methodNotAllowed('GET');
 if(path==='/api/intake/smoke'){
  if(request.method!=='POST')return methodNotAllowed('POST');
  if(!tokenMatches(env.GEMINI_SMOKE_TOKEN||'',request.headers.get('X-MadadMesh-Smoke-Token')||''))return notFound();
  if(!restrictedGeminiConfigured(env)||env.GEMINI_SMOKE_ENABLED!=='1'||!authStore||typeof env.APP_AUTH_PEPPER!=='string'||env.APP_AUTH_PEPPER.length<32)return sendJSON({pass:false,configured:false},503);
  try{if(await authStore.hit('intake-smoke:global',Math.floor(Date.now()/900000))>3)return sendJSON({pass:false,configured:true,error:'Synthetic smoke budget reached.'},429);}catch{return sendJSON({pass:false,configured:true,error:'Synthetic smoke budget unavailable.'},503);}
  let upstreamStatus=null,upstreamCode=null;
  try{const synthetic='Lyari ration packs quantity 30 at 04:30';const answer=await parseGeminiIntake(synthetic,env,async(...args)=>{const response=await fetcher(...args);upstreamStatus=response.status;if(!response.ok){const parsed=await response.clone().json().catch(()=>({}));let code=parsed?.error?.status;upstreamCode=typeof code==='string'&&/^[A-Z_]+$/.test(code)?code:'UNKNOWN';}return response},{approvedPreview:prepareGeminiPreview(synthetic)?.preview});const pass=answer.source==='gemini'&&answer.category==='Ration packs'&&answer.quantity===30&&answer.zone==='Lyari'&&answer.deadline==='04:30';return sendJSON({pass,source:answer.source,model:env.GEMINI_MODEL||DEFAULT_GEMINI_MODEL,quantity:answer.quantity,zone:answer.zone,deadline:answer.deadline,upstreamStatus},pass?200:502)}catch(e){return sendJSON({pass:false,configured:true,upstreamStatus,upstreamCode,transportError:upstreamStatus===null?String(e?.name||'Error'):null},502)}
 }
 if(path==='/api/intake'){
  if(request.method!=='POST')return methodNotAllowed('POST');
  const origin=request.headers.get('Origin');if(origin&&origin!==url.origin)return sendJSON({error:'Cross-origin requests are not accepted.'},403);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return sendJSON({error:'Expected application/json.'},415);
  if(Number(request.headers.get('Content-Length'))>MAX_RESTRICTED_INTAKE_BYTES)return sendJSON({error:'Input too long.'},413);
  let obj,raw;try{raw=await boundedBody(request,MAX_RESTRICTED_INTAKE_BYTES);obj=JSON.parse(raw)}catch(e){return e instanceof RangeError?sendJSON({error:'Input too long.'},413):sendJSON({error:'Invalid JSON request.'},400)}
  if(obj?.mode!=='gemini'&&new TextEncoder().encode(raw).length>MAX_INTAKE_BYTES)return sendJSON({error:'Input too long.'},413);
  if(!validateIntakeRequest(obj))return sendJSON({error:'Enter 1–400 characters.'},400);
  if(obj.mode!==undefined&&!['local','gemini'].includes(obj.mode))return sendJSON({error:'Invalid intake mode.'},400);
  const approved=await intakeMember(obj.workspaceId),safe=prepareGeminiPreview(obj.text);
  // The default extraction is always local, even on an approved account.
  if(obj.mode!=='gemini'){
   const result=await resolveIntake(obj.text,{env,offerPreview:approved,localNotice:'Used local rules. Review your request before submitting.'});
   if(approved&&safe?.canImprove&&result.geminiPreview){try{result.previewToken=await intakePreviewToken(obj.workspaceId,safe.preview);}catch{delete result.geminiPreview;}}
   return sendJSON(result);
  }
  // No external call without explicit same-origin request, exact reviewed
  // preview token, professional adult attestation and separate quotas.
  if(origin!==url.origin)return sendJSON({error:'Same-origin confirmation is required.'},403);
  const consent=approved&&safe?.canImprove&&obj.externalConfirmed===true&&obj.adultProfessionalConfirmed===true&&obj.approvedPreview===safe.preview&&await intakeTokenValid(obj.previewToken,obj.workspaceId,safe.preview);
  if(!consent)return sendJSON(await resolveIntake(obj.text,{localNotice:'Restricted AI consent, eligibility or privacy check unavailable. Used local rules.'}));
  if(!await intakeBudget())return sendJSON(await resolveIntake(obj.text,{localNotice:'AI usage limit reached or unavailable. Used local rules.'}));
  // Recheck authorization after asynchronous token/budget operations before egress.
  if(!await intakeMember(obj.workspaceId))return sendJSON(await resolveIntake(obj.text,{localNotice:'Coordinator authorization changed. Used local rules.'}));
  return sendJSON(await resolveIntake(obj.text,{env,fetcher,allowGemini:true,approvedPreview:safe.preview}));
 }
 if(path.startsWith('/api/'))return notFound();
 if(path==='/live'||path==='/live/'||path==='/live.html')return new Response(null,{status:302,headers:{...responseHeaders,Location:'/login'}});
 if(path==='/sandbox'||path==='/sandbox/')return new Response(null,{status:302,headers:{...responseHeaders,Location:'/'}});
 if(path.startsWith('/__demo')||['/app.js','/engine.js','/intake.js','/intake-number-words.js','/intake-privacy.js','/gemini-handler.js','/styles.css','/live-app.js','/live.css'].includes(path))return notFound();
 if(request.method!=='GET'&&request.method!=='HEAD')return methodNotAllowed('GET, HEAD');
 const route=['/','/index.html','/login','/login/','/portal','/portal/','/admin','/admin/','/verify','/verify/','/reset','/reset/','/assisted','/assisted/'].includes(path)?'/':path;const asset=assets[route]||(!path.includes('.')&&request.headers.get('Accept')?.includes('text/html')?assets['/']:null);if(!asset)return notFound();
 const body=request.method==='HEAD'?null:Uint8Array.from(atob(asset.base64),ch=>ch.charCodeAt(0));
 return new Response(body,{headers:{...responseHeaders,...(asset.type?.startsWith('text/html')?pageSecurityHeaders:{}),'Content-Type':asset.type}});
}};}
