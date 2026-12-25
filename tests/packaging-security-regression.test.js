import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createWorker} from '../worker-runtime.js';
import {handleNetwork} from '../network-api.js';
test('production Worker build fails closed rather than serving legacy frontend if React is missing',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'madadmesh-no-ui-'));
 try{
  const f=join(dir,'build-worker.mjs');await copyFile(new URL('../build-worker.mjs',import.meta.url),f);
  const r=spawnSync(process.execPath,[f],{encoding:'utf8'});
  assert.notEqual(r.status,0);assert.match(r.stderr,/Production React build missing/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('Worker only serves React page with restrictive CSP and blocks packaged legacy routes',async()=>{
 const asset={type:'text/html; charset=utf-8',base64:btoa('<!doctype html><title>Test React</title>')};
 const worker=createWorker({'/':asset,'/live-app.js':{type:'text/javascript',base64:btoa('legacy')}});
 const get=path=>worker.fetch(new Request('https://isolated.example'+path,{headers:{Accept:'text/html'}}),{});
 const res=await get('/admin');assert.equal(res.status,200);const csp=res.headers.get('content-security-policy');
 assert.match(csp,/script-src 'self'/);assert.match(csp,/object-src 'none'/);assert.match(csp,/frame-ancestors 'self'/);assert.match(csp,/frame-src https:\/\/www.openstreetmap.org/);
 assert.equal((await get('/live-app.js')).status,404);assert.equal((await get('/live.css')).status,404);assert.equal((await get('/live')).headers.get('Location'),'/login');
});
test('verified browser network mutation fails closed for missing or foreign origin',async()=>{
 const base={store:null,identity:'email:test',requireAdminClaim:true};
 const req=origin=>new Request('https://isolated.example/api/network/workspaces',{method:'POST',headers:{'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:'{}'});
 assert.equal((await handleNetwork(req(null),base)).status,403);
 assert.equal((await handleNetwork(req('https://wrong.example'),base)).status,403);
 assert.equal((await handleNetwork(req('https://isolated.example'),base)).status,503);
});
