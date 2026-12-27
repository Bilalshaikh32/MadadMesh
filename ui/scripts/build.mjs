// Build the actual production React artifact even when invoked from a
// development shell. Inherited NODE_ENV=development embeds debug React,
// inflating the bundle beyond the Worker's static asset budget.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const env={...process.env,NODE_ENV:'production'};
for(const [binary,args] of [['typescript/bin/tsc',['--noEmit']],['vite/bin/vite.js',['build','--mode','production']]]){
 const script=fileURLToPath(new URL('../node_modules/'+binary,import.meta.url));
 const result=spawnSync(process.execPath,[script,...args],{cwd,env,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status??1);
}
