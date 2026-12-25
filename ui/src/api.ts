import type {PilotData} from './PilotSafeguardsView';
export type Role='admin'|'citizen'|'provider'|'rider'|'sponsor'|'observer';
export type Member={id:string;role:Role;entityId:string|null};
export type Provider={id:string;name:string;zone:string;active?:boolean;retiredAt?:string;approved?:boolean;stock?:Record<string,number>;available?:Record<string,number>;safeAvailable?:Record<string,number>;stockFreshness?:Record<string,StockFreshness>};
export type Rider={id:string;name:string;zone:string;active?:boolean;available?:boolean;availabilityUpdatedAt?:string;retiredAt?:string};
export type RequestItem={id:string;category:string;quantity:number;zone:string;hubId?:string;publicHub:string;description?:string;neededBy?:string|null;status:string;mine:boolean;allocated:number;delivered:number;deadlineStatus?:DeadlineStatus};
export type Allocation={id:string;requestId:string;providerId:string;category:string;qty:number;status:string};
export type Mission={quantity?:number;scheduledPickupAt?:string;pickupScheduleEnforced?:boolean;rescheduledAt?:string;assignmentChangedAt?:string;incidentStatus?:string|null;handoffRequired?:boolean;id:string;requestId:string;riderId:string|null;allocationIds:string[];status:string;deliveryFeePkr:number;receiptPending:boolean;canIssueCode:boolean};
export type Pledge={id:string;missionId:string;amountPkr:number;status:string;disposition?:string;partialReceiptQty?:number};
export type SponsorshipOption={missionId:string;category:string;zone:string;quantity:number;deliveryFeePkr:number;pledgedPkr:number};
export type CategoryMetric={category:string;requested:number;allocated:number;delivered:number;available:number;reportedAvailable?:number;blockedAvailable?:number;originalRequested?:number;cancelledOutstanding?:number};
export type Impact={partialReceipts?:number;requests:number;cancelledRequests:number;verifiedDeliveries:number;deliveryFeesQuotedPkr:number;sponsorshipPledgedPkr:number;partialCommitmentReviewPkr?:number;paymentProcessing:false;categories:CategoryMetric[]};
export type EventItem={id:string;time:string;actorRole:Role|'guest-recipient';action:string;reference:string};
export type DeadlineStatus='overdue'|'due-soon'|'scheduled'|'not-set'|'closed';
export type StockFreshness={status:'fresh'|'stale'|'unknown'|'unreported';lastConfirmedAt:string|null};
export type RadarMetric={category:string;activeRequests:number;unmatched:number;outstanding:number;freshAvailable:number;unconfirmedAvailable:number;reportedAvailable?:number;blockedAvailable?:number;blockedCommitmentQty?:number;overdue:number;dueSoon:number};
export type RadarCategory=RadarMetric&{networkGap:number};
export type RadarZone=RadarMetric&{zone:string;localGap:number;unconfirmedListings:number};
export type RadarAction={requestId:string;zone:string;category:string;quantity:number;unmatched:number;outstanding:number;deadlineStatus:DeadlineStatus;neededBy:string|null;createdAt:string;nextAction:string;blockedCommitmentQty?:number;hubBlocked?:boolean;guestReferenceBlocked?:boolean};
export type RadarStockAlert={providerId:string;providerName:string;zone:string;category:string;status:StockFreshness['status'];lastConfirmedAt:string|null;reportedOnHand:number;reportedAvailable:number;freshUsable?:number;blockedAvailable?:number;committedQty?:number;blockedCommitmentQty?:number;reason?:string|null};
export type NeedRadar={asOf:string;freshnessHours:number;deadlineSoonHours:number;summary:{openRequests:number;unmatchedRequests:number;overdueRequests:number;dueSoonRequests:number;unconfirmedListings:number;withoutDeadline:number};categories:RadarCategory[];zones:RadarZone[];actions:RadarAction[];stockAlerts:RadarStockAlert[]};
export type DonationIntent={id:string;allocations:{category:string;amountPkr:number}[];amountPkr:number;contact:string|null;status:string;createdAt:string};
export type Workspace={pilot?:PilotData;donationIntents?:DonationIntent[];id:string;name:string;member:Member;members:Member[];providers:Provider[];riders:Rider[];requests:RequestItem[];allocations:Allocation[];missions:Mission[];pledges:Pledge[];sponsorshipOptions:SponsorshipOption[];events:EventItem[];impact:Impact|null;radar:NeedRadar|null;categories:string[];zones:string[]};
export type Summary={id:string;name:string;role:Role};
export type Result={claimReference?:string;claimExpiresAt?:string;notificationStatus?:string;blockedAllocationIds?:string[];releasedAllocationIds?:string[];receiptQuantity?:number;residualQty?:number;requestRemainingQty?:number;partial?:boolean;id?:string;inviteCode?:string;deliveryCode?:string;expiresAt?:string;remaining?:number;deliveredQty?:number};
export type Snapshot={revision:number;workspace:Workspace;result?:Result};
export type NetworkStatus={ready:boolean;authenticated:boolean;mode:'live'|'local-development';verificationConfigured:boolean;apiVersion:number};
export type Intake={category:string|null;quantity:number|null;zone:string|null;deadline:string|null;description:string|null;source:string;missing?:string[]};
export class ApiError extends Error{constructor(message:string,public status:number,public revision?:number,public attemptsRemaining?:number){super(message)}}
export async function api<T>(path:string,body?:unknown):Promise<T>{
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  let data: any;try{data=await response.json()}catch{throw new ApiError('The server returned an unexpected response.',response.status)}
  if(!response.ok)throw new ApiError(data.error||'Request failed.',response.status,data.revision,data.attemptsRemaining);
  return data as T;
}
export const base='/api/network/workspaces';
export const status=()=>api<NetworkStatus>('/api/network/status');
export const list=(scope?:'admin'|'participant')=>api<{workspaces:Summary[]}>(base+(scope?'?scope='+scope:''));
export const get=(id:string,scope?:'admin'|'participant')=>api<Snapshot>(base+'/'+encodeURIComponent(id)+(scope?'?scope='+scope:''));
export const create=(name:string,adminSetupCode:string)=>api<Snapshot>(base,{name,adminSetupCode});
export const join=(id:string,inviteCode:string)=>api<Snapshot>(base+'/'+encodeURIComponent(id)+'/join',{inviteCode});
export const action=(snapshot:Snapshot,name:string,payload:Record<string,unknown>)=>api<Snapshot>(base+'/'+encodeURIComponent(snapshot.workspace.id)+'/actions',{revision:snapshot.revision,commandId:crypto.randomUUID(),action:name,payload});
export const intake=(text:string)=>api<Intake>('/api/intake',{text});
