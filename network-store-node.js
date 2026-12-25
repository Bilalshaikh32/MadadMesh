// Local development persistence only. Production uses D1 CAS.
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {trackPrune} from './tracking.js';
export class FileLiveStore{
 constructor(file=resolve('.data/live-network.json')){this.file=file;this.queue=Promise.resolve()}
 async read(){try{return JSON.parse(await readFile(this.file,'utf8'))}catch(e){if(e.code==='ENOENT')return {};throw e}}
 async write(data){await mkdir(dirname(this.file),{recursive:true,mode:0o700});const temp=this.file+'.tmp-'+crypto.randomUUID();await writeFile(temp,JSON.stringify(data),{mode:0o600});await rename(temp,this.file)}
 run(fn){const result=this.queue.then(fn);this.queue=result.catch(()=>{});return result}
 async create(state){return this.run(async()=>{const records=await this.read();if(records[state.id])throw new Error('Duplicate workspace');records[state.id]={revision:0,state};await this.write(records);return structuredClone(records[state.id])})}
 async get(id){return this.run(async()=>{const r=(await this.read())[id];return r?structuredClone(r):null})}
 async list(uid){return this.run(async()=>Object.values(await this.read()).filter(r=>r.state.members.some(m=>m.userId===uid)).slice(0,50).map(r=>structuredClone(r)))}
 async listApplications(uid){return this.run(async()=>Object.values(await this.read()).filter(r=>(r.state.onboarding?.applications||[]).some(a=>a.userId===uid)).slice(0,50).map(r=>structuredClone(r)))}
 async listPublic(){return this.run(async()=>Object.values(await this.read()).filter(r=>r.state.onboarding?.registrationOpen===true).slice(0,50).map(r=>structuredClone(r)))}
 async save(id,expected,state){trackPrune(state);return this.run(async()=>{const records=await this.read();if(records[id]?.revision!==expected)return false;records[id]={revision:expected+1,state};await this.write(records);return true})}
}
