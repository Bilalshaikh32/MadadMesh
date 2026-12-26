import {readFile,readdir,mkdir,writeFile,lstat,cp} from 'node:fs/promises';
import {resolve,relative,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('./',import.meta.url));const output=resolve(root,'dist/server/index.js');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.gif':'image/gif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.json':'application/json; charset=utf-8'};
const assets={};let total=0;
async function add(file,route){const buffer=await readFile(file);total+=buffer.length;if(total>2_000_000)throw new Error('Static assets exceed 2 MB raw; optimize imagery and code before deployment.');assets[route]={type:mime[extname(file).toLowerCase()],base64:buffer.toString('base64')};}
async function walk(dir,base,extensions){for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){if(entry.name.startsWith('.')||!/^[-._A-Za-z0-9]+$/.test(entry.name)||entry.isSymbolicLink())continue;const p=resolve(dir,entry.name);if(entry.isDirectory())await walk(p,base,extensions);else if(entry.isFile()&&extensions.includes(extname(entry.name).toLowerCase())){const route='/'+relative(base,p).split(sep).join('/');await add(p,route==='/index.html'?'/':route);}}}
const reactOut=resolve(root,'ui/dist');let hasReact=false;
try{hasReact=(await lstat(resolve(reactOut,'index.html'))).isFile()}catch(e){if(e.code!=='ENOENT')throw e}
// The hosted release contains only real workspace UI; simulation stays in local Node development.
if(!hasReact)throw new Error('Production React build missing: run npm --prefix ui run build before packaging. Legacy UI is local-only.');
await walk(reactOut,reactOut,Object.keys(mime));
const modules=['engine.js','intake-number-words.js','intake.js','intake-privacy.js','gemini-handler.js','intake-service.js','storage/active-capacity.js','request-policy.js','network-engine.js','onboarding.js','approval-outbox.js','donations.js','tracking.js','mission-safety.js','partial-delivery.js','pilot-safeguards.js','network-pagination.js','network-store-d1.js','storage/normalized-projection.js','storage/normalized-archive.js','storage/normalized-store-d1.js','storage/mode-aware-store.js','storage/normalized-command.js','storage/normalized-query.js','network-api.js','app-mfa.js','app-auth.js','mail-service.js','worker-runtime.js'];const code=[];
for(const name of modules){let src=await readFile(resolve(root,name),'utf8');src=src.replace(/^import[^\n]*;\s*$/gm,'').replace(/\bexport\s+(?=(?:async\s+)?function|const|let|class)/g,'');code.push('// '+name+'\n'+src);}
const {version}=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'));
const uiVersion=JSON.parse(await readFile(resolve(root,'ui/package.json'),'utf8')).version;
if(version!==uiVersion)throw new Error('Root and UI versions must agree.');
const content=code.join('\n')+'\nconst ASSETS = '+JSON.stringify(assets)+';\n';
const releaseInfo={version,buildId:createHash('sha256').update(version+'\n'+content).digest('hex')};
await mkdir(resolve(root,'dist/server'),{recursive:true});await writeFile(output,content+'export default createWorker(ASSETS,{releaseInfo:'+JSON.stringify(releaseInfo)+'});\n');
await writeFile(resolve(root,'dist/release.json'),JSON.stringify(releaseInfo,null,2)+'\n');
await cp(resolve(root,'drizzle'),resolve(root,'dist/drizzle'),{recursive:true});
console.log('Built Worker with '+Object.keys(assets).length+' static files ('+total+' raw bytes) and live database migrations; frontend='+('React')+'.');
