import type {PreparedCommand,Snapshot} from './api';
export type CommandMarker=Pick<PreparedCommand,'id'|'workspaceId'|'memberId'|'action'|'preparedAt'>;
const key=(snapshot:Snapshot)=>'madadmesh.pending-command.'+snapshot.workspace.id+'.'+snapshot.workspace.member.id;
export const markerOf=({id,workspaceId,memberId,action,preparedAt}:PreparedCommand):CommandMarker=>({id,workspaceId,memberId,action,preparedAt});
export function getMarker(s:Snapshot):CommandMarker|null{
 try{const raw=localStorage.getItem(key(s));if(!raw)return null;const m=JSON.parse(raw);
  return m.workspaceId===s.workspace.id&&m.memberId===s.workspace.member.id&&/^[a-f0-9-]{36}$/i.test(m.id)&&typeof m.action==='string'&&Number.isFinite(m.preparedAt)?m:null;
 }catch{return null;}
}
export function saveMarker(s:Snapshot,command:PreparedCommand){
 try{localStorage.setItem(key(s),JSON.stringify(markerOf(command)));return true;}catch{return false;}
}
export function clearMarker(s:Snapshot,id:string){
 try{if(getMarker(s)?.id===id)localStorage.removeItem(key(s));}catch{/* no personal data retained */}
}
export function sameIntent(command:PreparedCommand,name:string,payload:Record<string,unknown>){
 return command.action===name&&JSON.stringify(command.body.payload)===JSON.stringify(payload);
}
