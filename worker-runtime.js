// Worker runtime source. Built into a single module by build-worker.mjs.
// Platform identity and site audience remain separate. The hosted release never serves simulated records.
import {MAX_INTAKE_BYTES,intakeStatus,validateIntakeRequest,resolveIntake} from './intake-service.js';
import {parseGeminiIntake,DEFAULT_GEMINI_MODEL} from './gemini-handler.js';
import {handleNetwork} from './network-api.js';
import {D1AppAuthStore,appAuthIdentity,handleAppAuth} from './app-auth.js';
import {createTransactionalMailer,mailPublicOrigin} from './mail-service.js';
import {D1LiveStore} from './network-store-d1.js';
const responseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'geolocation=(self)'};
const sendJSON=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{...responseHeaders,'Content-Type':'application/json; charset=utf-8'}});
const methodNotAllowed=(allowed)=>new Response(JSON.stringify({error:'Method not allowed.'}),{status:405,headers:{...responseHeaders,Allow:allowed,'Content-Type':'application/json; charset=utf-8'}});
const notFound=()=>new Response('Not found',{status:404,headers:responseHeaders});
async function boundedBody(request){if(!request.body)return '';const reader=request.body.getReader();const chunks=[];let length=0;try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_INTAKE_BYTES){await reader.cancel();throw new RangeError('Input too long.')}chunks.push(value)}}finally{reader.releaseLock()}const data=new Uint8Array(length);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength}return new TextDecoder().decode(data);}
function tokenMatches(expected,given){if(!expected)return false;let mismatch=expected.length^given.length;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^(given.charCodeAt(i)||0);return mismatch===0;}
export function createWorker(assets,{fetcher=globalThis.fetch}={}){return {async fetch(request,env={}){
 const url=new URL(request.url);const path=url.pathname;const authStore=env.DB?new D1AppAuthStore(env.DB):null;
 const requireVerified=env.APP_AUTH_REQUIRE_VERIFIED==='1',mailer=createTransactionalMailer(env,fetcher),publicOrigin=mailPublicOrigin(env);
 if(path.startsWith('/api/auth/'))return handleAppAuth(request,{store:authStore,pepper:env.APP_AUTH_PEPPER,requireVerified,mailer,publicOrigin});
 const appIdentity=path.startsWith('/api/')?await appAuthIdentity(request,authStore):null;
 const rateLimitPublic=authStore&&typeof env.APP_AUTH_PEPPER==='string'?async(kind,id)=>{const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.APP_AUTH_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);const ip=request.headers.get('CF-Connecting-IP')||'unknown';const digest=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(kind+'|'+id+'|'+ip))),b=>b.toString(16).padStart(2,'0')).join('');const bucket=Math.floor(Date.now()/900000);return await authStore.hit('public:'+digest,bucket)<=(kind==='donation'?10:30);}:null;
 const identity=requireVerified?(appIdentity?.emailVerified?appIdentity.id:null):(appIdentity?.id||request.headers.get('oai-authenticated-user-id'));const authenticated=!!identity;
 if(path==='/api/network'||path.startsWith('/api/network/'))return handleNetwork(request,{store:env.DB?new D1LiveStore(env.DB):null,identity,pepper:env.NETWORK_CODE_PEPPER,smokeToken:env.GEMINI_SMOKE_TOKEN,adminSetupToken:env.NETWORK_ADMIN_SETUP,requireAdminSetup:true,requireAdminClaim:requireVerified,maintenanceToken:env.NETWORK_MAINTENANCE_TOKEN,rateLimitPublic,notificationOptions:mailer&&publicOrigin&&env.DB?{mailer,publicOrigin,lookup:async uid=>{if(!uid.startsWith('email:'))return null;const account=await env.DB.prepare('SELECT email,verified_at FROM app_accounts WHERE id=?').bind(uid.slice(6)).first();return account?{email:account.email,emailVerified:!!account.verified_at}:null}}:null});
 if(path==='/api/intake/status')return request.method==='GET'?sendJSON(intakeStatus(env,authenticated)):methodNotAllowed('GET');
 if(path==='/api/intake/smoke'){
  if(request.method!=='POST')return methodNotAllowed('POST');
  if(!tokenMatches(env.GEMINI_SMOKE_TOKEN||'',request.headers.get('X-MadadMesh-Smoke-Token')||''))return notFound();
  if(!env.GEMINI_API_KEY)return sendJSON({pass:false,configured:false},503);
  let upstreamStatus=null,upstreamCode=null;
  try{const answer=await parseGeminiIntake('Lyari mein 30 ration packs chahiye 04:30 tak',env,async(...args)=>{const response=await fetcher(...args);upstreamStatus=response.status;if(!response.ok){const parsed=await response.clone().json().catch(()=>({}));let code=parsed?.error?.status;upstreamCode=typeof code==='string'&&/^[A-Z_]+$/.test(code)?code:'UNKNOWN';}return response});const pass=answer.source==='gemini'&&answer.category==='Ration packs'&&answer.quantity===30&&answer.zone==='Lyari'&&answer.deadline==='04:30';return sendJSON({pass,source:answer.source,model:env.GEMINI_MODEL||DEFAULT_GEMINI_MODEL,quantity:answer.quantity,zone:answer.zone,deadline:answer.deadline,upstreamStatus},pass?200:502)}catch(e){return sendJSON({pass:false,configured:true,upstreamStatus,upstreamCode,transportError:upstreamStatus===null?String(e?.name||'Error'):null},502)}
 }
 if(path==='/api/intake'){
  if(request.method!=='POST')return methodNotAllowed('POST');
  const origin=request.headers.get('Origin');if(origin&&origin!==url.origin)return sendJSON({error:'Cross-origin requests are not accepted.'},403);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return sendJSON({error:'Expected application/json.'},415);
  if(Number(request.headers.get('Content-Length'))>MAX_INTAKE_BYTES)return sendJSON({error:'Input too long.'},413);
  let obj;try{const raw=await boundedBody(request);obj=JSON.parse(raw)}catch(e){return e instanceof RangeError?sendJSON({error:'Input too long.'},413):sendJSON({error:'Invalid JSON request.'},400)}
  if(!validateIntakeRequest(obj))return sendJSON({error:'Enter 1–400 characters.'},400);
  return sendJSON(await resolveIntake(obj.text,{env,fetcher,allowGemini:authenticated}));
 }
 if(path.startsWith('/api/'))return notFound();
 if(path==='/live'||path==='/live/'||path==='/live.html')return new Response(null,{status:302,headers:{...responseHeaders,Location:'/login'}});
 if(path==='/sandbox'||path==='/sandbox/')return new Response(null,{status:302,headers:{...responseHeaders,Location:'/'}});
 if(path.startsWith('/__demo')||['/app.js','/engine.js','/intake.js','/styles.css'].includes(path))return notFound();
 if(request.method!=='GET'&&request.method!=='HEAD')return methodNotAllowed('GET, HEAD');
 const route=['/','/index.html','/login','/login/','/portal','/portal/','/admin','/admin/','/verify','/verify/','/reset','/reset/','/assisted','/assisted/'].includes(path)?'/':path;const asset=assets[route]||(!path.includes('.')&&request.headers.get('Accept')?.includes('text/html')?assets['/']:null);if(!asset)return notFound();
 const body=request.method==='HEAD'?null:Uint8Array.from(atob(asset.base64),ch=>ch.charCodeAt(0));
 return new Response(body,{headers:{...responseHeaders,'Content-Type':asset.type}});
}};}
