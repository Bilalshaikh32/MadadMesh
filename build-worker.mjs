import {readFile,readdir,mkdir,writeFile,lstat} from 'node:fs/promises';
import {resolve,relative,sep,extname} from 'node:path';import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./',import.meta.url));const output=resolve(root,'dist/server/index.js');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.gif':'image/gif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'};
const clientFiles=['index.html','app.js','engine.js','intake.js','styles.css'];const assets={};let total=0;
async function add(file,route){const buffer=await readFile(file);total+=buffer.length;if(total>2_000_000)throw new Error('Static assets exceed 2 MB raw; optimize UI imagery before deployment.');assets[route]={type:mime[extname(file).toLowerCase()],base64:buffer.toString('base64')};}
for(const f of clientFiles)await add(resolve(root,f),f==='index.html'?'/':'/'+f);
async function walk(dir){for(const entry of await readdir(dir,{withFileTypes:true})){if(entry.name.startsWith('.')||!/^[-._A-Za-z0-9]+$/.test(entry.name)||entry.isSymbolicLink())continue;const p=resolve(dir,entry.name);if(entry.isDirectory())await walk(p);else if(entry.isFile()&&['.svg','.png','.jpg','.jpeg','.webp','.avif','.gif','.ico','.woff','.woff2'].includes(extname(entry.name).toLowerCase()))await add(p,'/'+relative(root,p).split(sep).join('/'));}}
try{if((await lstat(resolve(root,'assets'))).isDirectory())await walk(resolve(root,'assets'))}catch(e){if(e.code!=='ENOENT')throw e;}
const modules=['intake.js','gemini-handler.js','intake-service.js','worker-runtime.js'];const code=[];
for(const name of modules){let src=await readFile(resolve(root,name),'utf8');src=src.replace(/^import[^\n]*;\s*$/gm,'').replace(/\bexport\s+(?=(?:async\s+)?function|const|let|class)/g,'');code.push('// '+name+'\n'+src);}
await mkdir(resolve(root,'dist/server'),{recursive:true});await writeFile(output,code.join('\n')+'\nconst ASSETS = '+JSON.stringify(assets)+';\nexport default createWorker(ASSETS);\n');
console.log(`Built Worker with ${Object.keys(assets).length} static files (${total} raw bytes).`);
