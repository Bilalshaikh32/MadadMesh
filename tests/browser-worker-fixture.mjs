// Test-only loopback server for a compiled Worker and ephemeral SQLite database.
// No production credentials, network calls, or real accounts.
import https from 'node:https';
import {DatabaseSync} from 'node:sqlite';
import {readFile,readdir} from 'node:fs/promises';
const db=new DatabaseSync(':memory:');
for(const file of (await readdir(new URL('../drizzle/',import.meta.url))).filter(x=>x.endsWith('.sql')).sort())db.exec(await readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
const DB={prepare(sql){return {bind(...args){return {run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),batchResult:()=>/^\s*SELECT\b/i.test(sql)?{results:db.prepare(sql).all(...args)}:{meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}}}},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const rows=statements.map(s=>s.batchResult());db.exec('COMMIT');return rows}catch(e){db.exec('ROLLBACK');throw e}}};
const mail=[],aiCalls=[];const restrictedFixture=process.env.MADADMESH_RESTRICTED_AI_FIXTURE==='1';
globalThis.fetch=async(url,options)=>{
 if(restrictedFixture&&String(url).startsWith('https://generativelanguage.googleapis.com/')){
  const preview=JSON.parse(options.body).contents[0].parts[1].text;
  if(preview!=='lyari ration packs quantity 20 at 04:30')throw new Error('Unexpected synthetic preview; external networking prohibited.');
  aiCalls.push(preview);
  return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({category:'Ration packs',quantity:20,zone:'Lyari',deadline:'04:30'})}]}}]}),{status:200});
 }
 if(url!=='https://api.brevo.com/v3/smtp/email')throw new Error('External network prohibited in browser fixture');
 mail.push(JSON.parse(options.body));return new Response(JSON.stringify({messageId:'fixture-'+mail.length}),{status:201});
};
const worker=(await import('../dist/server/index.js')).default;
const port=Number(process.env.MADADMESH_BROWSER_PORT||6287),origin='https://127.0.0.1:'+port;
const env={...(restrictedFixture?{GEMINI_RESTRICTED_ENABLED:'1',GEMINI_PAID_PROJECT_CONFIRMED:'1',GEMINI_TERMS_REVIEWED:'1',GEMINI_API_KEY:'fixture-only-no-external-network'}:{}),DB,NETWORK_V2_ENABLED:process.env.MADADMESH_V2_FIXTURE==='1'?'1':undefined,APP_AUTH_PEPPER:'fixture-auth-pepper-not-used-in-production',APP_AUTH_REQUIRE_VERIFIED:'1',APP_AUTH_PUBLIC_ORIGIN:'https://127.0.0.1:'+port,BREVO_API_KEY:'fixture-mail-key',BREVO_FROM_EMAIL:'fixture@example.test',NETWORK_ADMIN_SETUP:'fixture-admin-code',NETWORK_CODE_PEPPER:'fixture-receipt-pepper-not-production',NETWORK_MAINTENANCE_TOKEN:'fixture-maintenance-key'};
const server=https.createServer({key:await readFile(process.env.MADADMESH_FIXTURE_KEY),cert:await readFile(process.env.MADADMESH_FIXTURE_CERT)},async(req,res)=>{
 try{
  if(!['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)){res.writeHead(403);res.end();return}
  // Local-only fixture mailbox returns synthetic verification links.
  if(req.url==='/__fixture/mail'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(mail));return}
  if(req.url==='/__fixture/ai-calls'&&restrictedFixture){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(aiCalls));return}
  // Only the synthetic coordinator created by this fixture is allowed.
  if(restrictedFixture){const account=db.prepare("SELECT id FROM app_accounts WHERE email='coordinator@example.test'").get();env.GEMINI_ALLOWED_COORDINATORS=account?'email:'+account.id:'';}
  // Failure-case fixture simulates time advancing, never shipped in the Worker.
  if(req.method==='POST'&&req.url==='/__fixture/expire-reservations'){
   if(env.NETWORK_V2_ENABLED==='1'){
    db.exec("UPDATE allocations_v2 SET payload=json_set(payload,'$.respondBy',strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 second')),version=version+1 WHERE status='reserved'; UPDATE workspaces_v2 SET revision=revision+1;");
   }
   for(const row of db.prepare('SELECT id,data FROM live_workspaces').all()){
    const s=JSON.parse(row.data);
    for(const a of s.allocations)if(a.status==='reserved')a.respondBy=new Date(Date.now()-1000).toISOString();
    db.prepare('UPDATE live_workspaces SET data=?,revision=revision+1 WHERE id=?').run(JSON.stringify(s),row.id);
   }
   res.writeHead(204);res.end();return;
  }
  const chunks=[];if(req.method!=='GET'&&req.method!=='HEAD')for await(const chunk of req)chunks.push(chunk);
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(typeof value==='string')headers.set(key,value);
  const response=await worker.fetch(new Request(origin+req.url,{method:req.method,headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){console.error('Fixture request failed',e.message);res.writeHead(500);res.end('Fixture error')}
});
server.listen(port,'127.0.0.1',()=>console.log('Ephemeral browser fixture:',origin));
