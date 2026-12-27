import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,cp,readFile,writeFile,mkdir,readdir,rm,symlink} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {ZONES,distance} from '../geography.js';
import {ZONES as legacyZones,distance as legacyDistance} from '../engine.js';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
test('shared geography keeps every legacy zone and approximate distance',()=>{
 assert.deepEqual(ZONES,['Lyari','Saddar','Gulshan','Korangi','North Nazimabad','Orangi']);
 assert.deepEqual(ZONES,legacyZones);
 for(const a of ZONES)for(const b of ZONES)assert.equal(distance(a,b),legacyDistance(a,b));
 assert.equal(distance('Lyari','Saddar'),Math.hypot(0,(67.01-67.03)*101));
 assert.equal(distance('unknown','Lyari'),999);
});
test('real bundler resolves legal multiline, aliases, new dependencies and scoped names; preserves assets, fingerprint and SQL',async()=>{
 // Place fixture below repository so the pinned direct esbuild dependency resolves.
 const dir=await mkdtemp(join(root,'.worker-stage-test-'));
 try{
  for(const name of (await readdir(root)).filter(n=>n.endsWith('.js')||n==='build-worker.mjs'||n==='package.json'))await cp(join(root,name),join(dir,name));
  for(const folder of ['storage','drizzle'])await cp(join(root,folder),join(dir,folder),{recursive:true});
  await mkdir(join(dir,'ui','dist','assets'),{recursive:true});
  await cp(join(root,'ui/package.json'),join(dir,'ui/package.json'));
  const page=join(dir,'ui/dist/index.html');
  await writeFile(page,'<!doctype html><div id="root">fixture</div>');
  await writeFile(join(dir,'ui/dist/assets/test.js'),'export const test=1;');
  // Valid ESM refactor of an existing import + new graph imports with same private names.
  const workerFile=join(dir,'worker-runtime.js');
  const src=await readFile(workerFile,'utf8');
  const before="import {MAX_INTAKE_BYTES,MAX_RESTRICTED_INTAKE_BYTES,intakeStatus,validateIntakeRequest,resolveIntake} from './intake-service.js';";
  assert.ok(src.includes(before));
  await writeFile(join(dir,'phase5-a.js'),'const local=1; export const value=local;');
  await writeFile(join(dir,'phase5-b.js'),'const local=2; export const value=local;');
  await writeFile(workerFile,src.replace(before,"import {\n MAX_INTAKE_BYTES, MAX_RESTRICTED_INTAKE_BYTES,\n intakeStatus, validateIntakeRequest, resolveIntake\n} from './intake-service.js';")+
   "\nimport {value as one} from './phase5-a.js';\nimport {value as two} from './phase5-b.js';\nif(one+two!==3)throw Error('module scope not preserved');\n");
  const invoke=()=>spawnSync(process.execPath,[join(dir,'build-worker.mjs')],{cwd:dir,encoding:'utf8'});
  const compiled=()=>readFile(join(dir,'dist/server/index.js'),'utf8');
  const release=async()=>JSON.parse(await readFile(join(dir,'dist/release.json'),'utf8'));
  const successful=()=>{const r=invoke();assert.equal(r.status,0,r.stderr)};
  successful();
  const initial=await release(),first=await compiled();
  const {default:worker}=await import(pathToFileURL(join(dir,'dist/server/index.js')));
  const request=path=>worker.fetch(new Request('https://fixture.invalid'+path),{});
  assert.deepEqual(await (await request('/api/release')).json(),initial);
  assert.equal((await request('/login')).status,200);
  assert.equal((await request('/assets/test.js')).status,200);
  assert.equal((await request('/app.js')).status,404);
  assert.equal((await request('/.env')).status,404);
  assert.ok(!first.includes('Lyari Community Pantry'),'production graph must exclude simulation seed');
  for(const name of await readdir(join(dir,'drizzle')))assert.deepEqual(await readFile(join(dir,'drizzle',name)),await readFile(join(dir,'dist/drizzle',name)));
  successful();assert.deepEqual(await release(),initial);assert.equal(await compiled(),first);
  await writeFile(page,'<!doctype html><div id="root">changed fixture</div>');
  successful();const changed=await release();assert.notEqual(changed.buildId,initial.buildId);
  await writeFile(join(dir,'ui/dist/assets/over-limit.js'),'x'.repeat(2_000_001));
  const oversize=invoke();assert.notEqual(oversize.status,0);assert.match(oversize.stderr,/Static assets exceed 2 MB raw/);
  assert.deepEqual(await release(),changed,'failed build cannot replace last complete artifact');
 }finally{await rm(dir,{recursive:true,force:true})}
});
