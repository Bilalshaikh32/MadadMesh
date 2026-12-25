// Shared frontend safety utilities; no records or identity information persist here.
export function createLatestRequest(){
 let active=null;
 return {
  begin(){active?.abort();const controller=new AbortController();active=controller;return {
   signal:controller.signal,
   isCurrent:()=>active===controller&&!controller.signal.aborted,
   finish:()=>{if(active===controller)active=null}
  }},
  cancel(){active?.abort();active=null}
 };
}
export function validateReceiptQuantities(allocations,values){
 if(!Array.isArray(allocations)||!allocations.length)return null;
 const seen=new Set();let total=0;const result=[];
 for(const a of allocations){
  const input=values[a.allocationId];
  if(!a.allocationId||seen.has(a.allocationId)||!Number.isSafeInteger(a.quantity)||a.quantity<0||typeof input!=='string'||!/^\d+$/.test(input.trim()))return null;
  const quantity=Number(input.trim());
  if(!Number.isSafeInteger(quantity)||quantity<0||quantity>a.quantity)return null;
  seen.add(a.allocationId);total+=quantity;result.push({allocationId:a.allocationId,quantity});
 }
 return Number.isSafeInteger(total)&&total>0?{quantities:result,total}:null;
}
export function classifyApplication(status,loading,failure){
 if(failure)return 'error';
 if(loading&&!status)return 'loading';
 if(!status)return 'missing';
 if(status.memberRole&&status.memberRole!=='admin')return 'approved';
 if(status.application?.status==='pending')return 'pending';
 if(status.application?.status==='rejected')return 'declined';
 return 'missing';
}
export function memberLabel(member,applications,providers,riders){
 const entity=providers.find(p=>p.id===member.entityId)||riders.find(r=>r.id===member.entityId);
 const application=applications.find(a=>a.memberId===member.id&&a.status==='approved');
 const name=entity?.name||application?.displayName||'Workspace member';
 const reference=member.id.slice(0,8)+'…'+member.id.slice(-8);
 return {name,reference};
}
