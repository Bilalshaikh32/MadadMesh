// Logical archive, not deletion. Actual closure facts only; no guessed dates.
const n2ArchiveKinds=['requests','allocations','missions','pledges','providers','riders'];
const n2ArchiveTerminal=(kind,r,s)=>{
 if(kind==='providers'||kind==='riders')return !!r.retiredAt&&r.active===false;
 if(kind==='pledges')return r.status==='cancelled';
 if(kind==='allocations')return ['cancelled','delivered','declined'].includes(r.status);
 if(kind==='intakes')return r.status==='cancelled'||(['claimed','guest-claimed'].includes(r.status)&&s.requests.some(q=>q.id===r.requestId&&['cancelled','delivered'].includes(q.status)));
 return ['cancelled','delivered','partially-delivered'].includes(r.status);
};
const n2ArchiveRows=(s,kind)=>kind==='intakes'?s.pilot?.intakes||[]:s[kind]||[];
const n2ArchiveClosure=(kind,r)=>r.closedAt||r.cancelledAt||r.deliveredAt||r.partialResolvedAt||r.retiredAt||r.releasedAt||(r.status==='declined'?r.decidedAt:null);
export function n2MarkClosures(before,after,now=Date.now()){
 for(const kind of [...n2ArchiveKinds,'intakes'])for(const r of n2ArchiveRows(after,kind)){
  const prev=n2ArchiveRows(before,kind).find(x=>x.id===r.id);
  if(n2ArchiveTerminal(kind,r,after)&&prev&&!n2ArchiveTerminal(kind,prev,before)&&!r.closedAt)r.closedAt=n2ArchiveClosure(kind,r)||new Date(now).toISOString();
 }
}
export function n2ArchiveEligible(s,now=Date.now()){
 let count=0;const stamp=new Date(now).toISOString();
 const unresolved=id=>s.missions.some(m=>m.requestId===id&&(!['cancelled','delivered','partially-delivered'].includes(m.status)||m.incident?.status==='open'));
 for(const kind of [...n2ArchiveKinds,'intakes'])for(const r of n2ArchiveRows(s,kind)){
  if(r.archivedAt||!n2ArchiveTerminal(kind,r,s))continue;
  const at=Date.parse(n2ArchiveClosure(kind,r)||'');if(!Number.isFinite(at)||now-at<90*86400000)continue;
  if(kind==='requests'&&(unresolved(r.id)||s.allocations.some(a=>a.requestId===r.id&&['reserved','accepted','picked-up'].includes(a.status))))continue;
  if(kind==='allocations'&&unresolved(r.requestId))continue;
  if(kind==='missions'&&(r.incident?.status==='open'||s.pledges.some(p=>p.missionId===r.id&&p.disposition==='partial-receipt-review')))continue;
  if(kind==='pledges'&&r.disposition==='partial-receipt-review')continue;
  if(kind==='providers'&&s.allocations.some(a=>a.providerId===r.id&&['reserved','accepted','picked-up'].includes(a.status)))continue;
  if(kind==='riders'&&s.missions.some(m=>m.riderId===r.id&&(!['cancelled','delivered','partially-delivered'].includes(m.status)||m.incident?.status==='open')))continue;
  if(kind==='intakes'&&r.requestId&&unresolved(r.requestId))continue;
  r.archivedAt=stamp;count++;
 }
 return count;
}
