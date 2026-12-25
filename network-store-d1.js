// D1 CAS persistence: one immutable revision per successfully committed action.
// The schema must be migrated before serving traffic; no runtime CREATE TABLE.
import {trackPrune} from './tracking.js';
import {donationPrune} from './donations.js';
export class D1LiveStore{
 constructor(db){if(!db)throw new Error('D1 binding missing');this.db=db}
 async create(s){const stamp=new Date().toISOString();await this.db.prepare('INSERT INTO live_workspaces (id, revision, data, created_at, updated_at) VALUES (?, 0, ?, ?, ?)').bind(s.id,JSON.stringify(s),stamp,stamp).run();return {revision:0,state:s}}
 async get(id){const row=await this.db.prepare('SELECT revision, data FROM live_workspaces WHERE id = ?').bind(id).first();return row?{revision:row.revision,state:JSON.parse(row.data)}:null}
 async list(uid){const out=await this.db.prepare("SELECT revision, data FROM live_workspaces WHERE EXISTS (SELECT 1 FROM json_each(live_workspaces.data, '$.members') AS m WHERE json_extract(m.value, '$.userId') = ?) ORDER BY updated_at DESC LIMIT 50").bind(uid).all();return (out.results||[]).map(r=>({revision:r.revision,state:JSON.parse(r.data)}))}
 async listApplications(uid){const out=await this.db.prepare("SELECT revision, data FROM live_workspaces WHERE EXISTS (SELECT 1 FROM json_each(live_workspaces.data, '$.onboarding.applications') AS a WHERE json_extract(a.value, '$.userId') = ?) ORDER BY updated_at DESC LIMIT 50").bind(uid).all();return (out.results||[]).map(r=>({revision:r.revision,state:JSON.parse(r.data)}))}
 async listPublic(){const out=await this.db.prepare("SELECT revision, data FROM live_workspaces WHERE json_extract(data, '$.onboarding.registrationOpen') = 1 ORDER BY updated_at DESC LIMIT 50").bind().all();return (out.results||[]).map(r=>({revision:r.revision,state:JSON.parse(r.data)}))}
 // Claim and quota enforcement share one D1 transaction. Never check a
 // paginated workspace list and then insert in a separate write.
 async createClaimedAdminWorkspace(s,uid,limit=3){
  const stamp=new Date().toISOString();
  const countSql="(SELECT COUNT(*) FROM live_workspaces WHERE EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.members') m WHERE json_extract(m.value,'$.userId')=? AND json_extract(m.value,'$.role')='admin'))";
  const result=await this.db.batch([
   this.db.prepare('INSERT OR IGNORE INTO app_admin_setup_claim(slot,account_id,claimed_at) SELECT 1,?,? WHERE '+countSql+' < ?').bind(uid,stamp,uid,limit),
   this.db.prepare('INSERT INTO live_workspaces(id,revision,data,created_at,updated_at) SELECT ?,0,?,?,? WHERE EXISTS (SELECT 1 FROM app_admin_setup_claim WHERE slot=1 AND account_id=?) AND '+countSql+' < ?').bind(s.id,JSON.stringify(s),stamp,stamp,uid,uid,limit)
  ]);
  if(result[1]?.meta?.changes===1)return {created:true,revision:0,state:s};
  const row=await this.db.prepare('SELECT account_id FROM app_admin_setup_claim WHERE slot=1').bind().first();
  return {created:false,reason:row?.account_id===uid?'quota':'claim'};
 }
 async claimAdmin(uid){await this.db.prepare('INSERT OR IGNORE INTO app_admin_setup_claim(slot,account_id,claimed_at) VALUES(1,?,?)').bind(uid,new Date().toISOString()).run();const row=await this.db.prepare('SELECT account_id FROM app_admin_setup_claim WHERE slot=1').bind().first();return row?.account_id===uid}
 async save(id,expected,s){trackPrune(s);donationPrune(s);const r=await this.db.prepare('UPDATE live_workspaces SET revision = revision + 1, data = ?, updated_at = ? WHERE id = ? AND revision = ?').bind(JSON.stringify(s),new Date().toISOString(),id,expected).run();return r.meta?.changes===1}
 // Bounded, authenticated maintenance. Removes expired donor records (including
 // contact) and invalid/expired GPS from dormant workspaces without reading
 // private payloads outside this storage layer or altering fulfillment history.
 async pruneExpiredLocations(){
  const rows=await this.db.prepare("SELECT id,revision,data FROM live_workspaces WHERE EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.missions') m WHERE json_type(m.value,'$.tracking')='object' AND (julianday(json_extract(m.value,'$.tracking.capturedAt')) IS NULL OR julianday(json_extract(m.value,'$.tracking.receivedAt')) IS NULL OR julianday(json_extract(m.value,'$.tracking.capturedAt')) <= julianday('now','-90 seconds') OR julianday(json_extract(m.value,'$.tracking.receivedAt')) <= julianday('now','-90 seconds') OR julianday(json_extract(m.value,'$.tracking.receivedAt')) > julianday('now') OR COALESCE(json_extract(m.value,'$.status'),'') NOT IN ('accepted','picked-up') OR json_extract(m.value,'$.incident.status')='open')) OR EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.donationIntents') d WHERE julianday(json_extract(d.value,'$.createdAt')) IS NULL OR julianday(json_extract(d.value,'$.createdAt')) <= julianday('now','-30 days')) ORDER BY updated_at ASC LIMIT 50").bind().all();
  let updated=0,locationsRemoved=0,donationsRemoved=0,conflicts=0;
  const now=Date.now();
  for(const row of rows.results||[]){
   const state=JSON.parse(row.data),locations=(state.missions||[]).filter(m=>m.tracking).length,donations=(state.donationIntents||[]).length;
   trackPrune(state,now);donationPrune(state,now);
   const cleared=locations-(state.missions||[]).filter(m=>m.tracking).length,deleted=donations-(state.donationIntents||[]).length;
   if(!cleared&&!deleted)continue;
   if(await this.save(row.id,row.revision,state)){updated++;locationsRemoved+=cleared;donationsRemoved+=deleted}else conflicts++;
  }
  return {checked:(rows.results||[]).length,updated,locationsRemoved,donationsRemoved,conflicts};
 }
 async smoke(){const id='check-'+crypto.randomUUID();try{await this.db.prepare('INSERT INTO live_smoke_checks (id,revision) VALUES (?,0)').bind(id).run();const first=await this.db.prepare('UPDATE live_smoke_checks SET revision = revision + 1 WHERE id = ? AND revision = 0').bind(id).run();const conflict=await this.db.prepare('UPDATE live_smoke_checks SET revision = revision + 1 WHERE id = ? AND revision = 0').bind(id).run();const row=await this.db.prepare('SELECT revision FROM live_smoke_checks WHERE id = ?').bind(id).first();return {pass:first.meta?.changes===1&&conflict.meta?.changes===0&&row?.revision===1,conflictRejected:conflict.meta?.changes===0,revision:row?.revision??null}}finally{await this.db.prepare('DELETE FROM live_smoke_checks WHERE id = ?').bind(id).run()}}
}
