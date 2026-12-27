import {n2View} from './normalized-command.js';
import {n2Digest} from './normalized-store-d1.js';
import {NetworkError} from '../network-engine.js';

const n2QueryTables={requests:'requests',allocations:'allocations',missions:'missions',providers:'providers',riders:'riders',pledges:'pledges',intakes:'intakes',events:'audit_events'};
const n2QueryTerminal=r=>['cancelled','delivered','partially-delivered','declined'].includes(r?.status);
const n2QueryCursor=value=>btoa(JSON.stringify(value)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function n2QueryDecode(cursor){
 try{const x=JSON.parse(atob(cursor.replace(/-/g,'+').replace(/_/g,'/')));if(!Array.isArray(x)||x.length!==3||!Number.isSafeInteger(x[0])||typeof x[1]!=='string'||x[1].length>100||typeof x[2]!=='string')throw Error();return x;}catch{throw new NetworkError(400,'Invalid history cursor.');}
}
// Authorize/filter using the proven role-view domain, then run a bounded,
// indexed SQL keyset query over authorized IDs only. Compatibility projection
// still loads a full workspace server-side for domain parity and reports.
export async function n2QueryPage(store,row,identity,kind,{limit=25,cursor=null,filter='all',pepper}={}){
 if(!Object.hasOwn(n2QueryTables,kind)||!['all','active','history'].includes(filter)||!Number.isInteger(limit)||limit<1||limit>50)throw new NetworkError(400,'Invalid record page.');
 if(typeof pepper!=='string'||pepper.length<32)throw new NetworkError(503,'Page protection unavailable.');
 const view=n2View(row,identity,{bounded:false}),table=n2QueryTables[kind];
 const list=kind==='intakes'?view.pilot?.intakes||[]:view[kind]||[];
 const active=r=>{
  if(kind==='events')return false;
  if(kind==='providers'||kind==='riders')return r.active!==false&&!r.retiredAt;
  if(kind==='intakes')return r.status==='pending-recipient'||r.status==='expired'||row.state.requests.some(q=>q.id===r.requestId&&!n2QueryTerminal(q));
  if(kind==='pledges')return r.status==='pledged'&&row.state.missions.some(m=>m.id===r.missionId&&!n2QueryTerminal(m));
  return !n2QueryTerminal(r);
 };
 const eligible=new Map(list.filter(r=>filter==='all'||(filter==='active'?active(r):!active(r))).map(r=>[r.id,r]));
 const args=[row.state.id,JSON.stringify([...eligible.keys()])];
 const desc=kind!=='events';let where='';
 if(cursor){
  if(cursor.length>512||!/^[a-zA-Z0-9_-]+$/.test(cursor))throw new NetworkError(400,'Invalid history cursor.');
  const [order,id,proof]=n2QueryDecode(cursor),expected=await n2Digest(pepper,{workspaceId:row.state.id,identity,kind,filter,order,id});
  if(proof!==expected)throw new NetworkError(400,'Invalid history cursor scope.');
  where=' AND (sort_order'+(desc?'<':'>')+'? OR (sort_order=? AND id'+(desc?'<':'>')+'?))';args.push(order,order,id);
 }
 const dir=desc?'DESC':'ASC';
 const result=await store.stmt('SELECT id,sort_order,version FROM '+table+'_v2 WHERE workspace_id=? AND id IN (SELECT value FROM json_each(?))'+where+' ORDER BY sort_order '+dir+',id '+dir+' LIMIT ?',...args,limit+1).all();
 const raw=result.results||[],more=raw.length>limit,records=raw.slice(0,limit),last=records.at(-1);
 // Verify the role-scoped snapshot still matches all returned versions so stale
 // authorization/data cannot be mixed into a new cursor.
 for(const r of records)if(!eligible.has(r.id)||row.projection.records[table].get(r.id)?.version!==r.version)throw new NetworkError(409,'Records changed. Refresh the page.');
 const latest=await store.get(row.state.id);
 if(!latest||latest.revision!==row.revision)throw new NetworkError(409,'Workspace changed. Refresh the page.');
 let nextCursor=null;
 if(more&&last){const proof=await n2Digest(pepper,{workspaceId:row.state.id,identity,kind,filter,order:last.sort_order,id:last.id});nextCursor=n2QueryCursor([last.sort_order,last.id,proof]);}
 return {records:records.map(r=>({...eligible.get(r.id),version:r.version})),nextCursor,total:eligible.size,filter,resource:kind};
}
