import http from 'node:http';
import {readFile,realpath} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MAX_INTAKE_BYTES,intakeStatus,validateIntakeRequest,resolveIntake} from './intake-service.js';
const root=fileURLToPath(new URL('.',import.meta.url));
const assets={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/engine.js':'engine.js','/intake.js':'intake.js','/styles.css':'styles.css'};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.gif':'image/gif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'};
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function json(res,status,body){res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));}
function notFound(res){res.writeHead(404,{...headers,'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
function methodNotAllowed(res,allowed){res.writeHead(405,{...headers,Allow:allowed,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:'Method not allowed.'}));}
async function safeAsset(path,siteRoot){
 if(assets[path])return resolve(siteRoot,assets[path]);
 if(!path.startsWith('/assets/'))return null;
 let rel;try{rel=decodeURIComponent(path.slice('/assets/'.length))}catch{return null}
 // Static UI artwork/font assets only. Never serve backend files or dotfiles.
 if(!rel||rel.split('/').some(x=>!x||x.startsWith('.')||!/^[-._A-Za-z0-9]+$/.test(x))||!['.svg','.png','.jpg','.jpeg','.webp','.avif','.gif','.ico','.woff','.woff2'].includes(extname(rel).toLowerCase()))return null;
 const assetRoot=resolve(siteRoot,'assets');const candidate=resolve(assetRoot,rel);
 try{const actual=await realpath(candidate);const actualRoot=await realpath(assetRoot);const actualSite=await realpath(siteRoot);return actualRoot===resolve(actualSite,'assets')&&actual.startsWith(actualRoot+sep)?actual:null;}catch{return null;}
}
export function createHandler({env=process.env,fetcher=globalThis.fetch,siteRoot=root}={}){
 return async function handle(req,res){
  let path;try{path=new URL(req.url,'http://localhost').pathname}catch{return json(res,400,{error:'Invalid URL.'})}
  if(path==='/api/intake/status'){
   if(req.method!=='GET')return methodNotAllowed(res,'GET');
   return json(res,200,intakeStatus(env));
  }
  if(path==='/api/intake'){
   if(req.method!=='POST')return methodNotAllowed(res,'POST');
   const origin=req.headers.origin;const host=req.headers.host;
   if(origin){try{const source=new URL(origin);if(source.host!==host||!['http:','https:'].includes(source.protocol))return json(res,403,{error:'Cross-origin requests are not accepted.'});}catch{return json(res,403,{error:'Cross-origin requests are not accepted.'})}}
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'Expected application/json.'});
   if(Number(req.headers['content-length'])>MAX_INTAKE_BYTES)return json(res,413,{error:'Input too long.'});
   let obj;try{let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>MAX_INTAKE_BYTES)return json(res,413,{error:'Input too long.'});chunks.push(chunk)}obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return json(res,400,{error:'Invalid JSON request.'});}
   if(!validateIntakeRequest(obj))return json(res,400,{error:'Enter 1–400 characters.'});
   return json(res,200,await resolveIntake(obj.text,{env,fetcher}));
  }
  if(path.startsWith('/api/'))return notFound(res);
  if(req.method!=='GET'&&req.method!=='HEAD')return methodNotAllowed(res,'GET, HEAD');
  const file=await safeAsset(path,siteRoot);if(!file)return notFound(res);
  try{const content=await readFile(file);res.writeHead(200,{...headers,'Content-Type':mime[extname(file).toLowerCase()]||'application/octet-stream'});res.end(req.method==='HEAD'?undefined:content)}catch{return notFound(res)}
 };
}
export const handle=createHandler();
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT)||5173;http.createServer(handle).listen(port,'0.0.0.0',()=>console.log(`MadadMesh ready: http://localhost:${port}`));
}
