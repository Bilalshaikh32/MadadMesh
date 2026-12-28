// D1/workerd enforces a low compound-SELECT term limit. Query each due
// index separately, then merge using the SAME bounded fairness order.
// No user data is returned from the candidate lookup except workspace IDs.
const LIMIT=50;
const candidateSelectors=[
 ['mission_tracking_v2','c.expires_at<=?','now'],
 ['donation_intents_v2','c.created_at<=?','retention'],
 ['allocations_v2',"c.status='reserved' AND c.respond_by<=?",'now'],
 ['missions_v2',"c.status='offered' AND c.respond_by<=?",'now'],
 ['requests_v2',"c.status IN ('cancelled','delivered') AND json_extract(c.payload,'$.archivedAt') IS NULL AND COALESCE(json_extract(c.payload,'$.closedAt'),json_extract(c.payload,'$.cancelledAt'),json_extract(c.payload,'$.deliveredAt'))<=?",'archive'],
 ['providers_v2',"c.retired_at<=? AND json_extract(c.payload,'$.archivedAt') IS NULL",'archive'],
 ['riders_v2',"c.retired_at<=? AND json_extract(c.payload,'$.archivedAt') IS NULL",'archive'],
 ['intakes_v2',"c.status='cancelled' AND json_extract(c.payload,'$.archivedAt') IS NULL AND json_extract(c.payload,'$.cancelledAt')<=?",'archive'],
 ['pledges_v2',"c.status='cancelled' AND json_extract(c.payload,'$.archivedAt') IS NULL AND json_extract(c.payload,'$.cancelledAt')<=?",'archive']
];
const compare=(a,b)=>a<b?-1:a>b?1:0;
export async function normalizedMaintenanceCandidates(db,now=Date.now()){
 const times={now:new Date(now).toISOString(),retention:new Date(now-30*86400000).toISOString(),archive:new Date(now-90*86400000).toISOString()};
 // The first 50 of each category suffice to find the first 50 distinct
 // candidates globally. A single consistent D1 batch avoids mixed snapshots.
 const result=await db.batch(candidateSelectors.map(([table,where,k])=>db.prepare(
  'SELECT DISTINCT w.id AS workspace_id,w.maintenance_checked_at FROM '+table+' c JOIN workspaces_v2 w ON w.id=c.workspace_id JOIN workspace_migration_v2 f ON f.workspace_id=w.id WHERE f.mode=\'normalized\' AND ('+where+') ORDER BY w.maintenance_checked_at ASC,w.id ASC LIMIT ?'
 ).bind(times[k],LIMIT)));
 const rows=new Map();
 for(const r of result)for(const row of r.results||[])rows.set(row.workspace_id,row);
 return [...rows.values()].sort((a,b)=>compare(a.maintenance_checked_at||'',b.maintenance_checked_at||'')||compare(a.workspace_id,b.workspace_id)).slice(0,LIMIT);
}
