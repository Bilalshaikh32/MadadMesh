// Recipient-bound quantity plans. A partial receipt is not a completed delivery.
import {NetworkError} from './network-engine.js';
import {trackClear} from './tracking.js';
const partialErr=(status,message)=>{throw new NetworkError(status,message)};
const partialSort=(a,b)=>a.allocationId.localeCompare(b.allocationId);
export function partialReceiptPlan(s,mission,payload={}){
  if(mission.status!=='picked-up'||mission.incident?.status==='open')partialErr(409,'Mission is not awaiting recipient verification.');
  const allocations=mission.allocationIds.map(id=>s.allocations.find(a=>a.id===id));
  if(!allocations.length||allocations.some(a=>!a||a.status!=='picked-up'))partialErr(409,'Collected allocations need review before issuing a receipt.');
  const entries=payload.receiptQuantities===undefined?allocations.map(a=>({allocationId:a.id,quantity:a.qty})):payload.receiptQuantities;
  if(!Array.isArray(entries)||entries.length!==allocations.length)partialErr(400,'Specify actual received units for every collected allocation.');
  const seen=new Set(),quantities=[];
  for(const e of entries){
    if(!e||typeof e!=='object'||seen.has(e.allocationId))partialErr(400,'Each collected allocation must appear once.');
    const a=allocations.find(a=>a.id===e.allocationId);
    if(!a||!Number.isInteger(e.quantity)||e.quantity<0||e.quantity>a.qty)partialErr(400,'Received quantity must be an integer between zero and the collected allocation quantity.');
    seen.add(a.id);quantities.push({allocationId:a.id,quantity:e.quantity});
  }
  const total=quantities.reduce((n,x)=>n+x.quantity,0);
  if(!total)partialErr(400,'At least one unit must actually be received; report a delivery incident if nothing was received.');
  const req=s.requests.find(r=>r.id===mission.requestId);
  if(!req)partialErr(409,'Request record is missing.');
  const previouslyDelivered=s.allocations.filter(a=>a.requestId===req.id&&a.status==='delivered').reduce((n,a)=>n+a.qty,0);
  if(previouslyDelivered+total>req.quantity)partialErr(409,'Receipt exceeds the outstanding requested quantity.');
  return {quantities:quantities.sort(partialSort),total};
}
export function partialReceiptBinding(plan){
  if(!plan||!Array.isArray(plan.quantities)||!Number.isInteger(plan.total))partialErr(409,'Receipt quantity plan is invalid.');
  return JSON.stringify({quantities:plan.quantities.map(x=>({allocationId:x.allocationId,quantity:x.quantity})).sort(partialSort),total:plan.total});
}
export function partialApplyReceipt(s,mission,plan,now=new Date().toISOString()){
  const validated=partialReceiptPlan(s,mission,plan===undefined?{}:{receiptQuantities:plan.quantities});
  if(plan!==undefined&&partialReceiptBinding(validated)!==partialReceiptBinding(plan))partialErr(409,'Receipt quantity plan changed.');
  const byId=new Map(validated.quantities.map(x=>[x.allocationId,x.quantity]));
  const request=s.requests.find(r=>r.id===mission.requestId);
  const ids=[],residualIds=[];
  for(const allocationId of mission.allocationIds){
    const a=s.allocations.find(a=>a.id===allocationId),quantity=byId.get(allocationId);
    ids.push(a.id);
    if(quantity===0){residualIds.push(a.id);continue;}
    const residual=a.qty-quantity;
    if(residual>0){
      // Preserve original allocation identity for the confirmed part. The old
      // provider's true handoff applies to both split pieces, not a new event.
      const residualId=crypto.randomUUID();
      const leftover={...a,id:residualId,qty:residual,parentAllocationId:a.parentAllocationId||a.id,splitFromAllocationId:a.id,status:'picked-up'};
      delete leftover.deliveredAt;
      a.qty=quantity;
      a.splitOriginalQty=quantity+residual;
      a.splitResidualAllocationId=residualId;
      s.allocations.push(leftover);ids.push(residualId);residualIds.push(residualId);
      if(mission.providerHandoffs?.[a.id])mission.providerHandoffs[residualId]=mission.providerHandoffs[a.id];
    }
    a.status='delivered';a.deliveredAt=now;
  }
  mission.allocationIds=ids;
  mission.receiptVerifiedQty=(mission.receiptVerifiedQty||0)+validated.total;
  mission.receiptVerifiedAt=now;
  mission.code=null;trackClear(s,mission.id);
  const delivered=s.allocations.filter(a=>a.requestId===request.id&&a.status==='delivered').reduce((n,a)=>n+a.qty,0);
  const residualQty=residualIds.reduce((n,id)=>n+s.allocations.find(a=>a.id===id).qty,0);
  if(residualIds.length){
    mission.incident={status:'open',reason:'partial-receipt',reportedAt:now,returns:{},residualAllocationIds:residualIds};
    // Stay active and block further matching until unresolved stock reconciles.
    request.status='dispatched';
  }else{
    mission.status='delivered';mission.deliveredAt=now;request.status=delivered===request.quantity?'delivered':'open';trackClear(s,mission.id);
  }
  return {id:mission.id,deliveredQty:validated.total,residualQty,requestDeliveredQty:delivered,requestRemainingQty:request.quantity-delivered,partial:residualIds.length>0};
}
