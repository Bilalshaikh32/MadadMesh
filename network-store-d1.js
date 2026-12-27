// D1 CAS persistence: one immutable revision per successfully committed action.
// The schema must be migrated before serving traffic; no runtime CREATE TABLE.
import {trackPrune} from './tracking.js';
import {donationPrune} from './donations.js';
import {liveSweepSla} from './network-engine.js';
import {networkPageResult} from './network-pagination.js';
export class D1LiveStore{
 constructor(db){if(!db)throw new Error('D1 binding missing');this.db=db}
 async create(s){const stamp=new Date().toISOString();await this.db.prepare('INSERT INTO live_workspaces (id, revision, data, created_at, updated_at) VALUES (?, 0, ?, ?, ?)').bind(s.id,JSON.stringify(s),stamp,stamp).run();return {revision:0,state:s}}
 async get(id){const row=await this.db.prepare('SELECT revision, data FROM live_workspaces WHERE id = ?').bind(id).first();return row?{revision:row.revision,state:JSON.parse(row.data)}:null}
 async list(uid){const out=await this.db.prepare("SELECT revision, data FROM live_workspaces WHERE EXISTS (SELECT 1 FROM json_each(live_workspaces.data, '$.members') AS m WHERE json_extract(m.value, '$.userId') = ?) ORDER BY updated_at DESC LIMIT 50").bind(uid).all();return (out.results||[]).map(r=>({revision:r.revision,state:JSON.parse(r.data)}))}
 async listApplications(uid){const out=await this.db.prepare("SELECT revision, data FROM live_workspaces WHERE EXISTS (SELECT 1 FROM json_each(live_workspaces.data, '$.onboarding.applications') AS a WHERE json_extract(a.value, '$.userId') = ?) ORDER BY updated_at DESC LIMIT 50").bind(uid).all();return (out.results||[]).map(r=>({revision:r.revision,state:JSON.parse(r.data)}))}
 async listPublic(){const out=await this.db.prepare("SELECT revision, data FROM live_workspaces WHERE json_extract(data, '$.onboarding.registrationOpen') = 1 ORDER BY updated_at DESC LIMIT 50").bind().all();return (out.results||[]).map(r=>({revision:r.revision,state:JSON.parse(r.data)}))}
 // Scope and role filter are applied BEFORE pagination. No hidden
 // workspaces enter page cursors; creation timestamps are immutable.
 async listPage({kind,uid,scope,includeAdmin=true,cursor,limit}){
  const args=[];let filter;
  if(kind==='public')filter="json_extract(data,'$.onboarding.registrationOpen')=1";
  else if(kind==='applications'){filter="EXISTS (SELECT 1 FROM json_each(data,'$.onboarding.applications') a WHERE json_extract(a.value,'$.userId')=?)";args.push(uid);}
  else{
   filter="EXISTS (SELECT 1 FROM json_each(data,'$.members') m WHERE json_extract(m.value,'$.userId')=?";
   args.push(uid);
   if(scope==='admin')filter+=" AND json_extract(m.value,'$.role')='admin'";
   else if(scope==='participant'||!includeAdmin)filter+=" AND json_extract(m.value,'$.role')<>'admin'";
   filter+=')';
  }
  if(cursor){filter+=" AND (created_at<? OR (created_at=? AND id<?))";args.push(cursor.createdAt,cursor.createdAt,cursor.id);}
  const result=await this.db.prepare('SELECT id,created_at,revision,data FROM live_workspaces WHERE '+filter+' ORDER BY created_at DESC,id DESC LIMIT ?').bind(...args,limit+1).all();
  return networkPageResult((result.results||[]).map(r=>({id:r.id,createdAt:r.created_at,revision:r.revision,state:JSON.parse(r.data)})),limit);
 }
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
 async pruneExpiredLocations({excludeV2=false}={}){
  const rows=await this.db.prepare("SELECT id,revision,data FROM live_workspaces WHERE (EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.missions') m WHERE json_type(m.value,'$.tracking')='object' AND (julianday(json_extract(m.value,'$.tracking.capturedAt')) IS NULL OR julianday(json_extract(m.value,'$.tracking.receivedAt')) IS NULL OR julianday(json_extract(m.value,'$.tracking.capturedAt')) <= julianday('now','-90 seconds') OR julianday(json_extract(m.value,'$.tracking.receivedAt')) <= julianday('now','-90 seconds') OR julianday(json_extract(m.value,'$.tracking.receivedAt')) > julianday('now') OR COALESCE(json_extract(m.value,'$.status'),'') NOT IN ('accepted','picked-up') OR json_extract(m.value,'$.incident.status')='open')) OR EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.donationIntents') d WHERE julianday(json_extract(d.value,'$.createdAt')) IS NULL OR julianday(json_extract(d.value,'$.createdAt')) <= julianday('now','-30 days')) OR EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.allocations') a WHERE json_extract(a.value,'$.status')='reserved' AND julianday(json_extract(a.value,'$.respondBy')) <= julianday('now') AND json_extract(a.value,'$.custodyDebitedAt') IS NULL AND EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.requests') r WHERE json_extract(r.value,'$.id')=json_extract(a.value,'$.requestId') AND json_extract(r.value,'$.status')='open') AND NOT EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.missions') m WHERE json_extract(m.value,'$.requestId')=json_extract(a.value,'$.requestId') AND COALESCE(json_extract(m.value,'$.status'),'') NOT IN ('cancelled','delivered','partially-delivered'))) OR EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.missions') m WHERE json_extract(m.value,'$.status')='offered' AND julianday(json_extract(m.value,'$.respondBy')) <= julianday('now') AND json_extract(m.value,'$.handoffRequired')=1 AND json_extract(m.value,'$.acceptedAt') IS NULL AND json_extract(m.value,'$.pickedUpAt') IS NULL AND json_extract(m.value,'$.deliveredAt') IS NULL AND json_extract(m.value,'$.incident') IS NULL AND NOT EXISTS (SELECT 1 FROM json_each(m.value,'$.providerHandoffs')) AND json_array_length(m.value,'$.allocationIds')>0 AND NOT EXISTS (SELECT 1 FROM json_each(m.value,'$.allocationIds') i WHERE NOT EXISTS (SELECT 1 FROM json_each(live_workspaces.data,'$.allocations') a WHERE json_extract(a.value,'$.id')=i.value AND json_extract(a.value,'$.status')='accepted' AND json_extract(a.value,'$.custodyDebitedAt') IS NULL))))"+(excludeV2?" AND NOT EXISTS(SELECT 1 FROM workspace_migration_v2 f WHERE f.workspace_id=live_workspaces.id AND f.mode<>'legacy')":"")+" ORDER BY updated_at ASC LIMIT 50").bind().all();
  let updated=0,locationsRemoved=0,donationsRemoved=0,conflicts=0,reservationsExpired=0,offersExpired=0,rematched=0;
  const now=Date.now();
  for(const row of rows.results||[]){
   const state=JSON.parse(row.data),locations=(state.missions||[]).filter(m=>m.tracking).length,donations=(state.donationIntents||[]).length;
   trackPrune(state,now);donationPrune(state,now);const sla=liveSweepSla(state,now);
   const cleared=locations-(state.missions||[]).filter(m=>m.tracking).length,deleted=donations-(state.donationIntents||[]).length;
   if(!cleared&&!deleted&&!sla.reservationsExpired&&!sla.offersExpired)continue;
   if(await this.save(row.id,row.revision,state)){updated++;locationsRemoved+=cleared;donationsRemoved+=deleted;reservationsExpired+=sla.reservationsExpired;offersExpired+=sla.offersExpired;rematched+=sla.rematched}else conflicts++;
  }
  return {checked:(rows.results||[]).length,updated,locationsRemoved,donationsRemoved,conflicts,reservationsExpired,offersExpired,rematched};
 }
 // Health is aggregate-only; failure to write health must not prevent
 // time-sensitive expiry/retention. Log a generic failure in that case.
 async runMaintenance(){
  const attempt=crypto.randomUUID(),started=new Date().toISOString();let telemetry=true;
  try{await this.db.prepare("INSERT INTO app_maintenance_health(slot,attempt_id,started_at,status) VALUES(1,?,?,'running') ON CONFLICT(slot) DO UPDATE SET attempt_id=excluded.attempt_id,started_at=excluded.started_at,status='running'").bind(attempt,started).run()}catch{telemetry=false;console.warn('madadmesh_maintenance_health_unavailable')}
  try{
   const counts=await this.pruneExpiredLocations();
   if(telemetry){
    try{await this.db.prepare('UPDATE app_maintenance_health SET completed_at=?,status=?,counts=? WHERE slot=1 AND attempt_id=?').bind(new Date().toISOString(),counts.conflicts?'partial':'ok',JSON.stringify(counts),attempt).run()}catch{console.warn('madadmesh_maintenance_health_unavailable')}
   }
   return counts;
  }catch(error){
   if(telemetry)await this.db.prepare("UPDATE app_maintenance_health SET status='failed' WHERE slot=1 AND attempt_id=?").bind(attempt).run().catch(()=>{});
   throw error;
  }
 }
 async maintenanceHealth(){
  const row=await this.db.prepare('SELECT started_at,completed_at,status,counts FROM app_maintenance_health WHERE slot=1').bind().first();
  const last=row?.completed_at||null,age=last?Date.now()-Date.parse(last):Infinity;
  return {status:row?.status||'never-run',lastStartedAt:row?.started_at||null,lastCompletedAt:last,stale:!Number.isFinite(age)||age<0||age>180000,...(row?.counts?{counts:JSON.parse(row.counts)}:{})};
 }
 async smoke(){const id='check-'+crypto.randomUUID();try{await this.db.prepare('INSERT INTO live_smoke_checks (id,revision) VALUES (?,0)').bind(id).run();const first=await this.db.prepare('UPDATE live_smoke_checks SET revision = revision + 1 WHERE id = ? AND revision = 0').bind(id).run();const conflict=await this.db.prepare('UPDATE live_smoke_checks SET revision = revision + 1 WHERE id = ? AND revision = 0').bind(id).run();const row=await this.db.prepare('SELECT revision FROM live_smoke_checks WHERE id = ?').bind(id).first();return {pass:first.meta?.changes===1&&conflict.meta?.changes===0&&row?.revision===1,conflictRejected:conflict.meta?.changes===0,revision:row?.revision??null}}finally{await this.db.prepare('DELETE FROM live_smoke_checks WHERE id = ?').bind(id).run()}}
}
