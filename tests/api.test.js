import test from 'node:test';import assert from 'node:assert/strict';import {Readable} from 'node:stream';import {mkdtemp,mkdir,writeFile,symlink,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHandler} from './fixtures/legacy-node-handler.js';import {createWorker} from '../worker-runtime.js';import {normalizedTestDb} from './normalized-test-helper.mjs';import {D1LiveStore} from '../network-store-d1.js';import {D1NormalizedStore} from '../storage/normalized-store-d1.js';import {newLiveWorkspace} from '../network-engine.js';import {prepareGeminiPreview} from '../intake-privacy.js';
const sample='Lyari mein 30 ration packs chahiye 04:30 tak';
const jsonHeaders={'content-type':'application/json','host':'localhost'};
const mockGemini=async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity:30,zone:'Lyari',deadline:'04:30'})}]}}]}),{status:200,headers:{'Content-Type':'application/json'}});
async function callNode(handler,{method='GET',url='/',headers={},body=''}={}){const req=Readable.from(body?[Buffer.from(body)]:[]);Object.assign(req,{method,url,headers});let result={};const res={writeHead(status,h){result.status=status;result.headers=h;},end(data){result.text=data===undefined?'':String(data)}};await handler(req,res);return result;}
const callIntake=(handler,text)=>callNode(handler,{method:'POST',url:'/api/intake',headers:jsonHeaders,body:JSON.stringify({text})});
test('Node API accepts current frontend contract and explicitly reports local fallback',async()=>{const handler=createHandler({env:{}});const health=await callNode(handler,{url:'/api/intake/status'});assert.equal(JSON.parse(health.text).geminiConfigured,false);const result=await callIntake(handler,sample);assert.equal(result.status,200);const parsed=JSON.parse(result.text);assert.equal(parsed.source,'local');assert.equal(parsed.quantity,30);assert.equal(parsed.zone,'Lyari');assert.equal(parsed.deadline,'04:30');assert.equal(parsed.needsClarification,false)});
test('Node API handles malformed, unsupported, cross-origin and oversized requests',async()=>{const h=createHandler({env:{}});const cases=[{url:'/api/intake',method:'GET',expected:405},{url:'/api/intake',method:'POST',headers:{'content-type':'text/plain'},body:'x',expected:415},{url:'/api/intake',method:'POST',headers:{...jsonHeaders,origin:'https://other.example'},body:'{}',expected:403},{url:'/api/intake',method:'POST',headers:jsonHeaders,body:'{broken',expected:400},{url:'/api/intake',method:'POST',headers:jsonHeaders,body:'"x"',expected:400},{url:'/api/intake',method:'POST',headers:jsonHeaders,body:JSON.stringify({text:'x'.repeat(401)}),expected:400},{url:'/api/intake',method:'POST',headers:jsonHeaders,body:'x'.repeat(2049),expected:413}];for(const c of cases){const r=await callNode(h,c);assert.equal(r.status,c.expected)}});
test('Node API with configured provider remains local and never invokes external model without authenticated coordinator gate',async()=>{
 let calls=0;const configured={GEMINI_API_KEY:'unreal-test-key',GEMINI_RESTRICTED_ENABLED:'1',GEMINI_PAID_PROJECT_CONFIRMED:'1',GEMINI_TERMS_REVIEWED:'1'};
 const handler=createHandler({env:configured,fetcher:async()=>{calls++;throw Error('must not be called')}});
 const result=JSON.parse((await callIntake(handler,sample)).text);assert.equal(result.source,'local');assert.equal(result.quantity,30);assert.equal(calls,0);
 assert.equal(JSON.parse((await callNode(handler,{url:'/api/intake/status'})).text).geminiConfigured,false);
});
test('Node static allowlist serves redesign assets but never backend files or symlinks',async()=>{const dir=await mkdtemp(join(tmpdir(),'madadmesh-test-'));try{await mkdir(join(dir,'assets'));await writeFile(join(dir,'assets','art.svg'),'<svg/>');await writeFile(join(dir,'private.txt'),'private');await symlink(join(dir,'private.txt'),join(dir,'assets','leak.svg'));const h=createHandler({siteRoot:dir,env:{}});const image=await callNode(h,{url:'/assets/art.svg'});assert.equal(image.status,200);assert.equal(image.headers['Content-Type'],'image/svg+xml');for(const url of ['/.env','/server.js','/assets/leak.svg','/assets/../private.txt','/assets/.secret'])assert.equal((await callNode(h,{url})).status,404)}finally{await rm(dir,{recursive:true,force:true})}});
const restrictedFlags={GEMINI_API_KEY:'fixture-only-key',GEMINI_RESTRICTED_ENABLED:'1',GEMINI_PAID_PROJECT_CONFIRMED:'1',GEMINI_TERMS_REVIEWED:'1'};
const restrictedInput='Lyari ration packs quantity 30 at 04:30';
async function restrictedFixture(){
 const {db,adapter}=await normalizedTestDb(),store=new D1LiveStore(adapter),users={},origin='https://demo.example',now=Math.floor(Date.now()/1000),calls=[];
 async function add(name,{role='admin',verified=true,mfa=true,allow=true}={}){
  const id=crypto.randomUUID(),uid='email:'+id,token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
  db.prepare('INSERT INTO app_accounts(id,email,password_hash,salt,created_at,verified_at) VALUES(?,?,?,?,?,?)').run(id,name+'@example.test','synthetic-hash','synthetic-salt',now,verified?now:null);
  db.prepare('INSERT INTO app_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)').run(hash,id,now+3600);
  if(mfa){
   db.prepare('INSERT INTO app_mfa_factors(account_id,factor_version,encrypted_secret,last_step,last_attempt) VALUES(?,?,?,?,?)').run(id,'fixture-version','fixture-encrypted',0,'fixture');
   db.prepare('INSERT INTO app_mfa_proofs(session_hash,account_id,factor_version,verified_at) VALUES(?,?,?,?)').run(hash,id,'fixture-version',now);
  }
  const s=newLiveWorkspace('Fixture '+name,role==='admin'?uid:'fixture-owner');
  if(role!=='admin')s.members.push({id:crypto.randomUUID(),userId:uid,role,entityId:null});
  await store.create(s);users[name]={uid,id,token,hash,workspaceId:s.id,allow};
 }
 for(const [name,options] of [['a',{}],['b',{}],['c',{}],['citizen',{role:'citizen'}],['observer',{role:'observer'}],['not-allowed',{allow:false}],['unverified',{verified:false}],['no-mfa',{mfa:false}]])await add(name,options);
 const env={...restrictedFlags,APP_AUTH_PEPPER:'test-pepper-not-production-1234567',APP_AUTH_REQUIRE_VERIFIED:'1',DB:adapter,GEMINI_ALLOWED_COORDINATORS:Object.values(users).filter(u=>u.allow).map(u=>u.uid).join(',')};
 let responseMode='valid';
 const worker=createWorker({}, {fetcher:async(_url,opts)=>{calls.push(JSON.parse(opts.body));if(responseMode==='timeout')throw Error('fixture timeout');if(responseMode==='wrong')return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity:999,zone:'Lyari',deadline:'04:30'})}]}}]}));return mockGemini()}});
 async function request(name,body,{ip='192.0.2.1',overrides={},originHeader=origin,path='/api/intake'}={}){
  const u=users[name],headers={'Content-Type':'application/json','CF-Connecting-IP':ip,...(originHeader?{Origin:originHeader}:{}),...(u?{Cookie:'__Host-mm_session='+u.token}:{})};
  const r=await worker.fetch(new Request(origin+path,{method:'POST',headers,body:JSON.stringify(body)}),{...env,...overrides});
  return {status:r.status,data:await r.json()};
 }
 async function preview(name,opts={},text=restrictedInput,workspaceId=users[name]?.workspaceId){return request(name,{text,workspaceId},opts);}
 async function confirm(name,p,opts={},changes={}){return request(name,{text:restrictedInput,workspaceId:users[name]?.workspaceId,mode:'gemini',approvedPreview:p.geminiPreview,previewToken:p.previewToken,externalConfirmed:true,adultProfessionalConfirmed:true,...changes},opts);}
 return {db,users,env,worker,calls,preview,confirm,request,setMode:v=>{responseMode=v}};
}
test('Worker restricted AI requires allowlisted verified MFA coordinator, exact reviewed preview and independent account/IP budgets',async()=>{
 const f=await restrictedFixture();try{
  for(const actor of [null,'citizen','observer','not-allowed','unverified','no-mfa']){const p=await f.preview(actor);assert.equal(p.data.source,'local');assert.equal(p.data.geminiPreview,undefined,actor);const r=await f.confirm(actor,{geminiPreview:'lyari ration packs quantity 30 at 04:30',previewToken:'0'.repeat(80)});assert.equal(r.data.source,'local');}
  const a=(await f.preview('a')).data;assert.equal(a.source,'local');assert.equal(a.geminiPreview,'lyari ration packs quantity 30 at 04:30');assert.ok(a.previewToken);assert.equal(f.calls.length,0);
  for(const changes of [{externalConfirmed:false},{adultProfessionalConfirmed:false},{approvedPreview:'lyari ration packs quantity 99 at 04:30'},{previewToken:'0'.repeat(80)},{workspaceId:f.users.b.workspaceId},{text:'Lyari ration packs quantity 99 at 04:30'}])assert.equal((await f.confirm('a',a,{},changes)).data.source,'local');
  for(const overrides of [{DB:undefined},{GEMINI_PAID_PROJECT_CONFIRMED:'0'},{GEMINI_TERMS_REVIEWED:'0'},{GEMINI_RESTRICTED_ENABLED:'0'},{APP_AUTH_PEPPER:undefined},{APP_AUTH_REQUIRE_VERIFIED:'0'},{GEMINI_ALLOWED_COORDINATORS:''}])assert.equal((await f.confirm('a',a,{overrides})).data.source,'local');
  assert.equal((await f.confirm('a',a,{originHeader:null})).status,403);assert.equal((await f.confirm('a',a,{originHeader:'https://other.example'})).status,403);
  assert.equal((await f.preview('a',{},'Lyari ration packs quantity 30 at 04:30 Fictional Person')).data.geminiPreview,undefined);
  const b=(await f.preview('b')).data,c=(await f.preview('c')).data;
  assert.equal((await f.confirm('b',a)).data.source,'local');assert.equal(f.calls.length,0);
  for(let i=0;i<12;i++)assert.equal((await f.confirm('a',a)).data.source,'gemini');
  assert.equal((await f.confirm('a',a,{ip:'192.0.2.2'})).data.source,'local','changing IP must not reset account budget');
  for(let i=0;i<12;i++)assert.equal((await f.confirm('b',b)).data.source,'gemini');
  for(let i=0;i<6;i++)assert.equal((await f.confirm('c',c)).data.source,'gemini');
  assert.equal((await f.confirm('c',c)).data.source,'local','new account cannot exceed IP budget');assert.equal((await f.confirm('c',c,{ip:'192.0.2.3'})).data.source,'gemini');
  assert.equal(f.calls.length,31);assert.ok(f.calls.every(c=>c.contents[0].parts[1].text===a.geminiPreview));
  assert.ok(f.db.prepare("SELECT key FROM app_auth_limits WHERE key LIKE 'intake:%'").all().every(r=>/^intake:[a-f0-9]{64}$/.test(r.key)),'durable buckets must not contain raw identity/IP');
 }finally{f.db.close()}
});
test('Worker rechecks coordinator role and MFA; invalid model response/timeouts fall back locally with no invented fields',async()=>{
 const f=await restrictedFixture();try{
  const p=(await f.preview('a')).data;
  f.setMode('timeout');const timeout=await f.confirm('a',p);assert.equal(timeout.data.source,'local');assert.match(timeout.data.notice,/unavailable/);assert.equal(timeout.data.quantity,null);assert.ok(!timeout.data.notice.includes(restrictedFlags.GEMINI_API_KEY));
  f.setMode('wrong');const invalid=await f.confirm('a',p);assert.equal(invalid.data.quantity,null);assert.ok(invalid.data.ambiguousFields.includes('quantity'));
  const before=f.calls.length;
  f.db.prepare('UPDATE app_mfa_proofs SET verified_at=0 WHERE account_id=?').run(f.users.a.id);assert.equal((await f.confirm('a',p)).data.source,'local');
  const b=(await f.preview('b')).data,row=f.db.prepare('SELECT data FROM live_workspaces WHERE id=?').get(f.users.b.workspaceId),s=JSON.parse(row.data);s.members[0].role='citizen';f.db.prepare('UPDATE live_workspaces SET data=? WHERE id=?').run(JSON.stringify(s),f.users.b.workspaceId);
  assert.equal((await f.confirm('b',b)).data.source,'local');assert.equal(f.calls.length,before);
 }finally{f.db.close()}
});
test('Worker synthetic smoke requires dedicated secret, explicit restricted gate and durable budget',async()=>{
 const f=await normalizedTestDb();try{
  let calls=0;const worker=createWorker({}, {fetcher:async(...args)=>{calls++;return mockGemini(...args)}}),env={...restrictedFlags,GEMINI_SMOKE_TOKEN:'expected',GEMINI_SMOKE_ENABLED:'1',DB:f.adapter,APP_AUTH_PEPPER:'fixture-smoke-pepper-at-least-32-characters'};
  const request=token=>new Request('https://demo.example/api/intake/smoke',{method:'POST',headers:{'X-MadadMesh-Smoke-Token':token}});
  assert.equal((await worker.fetch(request('wrong'),env)).status,404);assert.equal((await worker.fetch(request('expected'),{...env,GEMINI_SMOKE_ENABLED:'0'})).status,503);assert.equal((await worker.fetch(request('expected'),{...env,DB:undefined})).status,503);assert.equal(calls,0);
  for(let i=0;i<3;i++){const response=await worker.fetch(request('expected'),env);assert.equal(response.status,200);assert.equal((await response.json()).pass,true);}
  assert.equal((await worker.fetch(request('expected'),env)).status,429);assert.equal(calls,3);
 }finally{f.db.close();}
});
test('Restricted AI authorization resolves a normalized coordinator workspace and refuses frozen authority',async()=>{
 const f=await restrictedFixture();try{
  const store=new D1NormalizedStore(f.env.DB),s=newLiveWorkspace('Normalized fixture',f.users.a.uid);await store.create(s);
  const opts={overrides:{NETWORK_V2_ENABLED:'1'}},p=await f.preview('a',opts,restrictedInput,s.id);
  assert.equal(p.data.source,'local');assert.ok(p.data.previewToken);
  const r=await f.confirm('a',p.data,opts,{workspaceId:s.id});assert.equal(r.data.source,'gemini');assert.equal(r.data.quantity,30);
  f.db.prepare("UPDATE workspace_migration_v2 SET mode='rollback-frozen' WHERE workspace_id=?").run(s.id);
  const calls=f.calls.length;assert.equal((await f.confirm('a',p.data,opts,{workspaceId:s.id})).data.source,'local');assert.equal(f.calls.length,calls);
 }finally{f.db.close()}
});

test('Legacy Node parser can load its new pure number module, but restricted adapter is never a public asset',async()=>{
 const h=createHandler({env:{}});assert.equal((await callNode(h,{url:'/intake-number-words.js'})).status,200);
 for(const path of ['/intake-privacy.js','/gemini-handler.js','/worker-runtime.js'])assert.equal((await callNode(h,{url:path})).status,404);
});
test('Hosted production does not expose sandbox scripts, demo identity paths or synthetic pages',async()=>{const asset={type:'text/html',base64:btoa('Real workspace')};const worker=createWorker({'/':asset,'/sandbox':{type:'text/html',base64:btoa('Synthetic')} });const q=path=>new Request('https://published.example'+path,{headers:{Accept:'text/html'}});const root=await worker.fetch(q('/'));assert.equal(root.status,200);assert.equal(await root.text(),'Real workspace');for(const path of ['/sandbox','/sandbox/']){const res=await worker.fetch(q(path));assert.equal(res.status,302);assert.equal(res.headers.get('Location'),'/');}for(const path of ['/app.js','/engine.js','/intake.js','/intake-number-words.js','/intake-privacy.js','/gemini-handler.js','/styles.css','/__demo/login/admin'])assert.equal((await worker.fetch(q(path))).status,404);const status=await worker.fetch(q('/api/network/status'));assert.equal((await status.json()).authenticated,false);const denied=await worker.fetch(q('/api/network/workspaces'));assert.equal(denied.status,401);});
