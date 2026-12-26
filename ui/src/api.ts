import type {PilotData} from './PilotSafeguardsView';
export type Role='admin'|'citizen'|'provider'|'rider'|'sponsor'|'observer';
export type Member={id:string;role:Role;entityId:string|null};
export type Provider={id:string;name:string;zone:string;active?:boolean;retiredAt?:string;approved?:boolean;stock?:Record<string,number>;available?:Record<string,number>;safeAvailable?:Record<string,number>;stockFreshness?:Record<string,StockFreshness>};
export type Rider={id:string;name:string;zone:string;active?:boolean;available?:boolean;availabilityUpdatedAt?:string;retiredAt?:string};
export type RequestItem={id:string;category:string;quantity:number;zone:string;hubId?:string;publicHub:string;description?:string;neededBy?:string|null;status:string;approvalStatus?:'approved'|'pending';mine:boolean;allocated:number;delivered:number;deadlineStatus?:DeadlineStatus};
export type ResponseStatus='closed'|'pending'|'overdue'|'review-required';
export type ResponseOffer={respondBy?:string;responseStatus?:ResponseStatus;expiredAt?:string;offerExpiredAt?:string};
export type Allocation=ResponseOffer&{id:string;requestId:string;providerId:string;category:string;qty:number;status:string};
export type Mission=ResponseOffer&{quantity?:number;scheduledPickupAt?:string;pickupScheduleEnforced?:boolean;rescheduledAt?:string;assignmentChangedAt?:string;incidentStatus?:string|null;handoffRequired?:boolean;id:string;requestId:string;riderId:string|null;allocationIds:string[];status:string;deliveryFeePkr:number;receiptPending:boolean;canIssueCode:boolean};
export type Pledge={id:string;missionId:string;amountPkr:number;status:string;disposition?:string;partialReceiptQty?:number};
export type SponsorshipOption={missionId:string;category:string;zone:string;quantity:number;deliveryFeePkr:number;pledgedPkr:number};
export type CategoryMetric={category:string;requested:number;allocated:number;delivered:number;available:number;reportedAvailable?:number;blockedAvailable?:number;originalRequested?:number;cancelledOutstanding?:number};
export type Impact={partialReceipts?:number;requests:number;cancelledRequests:number;verifiedDeliveries:number;deliveryFeesQuotedPkr:number;sponsorshipPledgedPkr:number;partialCommitmentReviewPkr?:number;paymentProcessing:false;categories:CategoryMetric[]};
export type EventItem={id:string;time:string;actorRole:Role|'guest-recipient'|'system';action:string;reference:string};
export type DeadlineStatus='overdue'|'due-soon'|'scheduled'|'not-set'|'closed';
export type StockFreshness={status:'fresh'|'stale'|'unknown'|'unreported';lastConfirmedAt:string|null};
export type RadarMetric={category:string;activeRequests:number;unmatched:number;outstanding:number;freshAvailable:number;unconfirmedAvailable:number;reportedAvailable?:number;blockedAvailable?:number;blockedCommitmentQty?:number;overdue:number;dueSoon:number};
export type RadarCategory=RadarMetric&{networkGap:number};
export type RadarZone=RadarMetric&{zone:string;localGap:number;unconfirmedListings:number};
export type RadarAction={requestId:string;zone:string;category:string;quantity:number;unmatched:number;outstanding:number;deadlineStatus:DeadlineStatus;neededBy:string|null;createdAt:string;nextAction:string;blockedCommitmentQty?:number;hubBlocked?:boolean;guestReferenceBlocked?:boolean};
export type RadarStockAlert={providerId:string;providerName:string;zone:string;category:string;status:StockFreshness['status'];lastConfirmedAt:string|null;reportedOnHand:number;reportedAvailable:number;freshUsable?:number;blockedAvailable?:number;committedQty?:number;blockedCommitmentQty?:number;reason?:string|null};
export type NeedRadar={asOf:string;freshnessHours:number;deadlineSoonHours:number;summary:{openRequests:number;unmatchedRequests:number;overdueRequests:number;dueSoonRequests:number;unconfirmedListings:number;withoutDeadline:number};categories:RadarCategory[];zones:RadarZone[];actions:RadarAction[];stockAlerts:RadarStockAlert[]};
export type DonationIntent={id:string;allocations:{category:string;amountPkr:number}[];amountPkr:number;contact:string|null;status:string;createdAt:string};
export type Workspace={apiVersion?:number;versions?:Record<string,number>;configVersion?:number;historyCounts?:Record<string,number>;requestPolicy?:{activeRequests:number;outstandingUnitsPerCategory:number};slaPolicy?:{providerMinutes:number;riderMinutes:number};pilot?:PilotData;donationIntents?:DonationIntent[];id:string;name:string;member:Member;members:Member[];providers:Provider[];riders:Rider[];requests:RequestItem[];allocations:Allocation[];missions:Mission[];pledges:Pledge[];sponsorshipOptions:SponsorshipOption[];events:EventItem[];impact:Impact|null;radar:NeedRadar|null;categories:string[];zones:string[]};
export type Summary={id:string;name:string;role:Role};
export type Result={reservationsExpired?:number;offersExpired?:number;rematched?:number;claimReference?:string;claimExpiresAt?:string;notificationStatus?:string;blockedAllocationIds?:string[];releasedAllocationIds?:string[];receiptQuantity?:number;residualQty?:number;requestRemainingQty?:number;partial?:boolean;id?:string;inviteCode?:string;deliveryCode?:string;expiresAt?:string;remaining?:number;deliveredQty?:number};
export type Snapshot={revision:number;workspace:Workspace;result?:Result};
export type NetworkStatus={ready:boolean;authenticated:boolean;mode:'live'|'local-development';verificationConfigured:boolean;apiVersion:number};
export type Intake={category:string|null;quantity:number|null;zone:string|null;deadline:string|null;description:string|null;source:string;missing?:string[]};
export class ApiError extends Error{constructor(message:string,public status:number,public revision?:number,public attemptsRemaining?:number,public uncertain=false){super(message)}}
export async function api<T>(path:string,body?:unknown):Promise<T>{
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000),...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  let data: any;try{data=await response.json()}catch{throw new ApiError('The server returned an unexpected response.',response.status,undefined,undefined,true)}
  if(!response.ok)throw new ApiError(data.error||'Request failed.',response.status,data.revision,data.attemptsRemaining);
  return data as T;
}
export const base='/api/network/workspaces';
export const status=()=>api<NetworkStatus>('/api/network/status');
export const list=async(scope?:'admin'|'participant')=>({workspaces:await collectPages<Summary>(base+(scope?'?scope='+scope:''),'workspaces')});
export const get=(id:string,scope?:'admin'|'participant')=>api<Snapshot>(base+'/'+encodeURIComponent(id)+(scope?'?scope='+scope:''));
export const create=(name:string,adminSetupCode:string)=>api<Snapshot>(base,{name,adminSetupCode});
export const join=(id:string,inviteCode:string)=>api<Snapshot>(base+'/'+encodeURIComponent(id)+'/join',{inviteCode});
export type PreparedCommand={path:string;body:Record<string,unknown>;id:string;action:string;workspaceId:string;memberId:string;preparedAt:number};
export function prepareAction(snapshot:Snapshot,name:string,payload:Record<string,unknown>):PreparedCommand{
 const w=snapshot.workspace,commandId=crypto.randomUUID();
 const meta={id:commandId,action:name,workspaceId:w.id,memberId:w.member.id,preparedAt:Date.now()};
 if(w.apiVersion!==2)return {...meta,path:base+'/'+encodeURIComponent(w.id)+'/actions',body:{revision:snapshot.revision,commandId,action:name,payload:structuredClone(payload)}};
 const expectedVersions:Record<string,number>={config:w.configVersion??0};
 const ids=new Set(Object.values(payload).filter((x):x is string=>typeof x==='string'));
 if(w.member.entityId)ids.add(w.member.entityId);
 if(name==='stock.set')ids.add(JSON.stringify([payload.providerId,payload.category]));
 for(const [key,version] of Object.entries(w.versions||{})){
  try{const [,id]=JSON.parse(key);if(ids.has(id))expectedVersions[key]=version;}catch{/* invalid version keys ignored */}
 }
 return {...meta,path:'/api/network/v2/workspaces/'+encodeURIComponent(w.id)+'/actions',body:{commandId,action:name,payload:structuredClone(payload),expectedVersions}};
}
export const sendCommand=(command:PreparedCommand)=>api<Snapshot>(command.path,command.body);
export const action=(snapshot:Snapshot,name:string,payload:Record<string,unknown>)=>sendCommand(prepareAction(snapshot,name,payload));
export const commandStatus=(workspaceId:string,id:string)=>api<{outcome:'unknown'|'recorded'|'committed'|'rejected';secretNotReplayable:boolean}>(base+'/'+encodeURIComponent(workspaceId)+'/command-status/'+encodeURIComponent(id));
export const trackingCommand=(workspaceId:string,name:string,payload:Record<string,unknown>)=>api<Snapshot>('/api/network/v2/workspaces/'+encodeURIComponent(workspaceId)+'/actions',{commandId:crypto.randomUUID(),action:name,payload,expectedVersions:{}});
export type HistoryRecord={id:string;version:number;status?:string;name?:string;category?:string;quantity?:number;qty?:number;amountPkr?:number;action?:string;createdAt?:string;time?:string;zone?:string};
export const recordPage=(workspaceId:string,resource:string,cursor?:string|null)=>api<{records:HistoryRecord[];total:number;nextCursor:string|null}>('/api/network/v2/workspaces/'+encodeURIComponent(workspaceId)+'/records/'+encodeURIComponent(resource)+'?filter=history&limit=25'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
export const intake=(text:string)=>api<Intake>('/api/intake',{text});

// Follow bounded keyset pages rather than silently dropping networks after 50.
// This pilot directory deliberately stops with an explicit error after 1,000
// entries; the server supports cursor pages for future search / virtual lists.
export async function collectPages<T>(path:string,key:'workspaces'|'applications',signal?:AbortSignal):Promise<T[]>{
 const rows:T[]=[];let cursor:string|null=null;const seen=new Set<string>();
 for(let page=0;page<20;page++){
  const url=path+(cursor?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(cursor):'');
  const response=await fetch(url,{credentials:'same-origin',cache:'no-store',signal});
  let data:any;try{data=await response.json()}catch{throw new ApiError('The directory returned an unexpected response.',response.status,undefined,undefined,true)}
  if(!response.ok)throw new ApiError(data.error||'Directory unavailable.',response.status);
  if(!Array.isArray(data[key]))throw new ApiError('Invalid directory response.',502);
  rows.push(...data[key] as T[]);
  if(!data.nextCursor)return rows;
  if(typeof data.nextCursor!=='string'||seen.has(data.nextCursor))throw new ApiError('Invalid directory pagination.',502);
  cursor=data.nextCursor;seen.add(data.nextCursor);
 }
 throw new ApiError('This directory exceeds the pilot browsing limit. Ask the coordinator to narrow the network.',503);
}
