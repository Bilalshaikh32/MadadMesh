import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWorker} from '../worker-runtime.js';
import {D1AppAuthStore} from '../app-auth.js';
const origin='https://auth.test';
const pepper='test-only-strong-authentication-pepper-32-bytes';
const setup='test-only-admin-setup-secret';
const email='first@example.test';
const password='long-private-test-password';
const mkRequest=(path,{method='GET',body,cookie,originHeader=origin,native}={})=>new Request(origin+path,{method,headers:{...(body!==undefined?{'Content-Type':'application/json',Origin:originHeader}:{}),...(cookie?{Cookie:cookie}:{}),...(native?{'oai-authenticated-user-id':native}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
test('password accounts persist using D1; sessions are hashed and securely scoped; roles cannot self-escalate',async(t)=>{
 let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'))}catch{t.skip('Node SQLite unavailable');return}
 const db=new DatabaseSync(':memory:');try{
 for(const file of ['0000_live_workspaces.sql','0001_email_accounts.sql','0002_auth_verification.sql'])db.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 const adapter={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async run(){const r=stmt.run(...args);return {meta:{changes:Number(r.changes)}}},async first(){return stmt.get(...args)||null},async all(){return {results:stmt.all(...args)}}}}}}};
 const env={DB:adapter,APP_AUTH_PEPPER:pepper,NETWORK_ADMIN_SETUP:setup,NETWORK_CODE_PEPPER:'test-only-verify-code-pepper-1234'};
 const worker=createWorker({});const send=(path,opts)=>worker.fetch(mkRequest(path,opts),env);
 assert.equal((await send('/api/network/workspaces')).status,401);
 assert.equal((await send('/api/auth/register',{method:'POST',body:{email,password,consent:true},originHeader:'https://bad.test'})).status,403);
 assert.equal((await send('/api/auth/register',{method:'POST',body:{email,password:'short',consent:true}})).status,400);
 const reg=await send('/api/auth/register',{method:'POST',body:{email,password,consent:true,role:'admin'}});assert.equal(reg.status,201,await reg.clone().text());
 const signed=await reg.json();assert.equal(signed.account.email,email);assert.equal(signed.account.emailVerified,false);assert.equal(signed.account.role,undefined);
 const cookie=reg.headers.get('Set-Cookie');assert.match(cookie,/__Host-mm_session=[a-f0-9]{64}/);assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Strict/);
 const sessionCookie=cookie.split(';')[0],raw=sessionCookie.split('=')[1];assert.ok(!JSON.stringify(db.prepare('SELECT * FROM app_accounts').all()).includes(password));assert.ok(!JSON.stringify(db.prepare('SELECT * FROM app_sessions').all()).includes(raw));
 assert.equal((await send('/api/auth/session',{cookie:sessionCookie})).status,200);
 assert.equal((await (await send('/api/auth/session',{cookie:sessionCookie})).json()).authenticated,true);
 assert.equal((await send('/api/network/workspaces',{method:'POST',cookie:sessionCookie,body:{name:'Unauthorized',role:'admin'}})).status,403);
 assert.equal((await send('/api/network/workspaces',{method:'POST',cookie:sessionCookie,body:{name:'Unauthorized',adminSetupCode:'wrong'}})).status,403);
 const spoof=await send('/api/network/workspaces',{method:'POST',native:'legacy-coordinator',body:{name:'Network',adminSetupCode:setup}});assert.equal(spoof.status,401);
 const coordinatorRegistration=await send('/api/auth/register',{method:'POST',body:{email:'coordinator@example.test',password,consent:true}});assert.equal(coordinatorRegistration.status,201);const adminCookie=coordinatorRegistration.headers.get('Set-Cookie').split(';')[0];
 const admin=await send('/api/network/workspaces',{method:'POST',cookie:adminCookie,body:{name:'Network',adminSetupCode:setup}});assert.equal(admin.status,201,await admin.clone().text());const owner=await admin.json();
 assert.equal((await send('/api/network/workspaces/'+owner.workspace.id,{cookie:sessionCookie})).status,404);
 const open=await send('/api/network/workspaces/'+owner.workspace.id+'/actions',{method:'POST',cookie:adminCookie,body:{revision:owner.revision,commandId:crypto.randomUUID(),action:'onboarding.public',payload:{open:true}}});assert.equal(open.status,200);
 const application=await send('/api/network/workspaces/'+owner.workspace.id+'/application',{method:'POST',cookie:sessionCookie,body:{role:'rider',displayName:'Test applicant',zone:'Lyari',consent:true}});assert.equal(application.status,201);const own=await application.json();assert.equal(own.application.status,'pending');
 assert.equal((await send('/api/network/workspaces/'+owner.workspace.id,{cookie:sessionCookie})).status,404);
 const revision=(await (await send('/api/network/workspaces/'+owner.workspace.id,{cookie:adminCookie})).json()).revision;
 const approved=await send('/api/network/workspaces/'+owner.workspace.id+'/actions',{method:'POST',cookie:adminCookie,body:{revision,commandId:crypto.randomUUID(),action:'onboarding.review',payload:{applicationId:own.application.id,approve:true}}});assert.equal(approved.status,200,await approved.clone().text());
 assert.equal((await (await send('/api/network/workspaces?scope=participant',{cookie:sessionCookie})).json()).workspaces[0].role,'rider');
 assert.equal((await (await send('/api/network/workspaces?scope=admin',{cookie:sessionCookie})).json()).workspaces.length,0);
 assert.equal((await send('/api/network/workspaces/'+owner.workspace.id+'?scope=admin',{cookie:sessionCookie})).status,403);
 assert.equal((await send('/api/auth/login',{method:'POST',body:{email,password:'incorrect-password-123'}})).status,401);
 const login=await send('/api/auth/login',{method:'POST',body:{email,password},cookie:sessionCookie});assert.equal(login.status,200);const fresh=login.headers.get('Set-Cookie').split(';')[0];assert.notEqual(fresh,sessionCookie);
 assert.equal((await (await send('/api/auth/session',{cookie:sessionCookie})).json()).authenticated,false);
 const logout=await send('/api/auth/logout',{method:'POST',cookie:fresh,body:{}});assert.equal(logout.status,200);assert.match(logout.headers.get('Set-Cookie'),/Max-Age=0/);
 assert.equal((await send('/api/network/workspaces',{cookie:fresh})).status,401);
 }finally{db.close()}
});
test('auth rate limiter increments in a bucket and resets in a later window',async(t)=>{let DatabaseSync;try{({DatabaseSync}=await import('node:sqlite'))}catch{t.skip();return}const db=new DatabaseSync(':memory:');try{db.exec(await readFile(new URL('../drizzle/0001_email_accounts.sql',import.meta.url),'utf8'));const a={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async first(){return stmt.get(...args)}}}}}};const s=new D1AppAuthStore(a);assert.equal(await s.hit('rate',1),1);assert.equal(await s.hit('rate',1),2);assert.equal(await s.hit('rate',2),1)}finally{db.close()}});
