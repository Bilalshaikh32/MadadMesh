// Site-native email/password accounts. The hosting platform's trusted identity
// remains separate for existing coordinator accounts. Never infer a role here.
const AUTH_COOKIE='__Host-mm_session';
const AUTH_TTL=7*86400;
const AUTH_ROUNDS=100000; // Worker WebCrypto PBKDF2 limit; server-side pepper adds protection.
const authBytes=s=>new TextEncoder().encode(s);
const authHex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
const authRandom=n=>authHex(crypto.getRandomValues(new Uint8Array(n)));
const authNow=()=>Math.floor(Date.now()/1000);
const authEmail=v=>typeof v==='string'?v.trim().toLowerCase():'';
const authEmailValid=e=>e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const authPasswordValid=v=>typeof v==='string'&&v.length>=12&&v.length<=128;
const authJSON=(data,status=200,cookie)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(cookie?{'Set-Cookie':cookie}:{})}});
const authCookie=(token,maxAge)=>AUTH_COOKIE+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+maxAge;
const authCookieToken=request=>{const m=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)__Host-mm_session=([a-f0-9]{64})(?:;|$)/);return m?.[1]||null};
async function authHash(value){return authHex(await crypto.subtle.digest('SHA-256',authBytes(value)))}
async function authHmac(value,pepper){const key=await crypto.subtle.importKey('raw',authBytes(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);return authHex(await crypto.subtle.sign('HMAC',key,authBytes(value)))}
async function authPasswordHash(password,salt,pepper){
 const secret=await authHmac('password|'+password,pepper);
 const key=await crypto.subtle.importKey('raw',authBytes(secret),'PBKDF2',false,['deriveBits']);
 return authHex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:authBytes(salt),iterations:AUTH_ROUNDS,hash:'SHA-256'},key,256));
}
function authEqual(a,b){if(typeof a!=='string'||typeof b!=='string')return false;let diff=a.length^b.length;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^(b.charCodeAt(i)||0);return diff===0}
async function authInput(request){
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))throw new Error('JSON required');
 if(Number(request.headers.get('Content-Length'))>4096||!request.body)throw new Error('Invalid request');
 const read=request.body.getReader(),chunks=[];let n=0;try{for(;;){const {done,value}=await read.read();if(done)break;n+=value.length;if(n>4096){await read.cancel();throw new Error('Too large')}chunks.push(value)}}finally{read.releaseLock()}
 const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length}const v=JSON.parse(new TextDecoder().decode(bytes));if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Invalid request');return v;
}
export class D1AppAuthStore{
 constructor(db){this.db=db}
 async account(email){return await this.db.prepare('SELECT id,email,password_hash,salt FROM app_accounts WHERE email=?').bind(email).first()}
 async createAccount(a){const r=await this.db.prepare('INSERT OR IGNORE INTO app_accounts(id,email,password_hash,salt,created_at) VALUES (?,?,?,?,?)').bind(a.id,a.email,a.password_hash,a.salt,a.created_at).run();return r.meta?.changes===1}
 async session(hash,now){return await this.db.prepare('SELECT a.id,a.email FROM app_sessions s JOIN app_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>?').bind(hash,now).first()}
 async addSession(hash,id,expires){await this.db.prepare('INSERT INTO app_sessions(token_hash,account_id,expires_at) VALUES (?,?,?)').bind(hash,id,expires).run()}
 async endSession(hash){await this.db.prepare('DELETE FROM app_sessions WHERE token_hash=?').bind(hash).run()}
 async cleanup(now){await this.db.prepare('DELETE FROM app_sessions WHERE expires_at<=?').bind(now).run();await this.db.prepare('DELETE FROM app_auth_limits WHERE bucket<?').bind(Math.floor(now/900)-2).run()}
 async hit(key,bucket){const r=await this.db.prepare('INSERT INTO app_auth_limits(key,bucket,count) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN bucket=excluded.bucket THEN count+1 ELSE 1 END,bucket=excluded.bucket RETURNING count').bind(key,bucket).first();return r?.count??99999}
}
export async function appAuthIdentity(request,store){
 const token=authCookieToken(request);if(!token||!store)return null;
 try{const a=await store.session(await authHash(token),authNow());return a?{id:'email:'+a.id,email:a.email,emailVerified:false}:null}catch{return null}
}
export async function handleAppAuth(request,{store,pepper}={}){
 const path=new URL(request.url).pathname;const method=request.method;const ready=!!store&&typeof pepper==='string'&&pepper.length>=32;
 if(path==='/api/auth/session'&&method==='GET'){const a=ready?await appAuthIdentity(request,store):null;return authJSON({ready,authenticated:!!a,account:a})}
 if(!ready)return authJSON({error:'Account service is temporarily unavailable.'},503);
 if(method!=='POST')return authJSON({error:'Method not allowed.'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return authJSON({error:'Cross-origin request rejected.'},403);
 try{
  if(path==='/api/auth/logout'){const token=authCookieToken(request);if(token)await store.endSession(await authHash(token));return authJSON({ok:true},200,authCookie('',0))}
  if(!['/api/auth/register','/api/auth/login'].includes(path))return authJSON({error:'Not found.'},404);
  let input;try{input=await authInput(request)}catch{return authJSON({error:'Invalid request.'},400)}
  const email=authEmail(input.email),password=input.password,registration=path.endsWith('/register');
  if(!authEmailValid(email)||!authPasswordValid(password))return authJSON({error:'Enter a valid email and a password of 12–128 characters.'},400);
  if(registration&&input.consent!==true)return authJSON({error:'Confirm the account and privacy notice.'},400);
  const now=authNow(),bucket=Math.floor(now/900);
  // Keyed limits avoid storing plaintext email or IP in throttle records.
  const emailKey=await authHmac('email|'+email,pepper);
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const ipKey=await authHmac('ip|'+ip,pepper);
  if(await store.hit('global',bucket)>1500)return authJSON({error:'Account service is busy. Please try later.'},429);
  if(await store.hit('ip:'+ipKey,bucket)>120||await store.hit('email:'+emailKey,bucket)>8)return authJSON({error:'Too many attempts. Wait 15 minutes.'},429);
  let account=await store.account(email);
  if(registration){
   const salt=authRandom(24),password_hash=await authPasswordHash(password,salt,pepper);
   if(account)return authJSON({error:'Unable to create this account. If registered, sign in instead.'},409);
   account={id:crypto.randomUUID(),email,salt,password_hash,created_at:now};
   if(!await store.createAccount(account))return authJSON({error:'Unable to create this account. If registered, sign in instead.'},409);
  }else{
   const candidate=await authPasswordHash(password,account?.salt||'000000000000000000000000000000000000000000000000',pepper);
   if(!account||!authEqual(account.password_hash,candidate))return authJSON({error:'Email or password is incorrect.'},401);
  }
  const old=authCookieToken(request);if(old)await store.endSession(await authHash(old));
  const token=authRandom(32);await store.addSession(await authHash(token),account.id,now+AUTH_TTL);
  if(Math.random()<0.02)await store.cleanup(now).catch(()=>{});
  return authJSON({authenticated:true,account:{id:'email:'+account.id,email:account.email,emailVerified:false}},registration?201:200,authCookie(token,AUTH_TTL));
 }catch{return authJSON({error:'Account service is temporarily unavailable.'},503)}
}
