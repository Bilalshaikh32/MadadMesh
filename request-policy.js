// Domain-only pilot limits. No external identity or storage assumptions.
export const REQUEST_POLICY_DEFAULTS=Object.freeze({activeRequests:3,outstandingUnitsPerCategory:50});
export function requestPolicyFor(s){return {...REQUEST_POLICY_DEFAULTS,...s.requestPolicy};}
export function requestIsApproved(r){return typeof r.approval?.approvedAt==='string'&&typeof r.approval?.coordinatorMemberId==='string';}
export function requestLimitViolation(s,r){
 const policy=requestPolicyFor(s);
 // A guest reference identifies one intake, not a verified household.
 const same=x=>r.requesterId?x.requesterId===r.requesterId:!!r.assistedIntakeId&&x.assistedIntakeId===r.assistedIntakeId;
 const active=s.requests.filter(x=>x.id!==r.id&&same(x)&&!['cancelled','delivered'].includes(x.status));
 const remaining=x=>Math.max(0,x.quantity-s.allocations.filter(a=>a.requestId===x.id&&a.status==='delivered').reduce((n,a)=>n+a.qty,0));
 if(active.length+1>policy.activeRequests)return 'Active request limit reached.';
 if(active.filter(x=>x.category===r.category).reduce((n,x)=>n+remaining(x),remaining(r))>policy.outstandingUnitsPerCategory)return 'Outstanding units per category limit reached.';
 return null;
}
