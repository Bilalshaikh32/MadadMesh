import {n2MarkClosures,n2ArchiveEligible} from './normalized-archive.js';
import {N2_TABLES,n2Project,n2Hydrate,n2Stable,n2Key} from './normalized-projection.js';
import {LIVE_CATEGORIES,NetworkError} from '../network-engine.js';
import {trackPrune} from '../tracking.js';
import {donationPrune} from '../donations.js';
import {liveSweepSla} from '../network-engine.js';
import {networkPageResult} from '../network-pagination.js';

// Scope epochs fence predicate reads (including new rows/phantoms). They do not
// gate unrelated work. The legacy-compatible general path uses a conservative
// server-side sequence guard until a narrower dependency set is proven.
const n2Now=()=>new Date().toISOString();
const n2Table=t=>{if(!N2_TABLES.includes(t))throw Error('Invalid normalized table');return t+'_v2'};
const n2Epoch=(...x)=>n2Key(...x);
const n2Scope=(...x)=>n2Epoch(...x);
const n2Rows=r=>(r?.results||[]);
const n2Conflict=e=>/CHECK constraint failed.*ok\s*=\s*1|transaction_guard_v2.*CHECK|UNIQUE constraint failed|workspace migration write fence/i.test(String(e?.message||e));
const n2Enc=new TextEncoder();
export async function n2Digest(secret,value){
 const key=await crypto.subtle.importKey('raw',n2Enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,n2Enc.encode(n2Stable(value)))),b=>b.toString(16).padStart(2,'0')).join('');
}
const n2KnownScopes=(table,row)=>{
 if(!row)return [];const x=row.payload||{},id=row.id;
 const scopes=[];
 const allCategories=()=>LIVE_CATEGORIES.map(c=>n2Scope('category',c));
 if(table==='members'){scopes.push(n2Scope('member',x.userId),n2Scope('members'));if(x.role==='provider'&&x.entityId)scopes.push(n2Scope('provider',x.entityId),...allCategories());if(x.role==='rider'&&x.entityId)scopes.push(n2Scope('rider',x.entityId));}
 if(table==='provider_verifications')scopes.push(n2Scope('provider',x.providerId),...allCategories());
 if(['mission_handoffs','mission_assignments','mission_incidents'].includes(table))scopes.push(n2Scope('mission',x.missionId),n2Scope('request',x.requestId));
 if(table==='receipt_challenges')scopes.push(n2Scope('mission',x.missionId));
 if(table==='intake_recoveries')scopes.push(n2Scope('intake',x.intakeId));
 if(table==='providers')scopes.push(n2Scope('provider',id),n2Scope('providers'),...allCategories());
 if(table==='riders')scopes.push(n2Scope('rider',id),n2Scope('riders'));
 if(table==='stock_levels')scopes.push(n2Scope('stock',x.providerId,x.category),n2Scope('category',x.category));
 if(table==='requests')scopes.push(n2Scope('request',id),n2Scope('requests'),n2Scope('recipient',x.requesterId||x.assistedIntakeId),n2Scope('category',x.category));
 if(table==='allocations')scopes.push(n2Scope('request',x.requestId),n2Scope('stock',x.providerId,x.category),n2Scope('category',x.category),n2Scope('delivery-quantity',x.requestId));
 if(table==='missions')scopes.push(n2Scope('mission',id),n2Scope('request',x.requestId),n2Scope('rider',x.riderId));
 if(table==='pledges')scopes.push(n2Scope('mission',x.missionId),n2Scope('pledges'));
 if(table==='hubs')scopes.push(n2Scope('hub',id));
 if(table==='intakes')scopes.push(n2Scope('intakes'),n2Scope('intake',id));
 return scopes;
};
function n2Change(before,after){
 const changes=[];
 for(const table of N2_TABLES){
  const a=before.records[table],b=after.records[table];
  for(const [id,row] of b){
   const previous=a.get(id);
   if(!previous||n2Stable(previous.payload)!==n2Stable(row.payload))changes.push({table,id,previous,row});
  }
  for(const [id,previous] of a)if(!b.has(id)){
   // Old history cap is a projection/UI bound, not a deletion instruction.
   if(table==='audit_events')continue;
   if(table==='members'){
    if(previous.payload.revokedAt)continue;
    changes.push({table,id,previous,row:{...previous,payload:{...previous.payload,revokedAt:n2Now()}}});
   }else changes.push({table,id,previous,row:null});
  }
 }
 return changes;
}
export function n2ScopedDependencies(row,identity,action,payload){
 const member=row.state.members.find(m=>m.userId===identity);
 const scope=[n2Scope('config'),n2Scope('member',identity)];
 if(action==='stock.set'){
  scope.push(n2Scope('provider',payload.providerId),n2Scope('stock',payload.providerId,payload.category));
  // A stock shortage may inspect the active mission of a committed request.
  for(const a of row.state.allocations.filter(a=>a.providerId===payload.providerId&&a.category===payload.category&&['reserved','accepted'].includes(a.status)))scope.push(n2Scope('request',a.requestId));
  return [...new Set(scope)];
 }
 if(action==='rider.availability'){scope.push(n2Scope('rider',member?.entityId));return scope;}
 if(action==='provider.create')return [...scope,n2Scope('providers')];
 if(action==='rider.create')return [...scope,n2Scope('riders')];
 const guardRecipient=request=>{
  scope.push(n2Scope('recipient',request.requesterId||request.assistedIntakeId));
  for(const r of row.state.requests.filter(r=>r.requesterId===request.requesterId&&(!request.guestAssisted||r.assistedIntakeId===request.assistedIntakeId)&&!['cancelled','delivered'].includes(r.status)))scope.push(n2Scope('request',r.id));
 };
 const guardRequest=request=>{if(request){scope.push(n2Scope('request',request.id));if(request.hubId)scope.push(n2Scope('hub',request.hubId));if(request.assistedIntakeId)scope.push(n2Scope('intake',request.assistedIntakeId));}};
 if(action==='request.create'){
  scope.push(n2Scope('requests'));guardRecipient({requesterId:identity});if(payload.hubId)scope.push(n2Scope('hub',payload.hubId));return [...new Set(scope)];
 }
 if(['request.match','request.cancel'].includes(action)){
  const request=row.state.requests.find(r=>r.id===payload.requestId);
  guardRequest(request);if(action==='request.match'&&request){scope.push(n2Scope('category',request.category));guardRecipient(request);}
  return [...new Set(scope)];
 }
 if(action==='allocation.decide'){
  const a=row.state.allocations.find(a=>a.id===payload.allocationId),request=row.state.requests.find(r=>r.id===a?.requestId);
  guardRequest(request);if(a)scope.push(n2Scope('category',a.category),n2Scope('stock',a.providerId,a.category));
  return [...new Set(scope)];
 }
 if(action==='sponsor.pledge'||action==='sponsor.cancelPledge'){
  const missionId=payload.missionId||row.state.pledges.find(p=>p.id===payload.pledgeId)?.missionId;
  return [...scope,n2Scope('mission',missionId),n2Scope('pledges')];
 }
 return null; // complex custody/identity paths retain conservative server snapshot guard + bounded retry
}

export class D1NormalizedStore{
 constructor(db){this.db=db}
 stmt(sql,...args){return this.db.prepare(sql).bind(...args)}
 async mode(id){return (await this.stmt('SELECT mode FROM workspace_migration_v2 WHERE workspace_id=?',id).first())?.mode||'legacy'}
 guard(statements,token,sql,args=[]){
  statements.push(this.stmt('INSERT INTO transaction_guard_v2(id,ok) SELECT ?, CASE WHEN ('+sql+') THEN 1 ELSE 0 END',token+':'+statements.length,...args));
 }
 async get(id,{allowFrozen=false}={}){
  // One batch gives a consistent per-record version snapshot on the primary.
  const result=await this.db.batch([
   this.stmt('SELECT w.*, f.mode FROM workspaces_v2 w JOIN workspace_migration_v2 f ON f.workspace_id=w.id WHERE w.id=?',id),
   this.stmt('SELECT scope,version FROM workspace_v2_epochs WHERE workspace_id=?',id),
   ...N2_TABLES.map(t=>this.stmt('SELECT id,version,sort_order,payload FROM '+n2Table(t)+' WHERE workspace_id=? ORDER BY sort_order,id',id))
  ]);
  const meta=n2Rows(result[0])[0];
  if(!meta||(!allowFrozen&&meta.mode!=='normalized'))return null;
  const records={};
  for(const [i,t] of N2_TABLES.entries())records[t]=new Map(n2Rows(result[i+2]).map(r=>[r.id,{...r,payload:JSON.parse(r.payload)}]));
  const projection={meta:JSON.parse(meta.payload),records};
  return {revision:meta.revision,configVersion:meta.version,mode:meta.mode,projection,epochs:new Map(n2Rows(result[1]).map(r=>[r.scope,r.version])),state:n2Hydrate(projection.meta,records)};
 }
 async receipt(id,identity,commandId){return this.stmt('SELECT action,payload_proof,result FROM command_receipts_v2 WHERE workspace_id=? AND actor_id=? AND command_id=?',id,identity,commandId).first();}
 // New normalized workspaces are explicitly created on the separate v2 route.
 // Existing production workspace creation is not redirected automatically.
 async create(s,{claim}={}){
  const safe=structuredClone(s);for(const m of safe.missions||[]){delete m.tracking;delete m.trackingLastAt;delete m._n2Tracking;}
  const p=n2Project(safe),stamp=n2Now(),args=[];
  const token=crypto.randomUUID();
  if(claim){
   const countSql="(SELECT COUNT(*) FROM (SELECT l.id FROM live_workspaces l LEFT JOIN workspace_migration_v2 f ON f.workspace_id=l.id WHERE COALESCE(f.mode,'legacy') IN ('legacy','frozen') AND EXISTS(SELECT 1 FROM json_each(l.data,'$.members') m WHERE json_extract(m.value,'$.userId')=? AND json_extract(m.value,'$.role')='admin') UNION ALL SELECT w.id FROM workspaces_v2 w JOIN workspace_migration_v2 f ON f.workspace_id=w.id WHERE f.mode IN ('normalized','rollback-frozen') AND EXISTS(SELECT 1 FROM members_v2 m WHERE m.workspace_id=w.id AND m.user_id=? AND m.role='admin' AND m.revoked_at IS NULL)))";
   args.push(this.stmt('INSERT OR IGNORE INTO app_admin_setup_claim(slot,account_id,claimed_at) SELECT 1,?,? WHERE '+countSql+' < ?',claim.uid,stamp,claim.uid,claim.uid,claim.limit));
   this.guard(args,token,'EXISTS(SELECT 1 FROM app_admin_setup_claim WHERE slot=1 AND account_id=?) AND '+countSql+' < ?',[claim.uid,claim.uid,claim.uid,claim.limit]);
  }
  args.push(
   this.stmt('INSERT INTO workspace_migration_v2(workspace_id,mode,cutover_at) VALUES(?,\'normalized\',?)',s.id,stamp),
   this.stmt('INSERT INTO workspaces_v2(id,created_at,payload) VALUES(?,?,?)',s.id,s.createdAt||stamp,n2Stable(p.meta))
  );
  for(const table of N2_TABLES)for(const r of p.records[table].values())args.push(this.stmt('INSERT INTO '+n2Table(table)+'(workspace_id,id,sort_order,payload) VALUES(?,?,?,?)',s.id,r.id,r.sort_order,n2Stable(r.payload)));
  for(const c of s.commands||[])args.push(this.stmt('INSERT OR IGNORE INTO command_receipts_v2(workspace_id,actor_id,command_id,committed_at) VALUES(?,?,?,?)',s.id,c.userId,c.id,stamp));
  if(claim)args.push(this.stmt('DELETE FROM transaction_guard_v2 WHERE id LIKE ?',token+':%'));
  await this.db.batch(args);return this.get(s.id);
 }
 async createClaimedAdminWorkspace(s,uid,limit=3){
  try{const row=await this.create(s,{claim:{uid,limit}});return {created:true,...row};}
  catch(e){if(!n2Conflict(e))throw e;const owner=await this.stmt('SELECT account_id FROM app_admin_setup_claim WHERE slot=1').first();return {created:false,reason:owner?.account_id===uid?'quota':'claim'};}
 }
 async commit(row,state,{scopes=null,trackingOnly=false,command=null,maintenance=false}={}){
  const id=row.state.id,token=crypto.randomUUID(),args=[];
  if(!trackingOnly&&!maintenance){
   for(const m of state.missions||[]){
    const prior=row.state.missions.find(x=>x.id===m.id);
    if(!prior)continue;
    const invalidate=m.riderId!==prior.riderId||m.riderMemberId!==prior.riderMemberId||m.assignmentChangedAt!==prior.assignmentChangedAt||
      (['accepted','picked-up'].includes(prior.status)&&!['accepted','picked-up'].includes(m.status))||
      (prior.incident?.status!=='open'&&m.incident?.status==='open');
    if(invalidate){delete m.tracking;delete m.trackingLastAt;m._n2Tracking={shareId:null,sharing:false,assignmentEpoch:(prior._n2Tracking?.assignmentEpoch||0)+1};}
    else { // Ordinary business actions never write GPS incidentally.
     if(prior.tracking)m.tracking=prior.tracking;else delete m.tracking;
     if(prior.trackingLastAt)m.trackingLastAt=prior.trackingLastAt;else delete m.trackingLastAt;
     m._n2Tracking=prior._n2Tracking||{};
    }
   }
  }
  if(!trackingOnly)n2MarkClosures(row.state,state);
  const next=n2Project(state);
  let changes=n2Change(row.projection,next);
  const metaChanged=n2Stable(row.projection.meta)!==n2Stable(next.meta);
  // Incidental legacy prune of GPS and donation history must not couple stock
  // and unrelated actions. Precise coordinates are pruned independently.
  if(scopes&&!trackingOnly)changes=changes.filter(c=>c.table!=='donation_intents');
  if(!trackingOnly){
   // Child mutations invalidate the parent aggregate's client-facing version;
   // reservation-only changes also advance the stock key's version even when
   // physical on-hand is unchanged. Never advance these from a GPS fix.
   const bump=(table,id)=>{if(!id||changes.some(c=>c.table===table&&c.id===id))return;const previous=row.projection.records[table]?.get(id),updated=next.records[table]?.get(id);if(previous&&updated)changes.push({table,id,previous,row:updated});};
   for(const c of [...changes]){
    const p=c.row?.payload||c.previous?.payload;
    if(c.table==='allocations'){bump('requests',p.requestId);bump('stock_levels',n2Key(p.providerId,p.category));}
    if(c.table==='provider_verifications')bump('providers',p.providerId);
    if(['mission_allocations','mission_handoffs','mission_assignments','mission_incidents','receipt_challenges'].includes(c.table))bump('missions',p.missionId);
    if(c.table==='intake_recoveries')bump('intakes',p.intakeId);
    if(c.table==='pledges')bump('missions',p.missionId);
   }
  }
  if(trackingOnly){
   if(metaChanged||changes.some(c=>!['mission_tracking','audit_events'].includes(c.table)))throw Error('Tracking attempted a business change');
  }
  this.guard(args,token,"EXISTS (SELECT 1 FROM workspace_migration_v2 WHERE workspace_id=? AND mode='normalized')",[id]);
  if(scopes){for(const scope of scopes)this.guard(args,token,'COALESCE((SELECT version FROM workspace_v2_epochs WHERE workspace_id=? AND scope=?),0)=?',[id,scope,row.epochs.get(scope)||0]);}
  else if(!trackingOnly)this.guard(args,token,'EXISTS (SELECT 1 FROM workspaces_v2 WHERE id=? AND revision=?)',[id,row.revision]);
  if(metaChanged)this.guard(args,token,'EXISTS (SELECT 1 FROM workspaces_v2 WHERE id=? AND version=?)',[id,row.configVersion]);
  // Re-evaluate time-dependent eligibility inside the atomic batch as well
  // as in the pure domain. Snapshot versions protect all other predicates.
  for(const c of changes.filter(c=>c.table==='allocations'&&c.row&&['reserved','accepted'].includes(c.row.payload.status)&&(!c.previous||c.previous.payload.status!==c.row.payload.status))){
   const a=c.row.payload,provider=state.providers.find(p=>p.id===a.providerId),r=state.requests.find(r=>r.id===a.requestId);
   if(!c.previous||state.pilot?.enabled){
    const confirmedAt=provider?.stockUpdatedAt?.[a.category];
    this.guard(args,token,"julianday(?)<=julianday('now') AND julianday(?)>=julianday('now','-24 hours')",[confirmedAt||null,confirmedAt||null]);
   }
   if(state.pilot?.enabled){
    const v=provider?.pilotVerification,q=provider?.pilotStock?.[a.category];
    this.guard(args,token,"julianday(?)>julianday('now') AND julianday(?)<=julianday('now') AND julianday(?)>=julianday('now','-24 hours')",[v?.expiresAt||null,q?.confirmedAt||null,q?.confirmedAt||null]);
    if(q?.expiryAt||['ration packs','bottled water'].includes(a.category))this.guard(args,token,"julianday(?)>julianday('now')",[q?.expiryAt||null]);
   }
   if(r?.guestAssisted){const intake=state.pilot?.intakes?.find(i=>i.id===r.assistedIntakeId);this.guard(args,token,"julianday(?)>julianday('now')",[intake?.claimExpiresAt||null]);}
   if(c.previous&&a.status==='accepted'&&a.respondBy)this.guard(args,token,"julianday(?)>julianday('now')",[a.respondBy]);
  }
  // Every actual changed row also gets an expected-version guard, independent
  // of the scope predicate. SQLite CHECK failure aborts the entire D1 batch.
  for(const c of changes){
   if(c.previous)this.guard(args,token,'EXISTS (SELECT 1 FROM '+n2Table(c.table)+' WHERE workspace_id=? AND id=? AND version=?)',[id,c.id,c.previous.version]);
   else this.guard(args,token,'NOT EXISTS (SELECT 1 FROM '+n2Table(c.table)+' WHERE workspace_id=? AND id=?)',[id,c.id]);
  }
  const epochChanges=new Set();
  if(metaChanged)epochChanges.add(n2Scope('config'));
  // Child removals before parent removals; updates/inserts in dependency order.
  // FKs deferred until the single batch commits.
  const ordered=[...changes.filter(c=>c.row),...changes.filter(c=>!c.row).reverse()];
  for(const c of ordered){
   const table=n2Table(c.table);
   if(!trackingOnly)for(const k of [...n2KnownScopes(c.table,c.previous),...n2KnownScopes(c.table,c.row)])epochChanges.add(k);
   if(c.row&&c.previous){args.push(this.stmt('UPDATE '+table+' SET payload=?,version=version+1 WHERE workspace_id=? AND id=? AND version=?',n2Stable(c.row.payload),id,c.id,c.previous.version));
    this.guard(args,token,'EXISTS (SELECT 1 FROM '+table+' WHERE workspace_id=? AND id=? AND version=?)',[id,c.id,c.previous.version+1]);
   }else if(c.row){
    // New history events are prepended; ordinary entities appended. Preserve
    // original stable ordering on updates rather than rewriting whole arrays.
    const first=['audit_events','donation_intents','applications'].includes(c.table);
    const orderSql=first?'COALESCE(MIN(sort_order),0)-1':'COALESCE(MAX(sort_order),-1)+1';
    args.push(this.stmt('INSERT INTO '+table+'(workspace_id,id,sort_order,payload) SELECT ?,?,'+orderSql+',? FROM '+table+' WHERE workspace_id=?',id,c.id,n2Stable(c.row.payload),id));
   }else args.push(this.stmt('DELETE FROM '+table+' WHERE workspace_id=? AND id=? AND version=?',id,c.id,c.previous.version));
  }
  if(metaChanged)args.push(this.stmt('UPDATE workspaces_v2 SET payload=?,version=version+1 WHERE id=? AND version=?',n2Stable(next.meta),id,row.configVersion));
  if(!trackingOnly){
   args.push(this.stmt('UPDATE workspaces_v2 SET revision=revision+1 WHERE id=?',id));
   for(const scope of epochChanges)args.push(this.stmt('INSERT INTO workspace_v2_epochs(workspace_id,scope,version) VALUES(?,?,1) ON CONFLICT(workspace_id,scope) DO UPDATE SET version=version+1',id,scope));
  }
  if(command)args.push(this.stmt('INSERT INTO command_receipts_v2(workspace_id,actor_id,command_id,action,payload_proof,result,committed_at) VALUES(?,?,?,?,?,?,?)',id,command.identity,command.commandId,command.action,command.proof,JSON.stringify(command.safeResult),n2Now()));
  args.push(this.stmt("DELETE FROM transaction_guard_v2 WHERE id LIKE ?",token+':%'));
  try{await this.db.batch(args);return true;}catch(e){if(n2Conflict(e))return false;throw e;}
 }
 async save(id,expected,state){const row=await this.get(id);if(!row||row.revision!==expected)return false;return this.commit(row,state);}
 async listPage({kind,uid,scope,includeAdmin=true,cursor,limit}){
  const args=[];let filter;
  if(kind==='public')filter='w.registration_open=1';
  else if(kind==='applications'){filter='EXISTS (SELECT 1 FROM applications_v2 a WHERE a.workspace_id=w.id AND a.user_id=?)';args.push(uid);}
  else{filter='EXISTS (SELECT 1 FROM members_v2 m WHERE m.workspace_id=w.id AND m.user_id=? AND m.revoked_at IS NULL';args.push(uid);
   if(scope==='admin')filter+=" AND m.role='admin'";else if(scope==='participant'||!includeAdmin)filter+=" AND m.role<>'admin'";filter+=')';}
  if(cursor){filter+=' AND (w.created_at<? OR (w.created_at=? AND w.id<?))';args.push(cursor.createdAt,cursor.createdAt,cursor.id);}
  const out=await this.stmt("SELECT w.id,w.created_at FROM workspaces_v2 w JOIN workspace_migration_v2 f ON f.workspace_id=w.id WHERE f.mode='normalized' AND "+filter+' ORDER BY w.created_at DESC,w.id DESC LIMIT ?',...args,limit+1).all();
  const data=[];for(const r of n2Rows(out)){const row=await this.get(r.id);if(row)data.push({id:r.id,createdAt:r.created_at,...row});}
  return networkPageResult(data,limit);
 }
 async list(uid){return (await this.listPage({kind:'member',uid,limit:50})).rows}
 async listPublic(){return (await this.listPage({kind:'public',limit:50})).rows}
 async listApplications(uid){return (await this.listPage({kind:'applications',uid,limit:50})).rows}
 async pruneExpiredLocations(){
  // Select bounded candidate workspaces via indexes, not every JSON workspace.
  const stamp=n2Now(),since=new Date(Date.now()-30*86400000).toISOString(),archiveSince=new Date(Date.now()-90*86400000).toISOString();
  const result=await this.stmt("SELECT DISTINCT workspace_id FROM (SELECT workspace_id FROM mission_tracking_v2 WHERE expires_at<=? UNION SELECT workspace_id FROM donation_intents_v2 WHERE created_at<=? UNION SELECT workspace_id FROM allocations_v2 WHERE status='reserved' AND respond_by<=? UNION SELECT workspace_id FROM missions_v2 WHERE status='offered' AND respond_by<=? UNION SELECT workspace_id FROM requests_v2 WHERE status IN ('cancelled','delivered') AND json_extract(payload,'$.archivedAt') IS NULL AND COALESCE(json_extract(payload,'$.closedAt'),json_extract(payload,'$.cancelledAt'),json_extract(payload,'$.deliveredAt'))<=? UNION SELECT workspace_id FROM providers_v2 WHERE retired_at<=? AND json_extract(payload,'$.archivedAt') IS NULL UNION SELECT workspace_id FROM riders_v2 WHERE retired_at<=? AND json_extract(payload,'$.archivedAt') IS NULL UNION SELECT workspace_id FROM intakes_v2 WHERE status='cancelled' AND json_extract(payload,'$.archivedAt') IS NULL AND json_extract(payload,'$.cancelledAt')<=? UNION SELECT workspace_id FROM pledges_v2 WHERE status='cancelled' AND json_extract(payload,'$.archivedAt') IS NULL AND json_extract(payload,'$.cancelledAt')<=?) LIMIT 50",stamp,since,stamp,stamp,archiveSince,archiveSince,archiveSince,archiveSince,archiveSince).all();
  const counts={checked:0,updated:0,locationsRemoved:0,donationsRemoved:0,conflicts:0,reservationsExpired:0,offersExpired:0,rematched:0,archived:0};
  for(const {workspace_id:id} of n2Rows(result)){
   const row=await this.get(id);if(!row)continue;counts.checked++;
   const s=structuredClone(row.state),gps=s.missions.filter(m=>m.tracking).length,donations=s.donationIntents.length;
   trackPrune(s);donationPrune(s);const sla=liveSweepSla(s),archived=n2ArchiveEligible(s);
   const removed=gps-s.missions.filter(m=>m.tracking).length,del=s.donationIntents.length-donations;
   if(!removed&&!del&&!sla.reservationsExpired&&!sla.offersExpired&&!archived)continue;
   if(await this.commit(row,s,{maintenance:true,trackingOnly:!del&&!sla.reservationsExpired&&!sla.offersExpired&&!archived})){
    counts.updated++;counts.locationsRemoved+=removed;counts.donationsRemoved+=del;counts.archived+=archived;for(const k of Object.keys(sla))counts[k]+=sla[k];
   }else counts.conflicts++;
  }
  return counts;
 }
}
