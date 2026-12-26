// Local development persistence only. Production uses D1 CAS.
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {trackPrune} from './tracking.js';
import {donationPrune} from './donations.js';
import {liveSweepSla} from './network-engine.js';
import {networkPageResult} from './network-pagination.js';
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
 async listPage({kind,uid,scope,includeAdmin=true,cursor,limit}){return this.run(async()=>{
  const items=Object.values(await this.read()).filter(({state:s})=>{
   if(kind==='public')return s.onboarding?.registrationOpen===true;
   if(kind==='applications')return (s.onboarding?.applications||[]).some(a=>a.userId===uid);
   return s.members.some(m=>m.userId===uid&&(scope==='admin'?m.role==='admin':scope==='participant'||!includeAdmin?m.role!=='admin':true));
  }).map(r=>({id:r.state.id,createdAt:r.state.createdAt,...r}))
  .filter(r=>!cursor||r.createdAt<cursor.createdAt||(r.createdAt===cursor.createdAt&&r.id<cursor.id))
  .sort((a,b)=>a.createdAt<b.createdAt?1:a.createdAt>b.createdAt?-1:a.id<b.id?1:a.id>b.id?-1:0);
  return structuredClone(networkPageResult(items,limit));
 })}
 async save(id,expected,state){trackPrune(state);donationPrune(state);return this.run(async()=>{const records=await this.read();if(records[id]?.revision!==expected)return false;records[id]={revision:expected+1,state};await this.write(records);return true})}
 async pruneExpiredLocations(){return this.run(async()=>{
  const records=await this.read();let checked=0,updated=0,locationsRemoved=0,donationsRemoved=0,reservationsExpired=0,offersExpired=0,rematched=0;
  const now=Date.now();
  for(const row of Object.values(records)){
   if(checked>=50)break;
   const s=row.state,locations=(s.missions||[]).filter(m=>m.tracking).length,donations=(s.donationIntents||[]).length;
   trackPrune(s,now);donationPrune(s,now);const sla=liveSweepSla(s,now);
   const removed=locations-(s.missions||[]).filter(m=>m.tracking).length,deleted=donations-(s.donationIntents||[]).length;
   if(!removed&&!deleted&&!sla.reservationsExpired&&!sla.offersExpired)continue;
   checked++;updated++;row.revision++;locationsRemoved+=removed;donationsRemoved+=deleted;reservationsExpired+=sla.reservationsExpired;offersExpired+=sla.offersExpired;rematched+=sla.rematched;
  }
  if(updated)await this.write(records);
  return {checked,updated,locationsRemoved,donationsRemoved,conflicts:0,reservationsExpired,offersExpired,rematched};
 })}
}
