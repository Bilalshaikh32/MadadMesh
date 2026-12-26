import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {D1AppAuthStore,handleAppAuth,appAuthIdentity} from '../app-auth.js';
const origin='https://auth.test',pepper='test-only-strong-authentication-pepper-32-bytes',password='a-long-original-password',nextPassword='a-long-replacement-password',email='owner@example.test';
async function fixture(t,{mailer,requireVerified=true,publicOrigin=origin}={}){
 let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'))}catch{t.skip('Node SQLite unavailable');return}
 const db=new DatabaseSync(':memory:');
 for(const file of ['0000_live_workspaces.sql','0001_email_accounts.sql','0002_auth_verification.sql'])db.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 const adapter={
  prepare(sql){return {bind(...args){const run=()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}});return {run,first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}},
  async batch(statements){db.exec('BEGIN IMMEDIATE');try{const r=statements.map(s=>s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 };
 const store=new D1AppAuthStore(adapter),mail=[];
 const transport=mailer===null?undefined:mailer|| (async item=>{mail.push(item);return {accepted:true}});
 const send=(path,body,cookie)=>handleAppAuth(new Request(origin+'/api/auth/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{ }:{'Content-Type':'application/json',Origin:origin}),...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),{store,pepper,requireVerified,mailer:transport,publicOrigin});
 return {db,store,mail,send};
}
const getCookie=response=>response.headers.get('Set-Cookie')?.split(';')[0];
const tokenFrom=message=>message.text.match(/#token=([a-f0-9]{64})/)?.[1];
async function registered(send,emailAddress=email){const reg=await send('register',{email:emailAddress,password,consent:true});assert.equal(reg.status,202,await reg.clone().text());assert.equal(getCookie(reg),undefined);return await send('login',{email:emailAddress,password})}
test('verification token is hashed, account-bound, expiring and consumed once; verifying clears old sessions',async t=>{
 const f=await fixture(t);if(!f)return;const {db,send,mail}=f;
 try{
  const reg=await registered(send),cookie=getCookie(reg),account=(await reg.json()).account;
  assert.equal(account.emailVerified,false);assert.equal(mail.length,1);assert.equal(mail[0].to,email);assert.match(mail[0].text,/https:\/\/auth\.test\/verify#token=/);
  const token=tokenFrom(mail[0]);assert.ok(token);assert.ok(!JSON.stringify(db.prepare('SELECT * FROM app_auth_tokens').all()).includes(token));
  assert.equal((await send('verify',{token})).status,401);
  const other=await registered(send,'other@example.test');
  assert.equal((await send('verify',{token},getCookie(other))).status,400);
  const session=await send('session',undefined,cookie);assert.equal((await session.json()).verificationRequired,true);
  assert.equal((await send('verify',{token},cookie)).status,200);
  assert.equal((await (await send('session',undefined,cookie)).json()).authenticated,false);
  const login=await send('login',{email,password});assert.equal(login.status,200);assert.equal((await login.clone().json()).account.emailVerified,true);
  assert.equal((await send('verify',{token},getCookie(login))).status,400);
  assert.equal(db.prepare('SELECT verified_at FROM app_accounts WHERE email=?').get(email).verified_at>0,true);
 }finally{db.close()}
});
test('reset validates expiry, revokes old sessions and credentials, verifies possession and rejects replay',async t=>{
 const f=await fixture(t);if(!f)return;const {db,send,mail}=f;
 try{
  const reg=await registered(send),cookie=getCookie(reg);const id=(await reg.json()).account.id;
  assert.equal((await send('forgot',{email})).status,200);let token=tokenFrom(mail.at(-1));
  db.prepare("UPDATE app_auth_tokens SET expires_at=0 WHERE purpose='reset'").run();
  assert.equal((await send('reset',{token,password:nextPassword})).status,400);
  assert.equal((await send('forgot',{email})).status,200);token=tokenFrom(mail.at(-1));
  const [one,two]=await Promise.all([send('reset',{token,password:nextPassword}),send('reset',{token,password:'another-long-password'})]);
  const codes=[one.status,two.status].sort();assert.deepEqual(codes,[200,400]);
  assert.equal((await (await send('session',undefined,cookie)).json()).authenticated,false);
  assert.equal((await send('login',{email,password})).status,401);
  const winner=one.status===200?nextPassword:'another-long-password';
  const login=await send('login',{email,password:winner});assert.equal(login.status,200);
  assert.deepEqual((await login.json()).account,{id,email,emailVerified:true});
  assert.equal(db.prepare('SELECT COUNT(*) count FROM app_auth_tokens').get().count,0);
 }finally{db.close()}
});
test('mail requests are generic, failures remove undelivered links, mandatory verification cannot register without configured mail',async t=>{
 const f=await fixture(t,{mailer:async()=>{throw Object.assign(Error('provider unavailable'),{mailOutcome:'definitive'})}});if(!f)return;
 try{
  const reg=await f.send('register',{email,password,consent:true});assert.equal(reg.status,202);
  assert.equal((await reg.json()).registrationPending,true);
  assert.equal(f.db.prepare('SELECT COUNT(*) count FROM app_accounts').get().count,1);
  assert.equal(f.db.prepare('SELECT COUNT(*) count FROM app_auth_tokens').get().count,0);
  const a=await f.send('resend',{email}),b=await f.send('resend',{email:'not-there@example.test'});
  assert.equal(a.status,200);assert.equal(b.status,200);assert.deepEqual(await a.json(),await b.json());
 }finally{f.db.close()}
 const noMail=await fixture(t,{mailer:null});if(!noMail)return;
 try{
  assert.equal((await noMail.send('register',{email,password,consent:true})).status,503);
  assert.equal(noMail.db.prepare('SELECT COUNT(*) count FROM app_accounts').get().count,0);
 }finally{noMail.db.close()}
});
test('ambiguous provider timeout retains verification and reset links that may already have been delivered',async t=>{
 const delivered=[];
 const f=await fixture(t,{mailer:async message=>{delivered.push(message);throw new DOMException('Provider response lost','TimeoutError')}});if(!f)return;
 try{
  const reg=await f.send('register',{email,password,consent:true});
  assert.equal(reg.status,202,await reg.clone().text());
  const login=await f.send('login',{email,password}),cookie=getCookie(login),data=await login.json();
  assert.equal(data.verificationRequired,true);
  assert.equal(f.db.prepare("SELECT COUNT(*) count FROM app_auth_tokens WHERE purpose='verify'").get().count,1);
  const verify=await f.send('verify',{token:tokenFrom(delivered[0])},cookie);assert.equal(verify.status,200);
  assert.equal((await f.send('forgot',{email})).status,200);
  assert.equal(f.db.prepare("SELECT COUNT(*) count FROM app_auth_tokens WHERE purpose='reset'").get().count,1);
  assert.equal((await f.send('reset',{token:tokenFrom(delivered.at(-1)),password:nextPassword})).status,200);
  assert.equal((await f.send('login',{email,password:nextPassword})).status,200);
 }finally{f.db.close()}
});
test('verified signup is non-enumerating: existing and new emails return identical generic status, body and no cookie',async t=>{
 const f=await fixture(t);if(!f)return;
 try{
  let first=await f.send('register',{email,password,consent:true});assert.equal(first.status,202);
  let repeated=await f.send('register',{email,password,consent:true});
  let other=await f.send('register',{email:'new@example.test',password,consent:true});
  for(const response of [first,repeated,other]){assert.equal(response.status,202);assert.equal(getCookie(response),undefined)}
  const body=await first.json();assert.deepEqual(await repeated.json(),body);assert.deepEqual(await other.json(),body);
  assert.equal(f.mail.length,2);assert.equal(f.db.prepare('SELECT COUNT(*) count FROM app_accounts').get().count,2);
 }finally{f.db.close()}
});
