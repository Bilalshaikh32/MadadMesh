export function createLatestRequest():{begin:()=>{signal:AbortSignal;isCurrent:()=>boolean;finish:()=>void};cancel:()=>void};
export function validateReceiptQuantities(allocations:{allocationId:string;quantity:number}[]|undefined,values:Record<string,string>):{quantities:{allocationId:string;quantity:number}[];total:number}|null;
export function classifyApplication(status:{memberRole:string|null;application:{status:string}|null}|null,loading:boolean,failure:string):'error'|'loading'|'missing'|'approved'|'pending'|'declined';
export function memberLabel(member:{id:string;entityId:string|null},applications:{memberId?:string;status:string;displayName:string}[],providers:{id:string;name:string}[],riders:{id:string;name:string}[]):{name:string;reference:string};
