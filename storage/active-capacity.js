// Preserve legacy snapshot limits until normalized storage is the authority.
// In v2 only unresolved operational records count; all history remains queryable.
export function normalizedCapacity(s,kind){
 const terminal=r=>['cancelled','delivered','partially-delivered'].includes(r?.status);
 const list=kind==='intakes'?(s.pilot?.intakes||[]):s[kind]||[];
 if(s.schema!==2)return list.length;
 if(kind==='requests')return list.filter(r=>!terminal(r)).length;
 if(kind==='providers'||kind==='riders')return list.filter(r=>r.active!==false&&!r.retiredAt).length;
 if(kind==='pledges')return list.filter(p=>p.status==='pledged'&&!terminal(s.missions.find(m=>m.id===p.missionId))).length;
 if(kind==='intakes')return list.filter(i=>i.status==='pending-recipient'||(['claimed','guest-claimed'].includes(i.status)&&!terminal(s.requests.find(r=>r.id===i.requestId)))).length;
 return list.length;
}
