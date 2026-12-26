import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createWorker} from '../worker-runtime.js';
import {mfaTotp} from '../app-mfa.js';
const origin='https://mfa.example.test',password='synthetic-long-password-2026',email='coordinator@example.test';
function decode32(text){const abc='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let n=0,b=0,out=[];for(const c of text){n=(n<<5)|abc.indexOf(c);b+=5;if(b>=8){out.push((n>>>(b-8))&255);b-=8}}return Uint8Array.from(out)}
async function fixture(){
 const db=new DatabaseSync(':memory:');
 for(const f of (await readdir(new URL('../drizzle/',import.meta.url))).filter(x=>x.endsWith('.sql')).sort())db.exec(await readFile(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const adapter={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const rows=statements.map(s=>s.run());db.exec('COMMIT');return rows}catch(e){db.exec('ROLLBACK');throw e}}};
 const messages=[];const worker=createWorker({}, {fetcher:async(_u,o)=>{messages.push(JSON.parse(o.body));return new Response(JSON.stringify({messageId:'fixture'}),{status:201})}});
 const env={DB:adapter,APP_AUTH_PEPPER:'fixture-long-auth-pepper-123456789',APP_AUTH_REQUIRE_VERIFIED:'1',APP_AUTH_PUBLIC_ORIGIN:origin,BREVO_API_KEY:'fixture-only-transaction-token',BREVO_FROM_EMAIL:'fixture@example.test',NETWORK_ADMIN_SETUP:'fixture-setup',NETWORK_CODE_PEPPER:'fixture-network-pepper-123456'};
 const send=(path,body,cookie,originHeader=origin)=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:originHeader}),...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
 const cookie=r=>r.headers.get('Set-Cookie')?.split(';')[0];
 async function login(){const r=await send('/api/auth/login',{email,password});assert.equal(r.status,200,await r.clone().text());return cookie(r)}
 const reg=await send('/api/auth/register',{email,password,consent:true});assert.equal(reg.status,202);
 const initial=await login(),token=messages[0].textContent.match(/#token=([a-f0-9]{64})/)[1];
 assert.equal((await send('/api/auth/verify',{token},initial)).status,200);
 return {db,send,login,env,messages};
}
test('TOTP implementation matches RFC 4226 6 digit test vectors',async()=>{
 const secret=new TextEncoder().encode('12345678901234567890');
 assert.equal(await mfaTotp(secret,0),'755224');assert.equal(await mfaTotp(secret,1),'287082');
});
test('coordinator gate: enrollment, replay prevention, recovery and expiry',async()=>{
 const {db,send,login,env}=await fixture();
 try{
  let c=await login();
  const status=()=>send('/api/auth/session',undefined,c).then(r=>r.json());
  const create=()=>send('/api/network/workspaces',{name:'Fixture',adminSetupCode:env.NETWORK_ADMIN_SETUP},c);
  assert.equal((await status()).account.mfa.enrolled,false);
  assert.equal((await create()).status,403);
  assert.equal((await send('/api/network/workspaces?scope=admin',undefined,c)).status,403);
  assert.equal((await send('/api/auth/mfa/start',{password},c,'https://untrusted.invalid')).status,403);
  assert.equal((await send('/api/auth/mfa/start',{password:'incorrect-password'},c)).status,403);
  const start=await send('/api/auth/mfa/start',{password},c);assert.equal(start.status,200,await start.clone().text());
  const {secret}=await start.json();assert.match(secret,/^[A-Z2-7]{32}$/);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM app_mfa_pending').all()).includes(secret));
  const code=await mfaTotp(decode32(secret),Math.floor(Date.now()/30000));
  const confirmed=await send('/api/auth/mfa/confirm',{code},c);assert.equal(confirmed.status,200,await confirmed.clone().text());
  const {recoveryCodes}=await confirmed.json();assert.equal(recoveryCodes.length,8);assert.ok(!JSON.stringify(db.prepare('SELECT * FROM app_mfa_recovery').all()).includes(recoveryCodes[0].replace(/-/g,'')));
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM app_mfa_factors').all()).includes(secret));
  assert.equal((await status()).account.mfa.verified,true);
  const created=await create();assert.equal(created.status,201,await created.clone().text());const wid=(await created.json()).workspace.id;
  const root='/api/network/workspaces/'+wid;
  assert.equal((await send(root,undefined,c)).status,200);
  c=await login();assert.equal((await status()).account.mfa.enrolled,true);assert.equal((await status()).account.mfa.verified,false);
  assert.equal((await send(root,undefined,c)).status,401);
  assert.equal((await send(root+'/report',undefined,c)).status,401);
  assert.equal((await send(root+'/join',{inviteCode:'0'.repeat(32)},c)).status,401);
  assert.equal((await send('/api/auth/mfa/verify',{code},c)).status,400,'enrollment TOTP cannot be replayed in password-only session');
  const recovered=await send('/api/auth/mfa/verify',{code:recoveryCodes[0]},c);assert.equal(recovered.status,200,await recovered.clone().text());
  assert.equal((await send(root,undefined,c)).status,200);
  db.prepare('UPDATE app_mfa_proofs SET verified_at=0').run();
  assert.equal((await send(root,undefined,c)).status,401);
  assert.equal((await send('/api/auth/mfa/verify',{code:recoveryCodes[0]},c)).status,400);
  assert.equal((await send('/api/auth/mfa/start',{password},c)).status,403,'password alone cannot replace enrolled factor');
  // The valid next counter may be accepted (30-second skew allowance); reuse is atomic.
  const step=Math.floor(Date.now()/30000)+1,next=await mfaTotp(decode32(secret),step);
  const results=await Promise.all([send('/api/auth/mfa/verify',{code:next},c),send('/api/auth/mfa/verify',{code:next},c)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal((await send(root,undefined,c)).status,200);
 }finally{db.close()}
});
test('MFA rotation needs current proof, invalidates old codes and competing sessions',async()=>{
 const {db,send,login}=await fixture();
 try{
  const c=await login(),begin=async cookie=>{const r=await send('/api/auth/mfa/start',{password},cookie);assert.equal(r.status,200,await r.clone().text());return (await r.json()).secret};
  async function confirm(cookie,secret){const code=await mfaTotp(decode32(secret),Math.floor(Date.now()/30000));const r=await send('/api/auth/mfa/confirm',{code},cookie);assert.equal(r.status,200,await r.clone().text());return (await r.json()).recoveryCodes}
  const first=await begin(c),old=await confirm(c,first);
  const other=await login();
  const second=await begin(c),fresh=await confirm(c,second);
  assert.notEqual(first,second);
  assert.equal((await (await send('/api/auth/session',undefined,other)).json()).authenticated,false);
  const next=await login();
  assert.equal((await send('/api/auth/mfa/verify',{code:old[1]},next)).status,400);
  assert.equal((await send('/api/auth/mfa/verify',{code:fresh[1]},next)).status,200);
 }finally{db.close()}
});
test('password reset does not remove enrolled MFA or grant coordinator access',async()=>{
 const {db,send,login,messages}=await fixture();
 try{
  const c=await login();
  const setup=await send('/api/auth/mfa/start',{password},c);assert.equal(setup.status,200);
  const {secret}=await setup.json();
  const enroll=await send('/api/auth/mfa/confirm',{code:await mfaTotp(decode32(secret),Math.floor(Date.now()/30000))},c);
  assert.equal(enroll.status,200);
  const {recoveryCodes}=await enroll.json();
  assert.equal((await send('/api/auth/forgot',{email})).status,200);
  const token=messages.at(-1).textContent.match(/#token=([a-f0-9]{64})/)[1],newPassword='fixture-new-password-2026';
  assert.equal((await send('/api/auth/reset',{token,password:newPassword})).status,200);
  assert.equal((await (await send('/api/auth/session',undefined,c)).json()).authenticated,false);
  assert.equal((await send('/api/auth/login',{email,password})).status,401);
  const next=await send('/api/auth/login',{email,password:newPassword});assert.equal(next.status,200);
  const data=await next.clone().json();assert.equal(data.account.mfa.enrolled,true);assert.equal(data.account.mfa.verified,false);
  const cookie=next.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await send('/api/network/workspaces?scope=admin',undefined,cookie)).status,401);
  const results=await Promise.all([send('/api/auth/mfa/verify',{code:recoveryCodes[1]},cookie),send('/api/auth/mfa/verify',{code:recoveryCodes[1]},cookie)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
 }finally{db.close()}
});
