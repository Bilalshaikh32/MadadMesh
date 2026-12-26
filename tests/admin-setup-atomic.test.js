import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createWorker} from '../worker-runtime.js';
import {enrollTestMfa} from './mfa-test-helpers.js';
const origin='https://isolated-admin.example.test',password='synthetic-only-password-2026';
test('verified coordinator claim + workspace quota is atomic and setup guesses are throttled',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 for(const f of ['0000_live_workspaces.sql','0001_email_accounts.sql','0002_auth_verification.sql','0003_admin_claim.sql','0004_mfa.sql'])db.exec(await readFile(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const adapter={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)})}}}},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const r=statements.map(s=>s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
 const messages=[];const worker=createWorker({}, {fetcher:async(_u,o)=>{messages.push(JSON.parse(o.body));return new Response(JSON.stringify({messageId:'synthetic'}),{status:201})}});
 const env={DB:adapter,APP_AUTH_PEPPER:'isolated-auth-pepper-at-least-32-bytes',APP_AUTH_REQUIRE_VERIFIED:'1',APP_AUTH_PUBLIC_ORIGIN:origin,BREVO_API_KEY:'mock-only-key',BREVO_FROM_EMAIL:'fixture@example.test',NETWORK_ADMIN_SETUP:'private-fixture-setup-only',NETWORK_CODE_PEPPER:'fixture-receipt-secret-1234567890'};
 const send=(path,body,cookie,ip='203.0.113.5')=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{'CF-Connecting-IP':ip,...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
 const cookieOf=r=>r.headers.get('Set-Cookie')?.split(';')[0];
 async function account(email){const r=await send('/api/auth/register',{email,password,consent:true});assert.equal(r.status,202);const pending=await send('/api/auth/login',{email,password});const tok=messages.at(-1).textContent.match(/#token=([a-f0-9]{64})/)[1];assert.equal((await send('/api/auth/verify',{token:tok},cookieOf(pending))).status,200);return cookieOf(await send('/api/auth/login',{email,password}))}
 const a=await account('admin-a@example.test'),b=await account('admin-b@example.test');await enrollTestMfa(send,a,password);await enrollTestMfa(send,b,password);
 const create=(owner,name,code=env.NETWORK_ADMIN_SETUP)=>send('/api/network/workspaces',{name,adminSetupCode:code},owner);
 const competing=await Promise.all([create(a,'First A'),create(b,'First B')]);assert.deepEqual(competing.map(r=>r.status).sort(),[201,403]);
 const winner=competing[0].status===201?a:b;
 const responses=await Promise.all(Array.from({length:5},(_,i)=>create(winner,'Synthetic test '+i)));
 assert.equal(responses.filter(r=>r.status===201).length,2);assert.equal(responses.filter(r=>r.status===409).length,3);
 assert.equal(db.prepare('SELECT COUNT(*) as count FROM live_workspaces').get().count,3);
 assert.equal(db.prepare('SELECT COUNT(*) AS count FROM app_admin_setup_claim').get().count,1);
 const denied=await Promise.all(Array.from({length:5},(_,i)=>create(winner,'Wrong '+i,'wrong-test-code')));
 assert.ok(denied.some(r=>r.status===429));
 assert.equal(db.prepare('SELECT COUNT(*) as count FROM live_workspaces').get().count,3);
 }finally{db.close()}
});
