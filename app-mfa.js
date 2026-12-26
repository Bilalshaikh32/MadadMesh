// TOTP (RFC 6238, 30-second HMAC-SHA1) and one-time recovery credentials.
// Only encrypted authenticator secrets and keyed recovery hashes are persisted.
const MFA_PROOF_SECONDS=30*60;
const MFA_PENDING_SECONDS=10*60;
const mfaBytes=s=>new TextEncoder().encode(s);
const mfaHex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const mfaRandom=n=>mfaHex(crypto.getRandomValues(new Uint8Array(n)));
function mfaUnhex(x){
 if(typeof x!=='string'||x.length%2||!/^[0-9a-f]+$/.test(x))throw new Error('Invalid encrypted factor');
 return Uint8Array.from(x.match(/../g),v=>parseInt(v,16));
}
function mfaBase32(bytes){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let value=0,bits=0,out='';
 for(const b of bytes){value=(value<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5}}
 if(bits)out+=alphabet[(value<<(5-bits))&31];return out;
}
async function mfaHmac(pepper,value){
 const key=await crypto.subtle.importKey('raw',mfaBytes(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return new Uint8Array(await crypto.subtle.sign('HMAC',key,mfaBytes(value)));
}
async function mfaCipherKey(pepper){
 return crypto.subtle.importKey('raw',await mfaHmac(pepper,'madadmesh-mfa-encryption-v1'),{name:'AES-GCM'},false,['encrypt','decrypt']);
}
async function mfaEncrypt(secret,pepper,account){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:mfaBytes('mfa-v1|'+account)},await mfaCipherKey(pepper),secret);
 return 'v1.'+mfaHex(iv)+'.'+mfaHex(new Uint8Array(ct));
}
async function mfaDecrypt(value,pepper,account){
 const [version,iv,ct]=String(value).split('.');if(version!=='v1')throw Error('Unsupported factor version');
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:mfaUnhex(iv),additionalData:mfaBytes('mfa-v1|'+account)},await mfaCipherKey(pepper),mfaUnhex(ct)));
}
export async function mfaTotp(secret,step){
 const data=new ArrayBuffer(8);new DataView(data).setBigUint64(0,BigInt(step));
 const key=await crypto.subtle.importKey('raw',secret,{name:'HMAC',hash:'SHA-1'},false,['sign']);
 const h=new Uint8Array(await crypto.subtle.sign('HMAC',key,data)),offset=h[h.length-1]&15;
 const n=((h[offset]&127)<<24)|(h[offset+1]<<16)|(h[offset+2]<<8)|h[offset+3];
 return String(n%1000000).padStart(6,'0');
}
async function mfaMatchingStep(secret,code,now){
 if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
 const current=Math.floor(now/30);let result=null;
 for(const step of [current-1,current,current+1]){
  const expected=await mfaTotp(secret,step);let mismatch=0;
  for(let i=0;i<6;i++)mismatch|=expected.charCodeAt(i)^code.charCodeAt(i);
  if(mismatch===0)result=step;
 }
 return result;
}
export class D1MfaStore{
 constructor(db){this.db=db}
 stmt(sql,...args){return this.db.prepare(sql).bind(...args)}
 async status(account,session,now){
  const f=await this.stmt('SELECT f.factor_version,p.verified_at FROM app_mfa_factors f LEFT JOIN app_mfa_proofs p ON p.account_id=f.account_id AND p.factor_version=f.factor_version AND p.session_hash=? WHERE f.account_id=?',session,account).first();
  const verified=!!f&&Number.isInteger(f.verified_at)&&f.verified_at<=now&&f.verified_at+MFA_PROOF_SECONDS>now;
  return {enrolled:!!f,verified,expiresAt:verified?f.verified_at+MFA_PROOF_SECONDS:null};
 }
 async begin(account,session,encryptedSecret,now){
  const old=await this.stmt('SELECT factor_version FROM app_mfa_factors WHERE account_id=?',account).first();
  if(old&&!(await this.status(account,session,now)).verified)return false;
  const v=old?.factor_version||'';
  const r=await this.stmt("INSERT INTO app_mfa_pending(account_id,session_hash,encrypted_secret,old_version,enrollment_id,expires_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM app_sessions WHERE token_hash=? AND account_id=? AND expires_at>?) AND COALESCE((SELECT factor_version FROM app_mfa_factors WHERE account_id=?),'')=? ON CONFLICT(account_id) DO UPDATE SET session_hash=excluded.session_hash,encrypted_secret=excluded.encrypted_secret,old_version=excluded.old_version,enrollment_id=excluded.enrollment_id,expires_at=excluded.expires_at",account,session,encryptedSecret,v,mfaRandom(16),now+MFA_PENDING_SECONDS,session,account,now,account,v).run();
  return r.meta?.changes===1;
 }
 async pending(account,session,now){return this.stmt('SELECT * FROM app_mfa_pending WHERE account_id=? AND session_hash=? AND expires_at>?',account,session,now).first()}
 async factor(account){return this.stmt('SELECT * FROM app_mfa_factors WHERE account_id=?',account).first()}
 async activate(account,session,pending,step,hashes,now){
  const version=mfaRandom(16),attempt=mfaRandom(16);
  const exists='EXISTS (SELECT 1 FROM app_mfa_factors WHERE account_id=? AND factor_version=?)';
  const statements=[
   this.stmt("INSERT INTO app_mfa_factors(account_id,factor_version,encrypted_secret,last_step,last_attempt) SELECT p.account_id,?,p.encrypted_secret,?,? FROM app_mfa_pending p WHERE p.account_id=? AND p.session_hash=? AND p.enrollment_id=? AND p.expires_at>? AND COALESCE((SELECT factor_version FROM app_mfa_factors WHERE account_id=p.account_id),'')=p.old_version AND EXISTS (SELECT 1 FROM app_sessions WHERE token_hash=? AND account_id=? AND expires_at>?) ON CONFLICT(account_id) DO UPDATE SET factor_version=excluded.factor_version,encrypted_secret=excluded.encrypted_secret,last_step=excluded.last_step,last_attempt=excluded.last_attempt WHERE app_mfa_factors.factor_version=?",version,step,attempt,account,session,pending.enrollment_id,now,session,account,now,pending.old_version),
   this.stmt('DELETE FROM app_mfa_recovery WHERE account_id=? AND '+exists,account,account,version),
   ...hashes.map(h=>this.stmt('INSERT INTO app_mfa_recovery(account_id,code_hash) SELECT ?,? WHERE '+exists,account,h,account,version)),
   this.stmt('DELETE FROM app_sessions WHERE account_id=? AND token_hash<>? AND '+exists,account,session,account,version),
   this.stmt('INSERT OR REPLACE INTO app_mfa_proofs(session_hash,account_id,factor_version,verified_at) SELECT ?,?,?,? WHERE '+exists,session,account,version,now,account,version),
   this.stmt('DELETE FROM app_mfa_pending WHERE account_id=? AND '+exists,account,account,version)
  ];
  const result=await this.db.batch(statements);return result[0]?.meta?.changes===1;
 }
 async verifyStep(account,session,version,step,now){
  const attempt=mfaRandom(16);
  const result=await this.db.batch([
   this.stmt('UPDATE app_mfa_factors SET last_step=?,last_attempt=? WHERE account_id=? AND factor_version=? AND last_step<? AND EXISTS (SELECT 1 FROM app_sessions WHERE token_hash=? AND account_id=? AND expires_at>?)',step,attempt,account,version,step,session,account,now),
   this.stmt('INSERT OR REPLACE INTO app_mfa_proofs(session_hash,account_id,factor_version,verified_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM app_mfa_factors WHERE account_id=? AND factor_version=? AND last_attempt=?)',session,account,version,now,account,version,attempt)
  ]);return result[0]?.meta?.changes===1;
 }
 async verifyRecovery(account,session,version,hash,now){
  const attempt=mfaRandom(16);
  const result=await this.db.batch([
   this.stmt('UPDATE app_mfa_recovery SET used_attempt=? WHERE account_id=? AND code_hash=? AND used_attempt IS NULL AND EXISTS (SELECT 1 FROM app_mfa_factors WHERE account_id=? AND factor_version=?) AND EXISTS (SELECT 1 FROM app_sessions WHERE token_hash=? AND account_id=? AND expires_at>?)',attempt,account,hash,account,version,session,account,now),
   this.stmt('INSERT OR REPLACE INTO app_mfa_proofs(session_hash,account_id,factor_version,verified_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM app_mfa_recovery WHERE account_id=? AND code_hash=? AND used_attempt=?)',session,account,version,now,account,hash,attempt)
  ]);return result[0]?.meta?.changes===1;
 }
 async cleanup(now){await this.stmt('DELETE FROM app_mfa_pending WHERE expires_at<=?',now).run();await this.stmt('DELETE FROM app_mfa_proofs WHERE verified_at<=?',now-MFA_PROOF_SECONDS).run()}
}
export async function mfaStart(mfa,account,session,pepper,now){
 const secret=crypto.getRandomValues(new Uint8Array(20));
 if(!await mfa.begin(account,session,await mfaEncrypt(secret,pepper,account),now))return null;
 return {secret:mfaBase32(secret),expiresAt:now+MFA_PENDING_SECONDS};
}
async function mfaRecoveryHash(account,code,pepper){return mfaHex(await mfaHmac(pepper,'mfa-recovery-v1|'+account+'|'+code))}
export async function mfaConfirm(mfa,account,session,pepper,code,now){
 const pending=await mfa.pending(account,session,now);if(!pending)return null;
 const step=await mfaMatchingStep(await mfaDecrypt(pending.encrypted_secret,pepper,account),code,now);if(step===null)return null;
 // If rotating an enrolled factor, proof must still be recent at confirmation.
 if(pending.old_version&&!(await mfa.status(account,session,now)).verified)return null;
 const recovery=Array.from({length:8},()=>mfaRandom(16));
 const hashes=await Promise.all(recovery.map(x=>mfaRecoveryHash(account,x,pepper)));
 if(!await mfa.activate(account,session,pending,step,hashes,now))return null;
 return {recoveryCodes:recovery.map(x=>x.match(/.{8}/g).join('-')),expiresAt:now+MFA_PROOF_SECONDS};
}
export async function mfaVerify(mfa,account,session,pepper,code,now){
 const factor=await mfa.factor(account);if(!factor)return false;
 if(typeof code!=='string')return false;
 const cleaned=code.trim().toLowerCase().replace(/-/g,'');
 if(/^[0-9a-f]{32}$/.test(cleaned))return mfa.verifyRecovery(account,session,factor.factor_version,await mfaRecoveryHash(account,cleaned,pepper),now);
 const step=await mfaMatchingStep(await mfaDecrypt(factor.encrypted_secret,pepper,account),code,now);
 return step!==null&&step>factor.last_step&&mfa.verifyStep(account,session,factor.factor_version,step,now);
}
