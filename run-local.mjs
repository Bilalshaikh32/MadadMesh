// Portable, LOOPBACK-ONLY local evaluation launcher for the compiled Worker.
// Not a production server. Stores synthetic local accounts in a local SQLite
// file and captures verification/approval emails in a private local inbox.
import http from 'node:http';
import {openLocalDatabase} from './local/sqlite-binding.mjs';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
const root=fileURLToPath(new URL('./',import.meta.url));
const stateDir=resolve(process.env.MADADMESH_LOCAL_DATA||join(root,'.local-run'));
const port=Number(process.env.MADADMESH_LOCAL_PORT||process.env.PORT||6287);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Use a local port between 1024 and 65535.');
try{await access(join(root,'dist','server','index.js'));await access(join(root,'dist','release.json'));await access(join(root,'dist','drizzle'))}
catch{throw Error('Prepared Worker missing. From source, run npm ci, npm ci --prefix ui, then npm run dev. For the ZIP, extract every file first.');}
await mkdir(stateDir,{recursive:true,mode:0o700});
const file=join(stateDir,'local-configuration.json');
let config;
try{config=JSON.parse(await readFile(file,'utf8'));}catch(e){
 if(e.code!=='ENOENT')throw e;
 // Never rotate secrets over an existing data file: this would invalidate accounts.
 let existing=false;try{await access(join(stateDir,'local-network.sqlite'));existing=true}catch(error){if(error.code!=='ENOENT')throw error}
 if(existing)throw Error('Local database exists but its saved configuration is missing. Restore the matching local configuration; no data was changed.');
 config={pepper:randomBytes(32).toString('hex'),receiptPepper:randomBytes(32).toString('hex'),setup:randomBytes(12).toString('hex'),maintenance:randomBytes(24).toString('hex')};
 await writeFile(file,JSON.stringify(config,null,2),{mode:0o600,flag:'wx'});
}
if(!config||!['pepper','receiptPepper','setup','maintenance'].every(k=>typeof config[k]==='string'&&config[k].length>=20)||config.pepper.length<32||config.receiptPepper.length<32)throw Error('Local configuration invalid; restore the original local configuration.');
const database=await openLocalDatabase(join(stateDir,'local-network.sqlite'),join(root,'dist','drizzle'));
const DB=database.binding;
const origin='http://localhost:'+port,mailOrigin='https://localhost:'+port;
const localMail=[];
globalThis.fetch=async(url,options)=>{
 if(String(url)!=='https://api.brevo.com/v3/smtp/email')throw Error('External service calls disabled by local launcher.');
 const message=JSON.parse(options.body);localMail.push(message);
 if(localMail.length>50)localMail.shift();
 return new Response(JSON.stringify({messageId:'local-evaluation-'+localMail.length}),{status:201});
};
const worker=(await import('./dist/server/index.js')).default;
const env={DB,NETWORK_V2_ENABLED:'1',APP_AUTH_PEPPER:config.pepper,APP_AUTH_REQUIRE_VERIFIED:'1',APP_AUTH_PUBLIC_ORIGIN:mailOrigin,BREVO_API_KEY:'local-mail-capture-only',BREVO_FROM_EMAIL:'evaluation@example.test',NETWORK_ADMIN_SETUP:config.setup,NETWORK_CODE_PEPPER:config.receiptPepper,NETWORK_MAINTENANCE_TOKEN:config.maintenance};
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function inbox(){
 return '<!doctype html><html><meta charset="utf-8"><title>LOCAL ONLY | MadadMesh evaluation inbox</title><body style="font:16px system-ui;margin:36px;max-width:800px"><h1>Local evaluation inbox</h1><p>Do not enter real emails, passwords or beneficiary details. Messages below are captured locally, never sent externally. Refresh for new messages.</p><a href="/">Return to app</a>'+[...localMail].reverse().map(m=>{
  const text=String(m.textContent||'').replaceAll(mailOrigin,origin);
  const links=[...text.matchAll(new RegExp(origin.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&')+'/(?:verify|reset)#token=[0-9a-f]+|'+origin.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&')+'/login\\?[^\\s]+','g'))].map(match=>'<p><a href="'+escapeHtml(match[0])+'">Open local account link</a></p>').join('');
  return '<hr><h2>'+escapeHtml(m.subject)+'</h2><p>To: '+escapeHtml(m.to?.[0]?.email)+'</p><pre style="white-space:pre-wrap">'+escapeHtml(text)+'</pre>'+links;
 }).join('')+'</body></html>';
}
const server=http.createServer(async(req,res)=>{
 try{
  if(!['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||req.headers.host!=='localhost:'+port){res.writeHead(403);res.end('Loopback localhost only.');return;}
  if(!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(400);res.end();return;}
  if(req.url==='/__local/inbox'&&req.method==='GET'){
   if(req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403);res.end();return;}
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});res.end(inbox());return;
  }
  const chunks=[];let size=0;
  if(req.method!=='GET'&&req.method!=='HEAD')for await(const chunk of req){size+=chunk.length;if(size>100_000){res.writeHead(413);res.end();return;}chunks.push(chunk);}
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(typeof value==='string')headers.set(key,value);
  headers.delete('oai-authenticated-user-id');headers.delete('x-madadmesh-dev-user');headers.set('CF-Connecting-IP','127.0.0.1');
  const response=await worker.fetch(new Request(origin+req.url,{method:req.method,headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error('Local evaluation request failed:',error?.name||'Error');res.writeHead(500);res.end('Local evaluation error.');}
});
server.on('error',error=>{database.close();console.error('Local server could not start:',error.code||error.name);process.exitCode=1;});
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>server.close(()=>{database.close();process.exit(0)}));
server.listen(port,'127.0.0.1',()=>{
 console.log('MadadMesh LOCAL evaluation only — no production network or email.');
 console.log('Website: '+origin);console.log('Local inbox: '+origin+'/__local/inbox');console.log('Coordinator private LOCAL setup code: '+config.setup);
});
