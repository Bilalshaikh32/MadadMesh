import {N2_TABLES,n2Stable,n2Project} from './normalized-projection.js';
import {D1NormalizedStore} from './normalized-store-d1.js';
import {donationPrune} from '../donations.js';
import {NetworkError} from '../network-engine.js';

const n2MigrationHash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(n2Stable(value)))),b=>b.toString(16).padStart(2,'0')).join('');
const n2Manifest=p=>({meta:p.meta,tables:Object.fromEntries(N2_TABLES.map(t=>[t,[...p.records[t].values()].map(r=>({id:r.id,sort_order:r.sort_order,payload:r.payload})).sort((a,b)=>a.id.localeCompare(b.id))]))});
function n2MigrationScrub(state){
 const s=structuredClone(state);
 for(const m of s.missions||[]){delete m.tracking;delete m.trackingLastAt;delete m._n2Tracking;}
 donationPrune(s);return s;
}
// No HTTP route invokes these operations. Operator-controlled staged procedures,
// tested only against isolated fixtures. Do not run on live data without approval.
export class D1NormalizedMigration{
 constructor(db){this.db=db;this.store=new D1NormalizedStore(db)}
 stmt(sql,...args){return this.db.prepare(sql).bind(...args)}
 async source(id){const row=await this.stmt('SELECT revision,data FROM live_workspaces WHERE id=?',id).first();return row?{revision:row.revision,state:JSON.parse(row.data)}:null}
 async freeze(id){
  const source=await this.source(id);if(!source)throw new NetworkError(404,'Legacy workspace unavailable.');
  if((source.state.notificationOutbox||[]).some(e=>e.status==='sending'&&Date.parse(e.leaseExpiresAt)>Date.now()))throw new NetworkError(409,'Drain in-flight notification lease before migration.');
  const safe=n2MigrationScrub(source.state),changed=n2Stable(safe)!==n2Stable(source.state),token=crypto.randomUUID(),args=[];
  this.store.guard(args,token,"EXISTS (SELECT 1 FROM live_workspaces WHERE id=? AND revision=?) AND NOT EXISTS (SELECT 1 FROM workspace_migration_v2 WHERE workspace_id=? AND mode<>'legacy')",[id,source.revision,id]);
  if(changed)args.push(this.stmt('UPDATE live_workspaces SET data=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?',n2Stable(safe),new Date().toISOString(),id,source.revision));
  const revision=source.revision+(changed?1:0);
  args.push(this.stmt("INSERT INTO workspace_migration_v2(workspace_id,mode,source_revision) VALUES(?,'frozen',?) ON CONFLICT(workspace_id) DO UPDATE SET mode='frozen',source_revision=excluded.source_revision,verified_at=NULL,manifest_hash=NULL,cutover_at=NULL WHERE mode='legacy'",id,revision));
  args.push(this.stmt('DELETE FROM transaction_guard_v2 WHERE id LIKE ?',token+':%'));
  await this.db.batch(args);
  return {sourceRevision:revision,mode:'frozen'};
 }
 async frozenSource(id){
  const f=await this.stmt("SELECT * FROM workspace_migration_v2 WHERE workspace_id=? AND mode='frozen'",id).first(),src=await this.source(id);
  if(!f||!src||f.source_revision!==src.revision)throw new NetworkError(409,'Workspace is not consistently frozen.');
  return {f,src};
 }
 async stage(id){
  const {src}=await this.frozenSource(id),p=n2Project(src.state);
  const args=[this.stmt('INSERT OR IGNORE INTO workspaces_v2(id,created_at,payload) VALUES(?,?,?)',id,src.state.createdAt||new Date().toISOString(),n2Stable(p.meta))];
  for(const t of N2_TABLES)for(const r of p.records[t].values())args.push(this.stmt('INSERT OR IGNORE INTO '+t+'_v2(workspace_id,id,sort_order,payload) VALUES(?,?,?,?)',id,r.id,r.sort_order,n2Stable(r.payload)));
  for(const c of src.state.commands||[])args.push(this.stmt('INSERT OR IGNORE INTO command_receipts_v2(workspace_id,actor_id,command_id,committed_at) VALUES(?,?,?,?)',id,c.userId,c.id,src.state.createdAt||new Date().toISOString()));
  // Stage bounded batches in parent-before-child order. A partial stage
  // remains hidden by immutable source revision + mode fence; replay inserts
  // are idempotent and verify() refuses any divergent existing staged record.
  for(let offset=0;offset<args.length;offset+=75){
   const token=crypto.randomUUID(),guard=[];
   this.store.guard(guard,token,"EXISTS(SELECT 1 FROM workspace_migration_v2 WHERE workspace_id=? AND mode='frozen' AND source_revision=?)",[id,src.revision]);
   await this.db.batch([...guard,...args.slice(offset,offset+75),this.stmt('DELETE FROM transaction_guard_v2 WHERE id LIKE ?',token+':%')]);
  }
  return this.verify(id);
 }
 async verify(id){
  const {src}=await this.frozenSource(id),target=await this.store.get(id,{allowFrozen:true});
  if(!target)throw new NetworkError(409,'No normalized stage.');
  const expected=n2Manifest(n2Project(src.state)),actual=n2Manifest(target.projection);
  if(n2Stable(expected)!==n2Stable(actual))throw new NetworkError(409,'Staged manifest does not match legacy source; stay frozen.');
  // Existing command IDs remain replay guards even if their result was not retained.
  for(const c of src.state.commands||[])if(!await this.store.receipt(id,c.userId,c.id))throw new NetworkError(409,'Command history mismatch.');
  const manifestHash=await n2MigrationHash(expected);
  await this.stmt("UPDATE workspace_migration_v2 SET verified_at=?,manifest_hash=? WHERE workspace_id=? AND mode='frozen' AND source_revision=?",new Date().toISOString(),manifestHash,id,src.revision).run();
  return {sourceRevision:src.revision,manifestHash,counts:Object.fromEntries(N2_TABLES.map(t=>[t,expected.tables[t].length]))};
 }
 async cutover(id,approvedManifest){
  const actual=await this.verify(id);
  if(approvedManifest!==actual.manifestHash)throw new NetworkError(409,'Manifest approval mismatch.');
  const token=crypto.randomUUID(),args=[];
  this.store.guard(args,token,"EXISTS(SELECT 1 FROM workspace_migration_v2 f JOIN live_workspaces l ON l.id=f.workspace_id JOIN workspaces_v2 w ON w.id=f.workspace_id WHERE f.workspace_id=? AND f.mode='frozen' AND f.source_revision=l.revision AND f.manifest_hash=? AND f.verified_at IS NOT NULL AND w.revision=0)",[id,approvedManifest]);
  args.push(this.stmt("UPDATE workspace_migration_v2 SET mode='normalized',cutover_at=? WHERE workspace_id=?",new Date().toISOString(),id),this.stmt('DELETE FROM transaction_guard_v2 WHERE id LIKE ?',token+':%'));
  await this.db.batch(args);return {mode:'normalized',manifestHash:approvedManifest};
 }
 async rollbackBeforeWrites(id){
  // Any post-cutover normalized command, even GPS-only, prevents a stale
  // legacy rollback. Keep normalized records and freeze for forward recovery.
  const token=crypto.randomUUID(),args=[];
  this.store.guard(args,token,"EXISTS(SELECT 1 FROM workspace_migration_v2 f JOIN live_workspaces l ON l.id=f.workspace_id WHERE f.workspace_id=? AND f.mode IN ('frozen','normalized') AND f.source_revision=l.revision) AND NOT EXISTS(SELECT 1 FROM workspaces_v2 WHERE id=? AND revision<>0) AND NOT EXISTS(SELECT 1 FROM command_receipts_v2 WHERE workspace_id=? AND action IS NOT NULL)",[id,id,id]);
  args.push(this.stmt("UPDATE workspace_migration_v2 SET mode='legacy' WHERE workspace_id=?",id),this.stmt('DELETE FROM transaction_guard_v2 WHERE id LIKE ?',token+':%'));
  try{await this.db.batch(args);return {mode:'legacy'}}catch{throw new NetworkError(409,'Legacy rollback is unsafe. Freeze normalized writes and recover from current normalized records.');}
 }
 async freezeNormalized(id){
  // Persist a new generation on every emergency freeze, even if no business
  // change happened since the last resume. No old review can unfreeze it.
  const freezeId=crypto.randomUUID();
  const r=await this.stmt("UPDATE workspace_migration_v2 SET mode='rollback-frozen',recovery_freeze_id=? WHERE workspace_id=? AND mode='normalized'",freezeId,id).run();
  if(r.meta?.changes!==1)throw new NetworkError(409,'Workspace not normalized.');
  return {mode:'rollback-frozen',freezeId};
 }
 async reviewNormalizedRecovery(id){
  // A frozen workspace created by the previous release may not yet have a
  // generation. Adopt it once, while still fenced; do not touch business data.
  await this.stmt("UPDATE workspace_migration_v2 SET recovery_freeze_id=? WHERE workspace_id=? AND mode='rollback-frozen' AND recovery_freeze_id IS NULL",crypto.randomUUID(),id).run();
  // Read all facts, versions, dependency epochs and durable command receipts
  // in a consistent batch. Only the digest and counts are returned, not PII.
  const result=await this.db.batch([
   this.stmt("SELECT w.id,w.revision,w.version,w.created_at,w.payload,f.recovery_freeze_id FROM workspaces_v2 w JOIN workspace_migration_v2 f ON f.workspace_id=w.id WHERE w.id=? AND f.mode='rollback-frozen'",id),
   this.stmt('SELECT scope,version FROM workspace_v2_epochs WHERE workspace_id=? ORDER BY scope',id),
   this.stmt('SELECT actor_id,command_id,action,payload_proof,result,committed_at FROM command_receipts_v2 WHERE workspace_id=? ORDER BY actor_id,command_id',id),
   ...N2_TABLES.map(t=>this.stmt('SELECT id,version,sort_order,payload FROM '+t+'_v2 WHERE workspace_id=? ORDER BY id',id))
  ]);
  const meta=result[0].results?.[0];
  if(!meta?.recovery_freeze_id)throw new NetworkError(409,'Workspace is not consistently recovery-frozen.');
  const records=Object.fromEntries(N2_TABLES.map((t,i)=>[t,result[i+3].results||[]]));
  const outbox=records.notification_outbox.map(r=>JSON.parse(r.payload));
  if(outbox.some(e=>e.status==='sending'&&Date.parse(e.leaseExpiresAt)>Date.now()))throw new NetworkError(409,'Drain in-flight notification lease before review.');
  const epochs=result[1].results||[],receipts=result[2].results||[];
  const manifestHash=await n2MigrationHash({meta,epochs,receipts,records});
  return {workspaceId:id,freezeId:meta.recovery_freeze_id,revision:meta.revision,configVersion:meta.version,manifestHash,receiptCount:receipts.length,
   counts:Object.fromEntries(N2_TABLES.map(t=>[t,records[t].length])),
   uncertainNotifications:outbox.filter(e=>e.status==='uncertain'||e.status==='sending').length};
 }
 async resumeNormalized(id,approval){
  if(!approval||approval.workspaceId!==id||typeof approval.freezeId!=='string'||typeof approval.manifestHash!=='string')throw new NetworkError(409,'Reviewed recovery manifest required.');
  const actual=await this.reviewNormalizedRecovery(id);
  if(actual.freezeId!==approval.freezeId||actual.manifestHash!==approval.manifestHash)throw new NetworkError(409,'Recovery manifest changed. Stay frozen and review again.');
  // All supported normalized writes are fenced while rollback-frozen. The
  // generation/revision guard closes the concurrent resume/refreeze race.
  // Direct DB operators must enforce exclusive access outside these methods.
  // Advance only the workspace sequence to reject pre-freeze v1-like saves;
  // record versions, balances, receipts and IDs remain untouched.
  const token=crypto.randomUUID(),args=[];
  this.store.guard(args,token,"EXISTS(SELECT 1 FROM workspace_migration_v2 f JOIN workspaces_v2 w ON w.id=f.workspace_id WHERE f.workspace_id=? AND f.mode='rollback-frozen' AND f.recovery_freeze_id=? AND w.revision=? AND w.version=?) AND (SELECT COUNT(*) FROM command_receipts_v2 WHERE workspace_id=?)=?",[id,actual.freezeId,actual.revision,actual.configVersion,id,actual.receiptCount]);
  args.push(this.stmt('UPDATE workspaces_v2 SET revision=revision+1 WHERE id=?',id),
   this.stmt("UPDATE workspace_migration_v2 SET mode='normalized' WHERE workspace_id=? AND mode='rollback-frozen' AND recovery_freeze_id=?",id,actual.freezeId));
  this.store.guard(args,token,"EXISTS(SELECT 1 FROM workspace_migration_v2 f JOIN workspaces_v2 w ON w.id=f.workspace_id WHERE f.workspace_id=? AND f.mode='normalized' AND f.recovery_freeze_id=? AND w.revision=?)",[id,actual.freezeId,actual.revision+1]);
  args.push(this.stmt('DELETE FROM transaction_guard_v2 WHERE id LIKE ?',token+':%'));
  try{await this.db.batch(args)}catch(e){
   if(/CHECK constraint failed.*ok\s*=\s*1|transaction_guard_v2.*CHECK/i.test(String(e?.message||e)))throw new NetworkError(409,'Recovery fence changed. Review again.');
   throw e;
  }
  return {mode:'normalized',freezeId:actual.freezeId,manifestHash:actual.manifestHash,revision:actual.revision+1};
 }
}
