import {readFile,readdir,mkdir,writeFile,lstat,cp,mkdtemp,rename,rm} from 'node:fs/promises';
import {resolve,relative,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('./',import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.gif':'image/gif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.json':'application/json; charset=utf-8'};
const assets=Object.create(null);let total=0;
async function add(file,route){
 const buffer=await readFile(file);total+=buffer.length;
 if(total>2_000_000)throw new Error('Static assets exceed 2 MB raw; optimize imagery and code before deployment.');
 assets[route]={type:mime[extname(file).toLowerCase()],base64:buffer.toString('base64')};
}
async function walk(dir,base){
 for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
  if(entry.name.startsWith('.')||!/^[-._A-Za-z0-9]+$/.test(entry.name)||entry.isSymbolicLink())continue;
  const p=resolve(dir,entry.name);
  if(entry.isDirectory())await walk(p,base);
  else if(entry.isFile()&&Object.hasOwn(mime,extname(entry.name).toLowerCase())){
   const route='/'+relative(base,p).split(sep).join('/');await add(p,route==='/index.html'?'/':route);
  }
 }
}
const reactOut=resolve(root,'ui/dist');let hasReact=false;
try{hasReact=(await lstat(reactOut)).isDirectory()&&(await lstat(resolve(reactOut,'index.html'))).isFile()}catch(e){if(e.code!=='ENOENT')throw e}
if(!hasReact)throw new Error('Production React build missing: run npm --prefix ui run build before packaging. Legacy UI is not shipped.');
await walk(reactOut,reactOut);
const {version}=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'));
const uiVersion=JSON.parse(await readFile(resolve(root,'ui/package.json'),'utf8')).version;
if(version!==uiVersion)throw new Error('Root and UI versions must agree.');
const {build}=await import('esbuild');
// stdin is a virtual entry: esbuild follows actual ESM imports and isolates scopes.
// Stable sourcefile/working directory and no source maps keep output reproducible.
const marker='__MADADMESH_RELEASE_BUILD_ID_2026__';
const entry='import {createWorker} from "./worker-runtime.js";\n'
 +'const assets='+JSON.stringify(assets)+';\n'
 +'export default createWorker(assets,{releaseInfo:'+JSON.stringify({version,buildId:marker})+'});\n';
const result=await build({
 absWorkingDir:root,stdin:{contents:entry,resolveDir:root,sourcefile:'madadmesh-worker-entry.mjs',loader:'js'},
 bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,legalComments:'none',charset:'utf8',
 logLevel:'warning'
});
const bundled=result.outputFiles[0].text;
if(bundled.split(marker).length!==2)throw new Error('Expected exactly one release fingerprint placeholder.');
const hash=createHash('sha256').update(version+'\n'+bundled);
const migrations=resolve(root,'drizzle');
for(const name of (await readdir(migrations)).filter(n=>n.endsWith('.sql')).sort()){
 const path=resolve(migrations,name);if(!(await lstat(path)).isFile())throw new Error('Expected regular SQL migration: '+name);
 hash.update('\n'+name+'\n').update(await readFile(path));
}
const releaseInfo={version,buildId:hash.digest('hex')};
const content=bundled.replace(marker,releaseInfo.buildId);
const stage=await mkdtemp(resolve(root,'.worker-stage-'));
const output=resolve(root,'dist'),backup=resolve(stage,'previous'),prepared=resolve(stage,'prepared');
let previous=false,installed=false;
try{
 await mkdir(resolve(prepared,'server'),{recursive:true});
 await writeFile(resolve(prepared,'server/index.js'),content);
 await writeFile(resolve(prepared,'release.json'),JSON.stringify(releaseInfo,null,2)+'\n');
 await cp(migrations,resolve(prepared,'drizzle'),{recursive:true});
 try{await rename(output,backup);previous=true}catch(e){if(e.code!=='ENOENT')throw e}
 try{await rename(prepared,output);installed=true}catch(e){if(previous){await rename(backup,output);previous=false}throw e}
}finally{
 // If restoring a previous artifact fails, retain its staging directory.
 if(installed||!previous)await rm(stage,{recursive:true,force:true});
}
console.log('Built Worker with '+Object.keys(assets).length+' static files ('+total+' raw bytes) and live database migrations; frontend=React.');
