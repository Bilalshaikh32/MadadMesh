import {D1LiveStore} from '../network-store-d1.js';
import {D1NormalizedStore} from './normalized-store-d1.js';
import {networkPageResult} from '../network-pagination.js';
import {NetworkError} from '../network-engine.js';

// Used only when NETWORK_V2_ENABLED=1 and migrations are installed. A mode
// authority is checked for every read/write; legacy snapshots never become an
// alternate writable source of truth.
export class D1ModeAwareStore{
 constructor(db){this.db=db;this.legacy=new D1LiveStore(db);this.normalized=new D1NormalizedStore(db);}
 stmt(sql,...args){return this.db.prepare(sql).bind(...args)}
 async get(id){
  const mode=await this.normalized.mode(id);
  if(mode==='normalized'||mode==='rollback-frozen')return this.normalized.get(id,{allowFrozen:mode==='rollback-frozen'});
  const r=await this.legacy.get(id);return r?{...r,mode}:null;
 }
 async save(id,revision,state){
  const mode=await this.normalized.mode(id);
  if(mode==='normalized')return this.normalized.save(id,revision,state);
  if(mode!=='legacy')throw new NetworkError(503,'Workspace writes are paused for maintenance.');
  return this.legacy.save(id,revision,state);
 }
 async create(s){return this.normalized.create(s)}
 async createClaimedAdminWorkspace(s,uid,limit){return this.normalized.createClaimedAdminWorkspace(s,uid,limit)}
 async listPage({kind,uid,scope,includeAdmin=true,cursor,limit}){
  let lf,nf,la=[],na=[];
  if(kind==='public'){lf="json_extract(l.data,'$.onboarding.registrationOpen')=1";nf='w.registration_open=1';}
  else if(kind==='applications'){lf="EXISTS(SELECT 1 FROM json_each(l.data,'$.onboarding.applications') a WHERE json_extract(a.value,'$.userId')=?)";nf='EXISTS(SELECT 1 FROM applications_v2 a WHERE a.workspace_id=w.id AND a.user_id=?)';la.push(uid);na.push(uid);}
  else{
   const role=scope==='admin'?'admin':scope==='participant'||!includeAdmin?'participant':null;
   lf="EXISTS(SELECT 1 FROM json_each(l.data,'$.members') m WHERE json_extract(m.value,'$.userId')=?";nf='EXISTS(SELECT 1 FROM members_v2 m WHERE m.workspace_id=w.id AND m.user_id=? AND m.revoked_at IS NULL';la.push(uid);na.push(uid);
   if(role==='admin'){lf+=" AND json_extract(m.value,'$.role')='admin'";nf+=" AND m.role='admin'";}
   else if(role==='participant'){lf+=" AND json_extract(m.value,'$.role')<>'admin'";nf+=" AND m.role<>'admin'";}
   lf+=')';nf+=')';
  }
  const sql="SELECT * FROM (SELECT l.id,l.created_at FROM live_workspaces l LEFT JOIN workspace_migration_v2 f ON l.id=f.workspace_id WHERE COALESCE(f.mode,'legacy') IN ('legacy','frozen') AND "+lf+" UNION ALL SELECT w.id,w.created_at FROM workspaces_v2 w JOIN workspace_migration_v2 f ON f.workspace_id=w.id WHERE f.mode IN ('normalized','rollback-frozen') AND "+nf+")";
  const args=[...la,...na];let tail='';
  if(cursor){tail=' WHERE (created_at<? OR (created_at=? AND id<?))';args.push(cursor.createdAt,cursor.createdAt,cursor.id);}
  const result=await this.stmt(sql+tail+' ORDER BY created_at DESC,id DESC LIMIT ?',...args,limit+1).all();
  const rows=[];for(const r of result.results||[]){const row=await this.get(r.id);if(row)rows.push({id:r.id,createdAt:r.created_at,...row});}
  return networkPageResult(rows,limit);
 }
 async list(uid){return (await this.listPage({kind:'member',uid,limit:50})).rows}
 async listPublic(){return (await this.listPage({kind:'public',limit:50})).rows}
 async listApplications(uid){return (await this.listPage({kind:'applications',uid,limit:50})).rows}
 async smoke(){return this.legacy.smoke()}
 async pruneExpiredLocations(){
  // Legacy maintenance must skip the migrated/frozen projections, or a DB
  // fence would correctly reject its write. Only normalized maintenance
  // runs here; legacy eligible rows can be serviced by its mode-filtered path.
  const a=await this.legacy.pruneExpiredLocations({excludeV2:true}),b=await this.normalized.pruneExpiredLocations();
  return Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b)])].map(k=>[k,(a[k]||0)+(b[k]||0)]));
 }
 async runMaintenance(){return this.legacy.runMaintenance.call(this)}
 async maintenanceHealth(){return this.legacy.maintenanceHealth()}
}
