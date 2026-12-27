import {MailTransportError,mailOutcomeOf} from './mail-service.js';
import {D1MfaStore,mfaStart,mfaConfirm,mfaVerify} from './app-mfa.js';
// Site-native email/password accounts. Only authenticated sessions establish identity.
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
 async account(email){return await this.db.prepare('SELECT id,email,password_hash,salt,verified_at FROM app_accounts WHERE email=?').bind(email).first()}
 async createAccount(a){const r=await this.db.prepare('INSERT OR IGNORE INTO app_accounts(id,email,password_hash,salt,created_at) VALUES (?,?,?,?,?)').bind(a.id,a.email,a.password_hash,a.salt,a.created_at).run();return r.meta?.changes===1}
 async session(hash,now){return await this.db.prepare('SELECT a.id,a.email,a.verified_at FROM app_sessions s JOIN app_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>?').bind(hash,now).first()}
 async addSession(hash,id,expires,expectedPasswordHash){const r=await this.db.prepare('INSERT INTO app_sessions(token_hash,account_id,expires_at) SELECT ?,id,? FROM app_accounts WHERE id=? AND password_hash=?').bind(hash,expires,id,expectedPasswordHash).run();return r.meta?.changes===1}
 async endSession(hash){await this.db.prepare('DELETE FROM app_sessions WHERE token_hash=?').bind(hash).run()}
 async cleanup(now){await this.db.prepare('DELETE FROM app_sessions WHERE expires_at<=?').bind(now).run();await this.db.prepare('DELETE FROM app_auth_limits WHERE bucket<?').bind(Math.floor(now/900)-2).run();await this.db.prepare('DELETE FROM app_auth_tokens WHERE expires_at<=?').bind(now).run()}
 async hit(key,bucket){const r=await this.db.prepare('INSERT INTO app_auth_limits(key,bucket,count) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN bucket=excluded.bucket THEN count+1 ELSE 1 END,bucket=excluded.bucket RETURNING count').bind(key,bucket).first();if(!Number.isSafeInteger(r?.count)||r.count<1)throw new Error('Rate limit unavailable');return r.count}
 async refundHit(key,bucket){await this.db.prepare('UPDATE app_auth_limits SET count=MAX(0,count-1) WHERE key=? AND bucket=?').bind(key,bucket).run()}
 async addToken(hash,id,purpose,now,expires){await this.db.prepare('DELETE FROM app_auth_tokens WHERE account_id=? AND expires_at<=?').bind(id,now).run();await this.db.prepare('INSERT INTO app_auth_tokens(token_hash,account_id,purpose,created_at,expires_at) VALUES(?,?,?,?,?)').bind(hash,id,purpose,now,expires).run()}
 async removeToken(hash){await this.db.prepare('DELETE FROM app_auth_tokens WHERE token_hash=?').bind(hash).run()}
 async consumeVerification(hash,accountId,now){
  // Conditional update, session invalidation, token deletion in one D1 transaction.
  const select="SELECT account_id FROM app_auth_tokens WHERE token_hash=? AND purpose='verify' AND expires_at>? AND account_id=?";
  const args=[hash,now,accountId];
  const results=await this.db.batch([
   this.db.prepare("UPDATE app_accounts SET verified_at=COALESCE(verified_at,?) WHERE id=("+select+")").bind(now,...args),
   this.db.prepare("DELETE FROM app_sessions WHERE account_id=("+select+")").bind(...args),
   this.db.prepare("DELETE FROM app_auth_tokens WHERE account_id=("+select+") AND purpose='verify'").bind(...args)
  ]);
  return results[0].meta?.changes===1;
 }
 async consumeReset(hash,now,salt,passwordHash){
  // The matching token is consumed atomically with the password update and
  // invalidating all existing sessions and all outstanding reset/verify links.
  const select="SELECT account_id FROM app_auth_tokens WHERE token_hash=? AND purpose='reset' AND expires_at>?";
  const args=[hash,now];
  const r=await this.db.batch([
   this.db.prepare("UPDATE app_accounts SET salt=?,password_hash=?,verified_at=COALESCE(verified_at,?) WHERE id=("+select+")").bind(salt,passwordHash,now,...args),
   this.db.prepare("DELETE FROM app_sessions WHERE account_id=("+select+")").bind(...args),
   this.db.prepare("DELETE FROM app_auth_tokens WHERE account_id=("+select+")").bind(...args)
  ]);
  return r[0].meta?.changes===1;
 }
}
const authPublicAccount=a=>a?{id:'email:'+a.id,email:a.email,emailVerified:a.verified_at!=null}:null;
export async function appAuthIdentity(request,store,{mfaEnabled=false}={}){
 const token=authCookieToken(request);if(!token||!store)return null;
 try{
  const hash=await authHash(token),now=authNow(),account=authPublicAccount(await store.session(hash,now));
  if(account&&mfaEnabled)account.mfa=await new D1MfaStore(store.db).status(account.id.slice(6),hash,now);
  return account;
 }catch{return null}
}
function authOrigin(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?u.origin:null}catch{return null}
}
const authTokenValid=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const authGenericMail={ok:true,message:'If the account is eligible, an email will be sent. Check your inbox.'};
async function authLink(store,account,purpose,now,mailer,origin){
 const token=authRandom(32),hash=await authHash(token),ttl=purpose==='verify'?86400:1800;
 await store.addToken(hash,account.id,purpose,now,now+ttl);
 const url=origin+(purpose==='verify'?'/verify':'/reset')+'#token='+token;
 try{
  const accepted=await mailer({to:account.email,subject:purpose==='verify'?'Verify your MadadMesh email':'Reset your MadadMesh password',text:purpose==='verify'?('Verify your email using '+url+'. Sign in to the account you registered with before opening the verification link. Link expires in 24 hours. If you did not register, ignore this message.'):('Reset your password using '+url+'. Link expires in 30 minutes. If you did not request this, ignore this message.'),idempotencyKey:purpose+'-'+hash});
  if(accepted===false||accepted?.accepted===false)throw new MailTransportError('definitive');
  if(!accepted?.accepted)throw new MailTransportError('uncertain');
  return 'accepted';
 }catch(e){if(mailOutcomeOf(e)==='definitive'){await store.removeToken(hash).catch(()=>{});throw e}return 'uncertain'}
}
export async function handleAppAuth(request,{store,pepper,requireVerified=false,mailer,publicOrigin,waitUntil,mfaEnabled=false}={}){
 const url=new URL(request.url),path=url.pathname,method=request.method,ready=!!store&&typeof pepper==='string'&&pepper.length>=32;
 const origin=authOrigin(publicOrigin),mailConfigured=typeof mailer==='function'&&!!origin;
 const sessionResult=a=>({authenticated:!!a,account:a,mfaEnabled,verificationRequired:!!(requireVerified&&a&&!a.emailVerified),verificationEnforced:!!requireVerified,mailConfigured});
 if(path==='/api/auth/session'&&method==='GET'){const a=ready?await appAuthIdentity(request,store,{mfaEnabled}):null;return authJSON({ready,...sessionResult(a)})}
 if(!ready)return authJSON({error:'Account service is temporarily unavailable.'},503);
 if(method!=='POST')return authJSON({error:'Method not allowed.'},405);
 if(request.headers.get('Origin')!==url.origin)return authJSON({error:'Cross-origin request rejected.'},403);
 try{
  if(path==='/api/auth/logout'){const token=authCookieToken(request);if(token)await store.endSession(await authHash(token));return authJSON({ok:true},200,authCookie('',0))}
  if(!['/api/auth/register','/api/auth/login','/api/auth/verify','/api/auth/resend','/api/auth/forgot','/api/auth/reset','/api/auth/mfa/start','/api/auth/mfa/confirm','/api/auth/mfa/verify'].includes(path))return authJSON({error:'Not found.'},404);
  let input;try{input=await authInput(request)}catch{return authJSON({error:'Invalid request.'},400)}
  const now=authNow(),bucket=Math.floor(now/900),ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const ipKey=await authHmac('ip|'+ip,pepper);
  if(await store.hit('global',bucket)>1500||await store.hit('ip:'+ipKey,bucket)>120)return authJSON({error:'Too many attempts. Wait 15 minutes.'},429);
  if(path.startsWith('/api/auth/mfa/')){
   if(!mfaEnabled)return authJSON({error:'Not found.'},404);
   const token=authCookieToken(request),a=await appAuthIdentity(request,store,{mfaEnabled:true});
   if(!a?.emailVerified||!token)return authJSON({error:'Sign in with a verified email first.'},401);
   const id=a.id.slice(6),session=await authHash(token),mfa=new D1MfaStore(store.db);
   if(await store.hit('mfa:'+await authHmac('mfa-account|'+id,pepper),bucket)>10)return authJSON({error:'Too many security attempts. Wait 15 minutes.'},429);
   if(path.endsWith('/start')){
    const current=await store.account(a.email);
    if(!current||!authPasswordValid(input.password)||!authEqual(current.password_hash,await authPasswordHash(input.password,current.salt,pepper)))return authJSON({error:'Incorrect password.'},403);
    const data=await mfaStart(mfa,id,session,pepper,now);
    return data?authJSON(data):authJSON({error:'Verify your existing authenticator or recovery code before replacing it.'},403);
   }
   if(path.endsWith('/confirm')){
    const data=await mfaConfirm(mfa,id,session,pepper,input.code,now);
    return data?authJSON(data):authJSON({error:'Invalid or expired authenticator enrollment. Try again.'},400);
   }
   const ok=await mfaVerify(mfa,id,session,pepper,input.code,now);
   return ok?authJSON({ok:true,expiresAt:(await mfa.status(id,session,now)).expiresAt}):authJSON({error:'Invalid, expired or already used security code.'},400);
  }
  if(path==='/api/auth/verify'||path==='/api/auth/reset'){
   if(!authTokenValid(input.token))return authJSON({error:'Invalid or expired link.'},400);
   const hash=await authHash(input.token);
   if(path==='/api/auth/verify'){
    const a=await appAuthIdentity(request,store);
    if(!a)return authJSON({error:'Sign in to the account you wish to verify first.'},401);
    const ok=await store.consumeVerification(hash,a.id.slice(6),now);
    if(!ok)return authJSON({error:'Invalid or expired link for this account.'},400);
    // Verification invalidated old sessions. Require fresh sign-in rather than
    // issuing a session based on a stale credential or allowing session fixation.
    return authJSON({ok:true,emailVerified:true,signInRequired:true},200,authCookie('',0));
   }
   if(!authPasswordValid(input.password))return authJSON({error:'Enter a password of 12–128 characters.'},400);
   const salt=authRandom(24),passwordHash=await authPasswordHash(input.password,salt,pepper);
   if(!await store.consumeReset(hash,now,salt,passwordHash))return authJSON({error:'Invalid or expired link.'},400);
   return authJSON({ok:true,emailVerified:true,signInRequired:true},200,authCookie('',0));
  }
  const email=authEmail(input.email),password=input.password,registration=path.endsWith('/register');
  if(!authEmailValid(email))return authJSON({error:'Enter a valid email address.'},400);
  const emailKey=await authHmac('email|'+email,pepper);
  if(path==='/api/auth/resend'||path==='/api/auth/forgot'){
   if(!mailConfigured)return authJSON({error:'Email delivery is temporarily unavailable.'},503);
   if(await store.hit('mail:'+emailKey,bucket)>3)return authJSON(authGenericMail);
   const account=await store.account(email);
   if(account&&(path.endsWith('/forgot')||account.verified_at==null)){
    // Generic response never exposes registration state or mail delivery errors.
    const delivery=authLink(store,account,path.endsWith('/forgot')?'reset':'verify',now,mailer,origin).catch(()=>{});if(typeof waitUntil==='function')waitUntil(delivery);else await delivery;
   }
   return authJSON(authGenericMail);
  }
  if(!authPasswordValid(password))return authJSON({error:'Enter a valid email and a password of 12–128 characters.'},400);
  if(registration&&input.consent!==true)return authJSON({error:'Confirm the account and privacy notice.'},400);
  if(registration&&requireVerified&&!mailConfigured)return authJSON({error:'Email delivery is not configured. Registration is temporarily unavailable.'},503);
  if(registration&&await store.hit('registration:'+emailKey,bucket)>8)return authJSON({error:'Too many attempts. Wait 15 minutes.'},429);
  let account=await store.account(email),verificationDelivery;
  if(registration){
   const salt=authRandom(24),password_hash=await authPasswordHash(password,salt,pepper);
   if(requireVerified){
    // Verified production registration never reveals account existence, creates
    // a session, or reports transport outcomes to an unauthenticated caller.
    const candidate={id:crypto.randomUUID(),email,salt,password_hash,created_at:now,verified_at:null};
    const created=await store.createAccount(candidate);
    if(created){
     const delivery=authLink(store,candidate,'verify',now,mailer,origin).catch(()=>{});
     if(typeof waitUntil==='function')waitUntil(delivery);else await delivery;
    }
    return authJSON({ok:true,registrationPending:true,message:'If registration is available for this address, check your email. Sign in before opening the verification link, or request account recovery.'},202);
   }
   if(account)return authJSON({error:'Unable to create this account. Sign in or recover access.'},409);
   account={id:crypto.randomUUID(),email,salt,password_hash,created_at:now,verified_at:null};
   if(!await store.createAccount(account))return authJSON({error:'Unable to create this account. Sign in or recover access.'},409);
   if(mailConfigured){
    try{verificationDelivery=await authLink(store,account,'verify',now,mailer,origin)}
    catch{if(requireVerified)return authJSON({error:'Account created, but verification email could not be sent. Sign in and request another email.'},503)}
   }
  }else{
   // Reserve a slot atomically before hashing to bound concurrent guesses.
   // Successful sign-ins refund their own slot; only failed/in-flight attempts
   // consume this email+ingress-IP budget. No victim-wide email-only lockout.
   // Separate IP and service-wide budgets bound distributed attempts without
   // targeting a particular victim, including unknown accounts.
   const pairKey='login-pair:'+await authHmac('login-pair|'+JSON.stringify([email,ip]),pepper);
   if(await store.hit('login-ip:'+ipKey,bucket)>40||await store.hit(pairKey,bucket)>8||await store.hit('login-global',bucket)>300)return authJSON({error:'Too many attempts. Wait 15 minutes.'},429);
   const candidate=await authPasswordHash(password,account?.salt||'000000000000000000000000000000000000000000000000',pepper);
   if(!account||!authEqual(account.password_hash,candidate))return authJSON({error:'Email or password is incorrect.'},401);
   await store.refundHit(pairKey,bucket);
  }
  const old=authCookieToken(request);if(old)await store.endSession(await authHash(old));
  const token=authRandom(32);
  if(!await store.addSession(await authHash(token),account.id,now+AUTH_TTL,account.password_hash))return authJSON({error:'Credentials changed. Sign in again.'},409);
  if(Math.random()<0.02){await store.cleanup(now).catch(()=>{});if(mfaEnabled)await new D1MfaStore(store.db).cleanup(now).catch(()=>{});}
  const publicAccount=authPublicAccount(account);
  if(mfaEnabled)publicAccount.mfa=await new D1MfaStore(store.db).status(account.id,await authHash(token),now);
  return authJSON({...sessionResult(publicAccount),...(verificationDelivery?{verificationDelivery}:{})},registration?201:200,authCookie(token,AUTH_TTL));
 }catch{return authJSON({error:'Account service is temporarily unavailable.'},503)}
}
