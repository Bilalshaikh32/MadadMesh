import {useEffect,useState} from 'react';
import {Clock,CheckCircle2,HeartHandshake} from 'lucide-react';
import {api} from './api';
import {signOutAccount} from './AuthPage';
type OwnStatus={registrationOpen:boolean;memberRole:string|null;application:{status:string;role:string}|null};
export default function PendingApplicationPage({workspaceId,onBack}:{workspaceId:string;onBack:()=>void}){
 const [status,setStatus]=useState<OwnStatus|null>(null),[failure,setFailure]=useState('');
 const refresh=async()=>{try{setStatus(await api<OwnStatus>('/api/network/workspaces/'+encodeURIComponent(workspaceId)+'/application'));setFailure('')}catch(e){setFailure(e instanceof Error?e.message:'Unable to refresh status.')}};
 useEffect(()=>{void refresh();const t=window.setInterval(()=>{if(!document.hidden)void refresh()},12000);return()=>clearInterval(t)},[workspaceId]);
 const approved=!!status?.memberRole&&status.memberRole!=='admin',declined=status?.application?.status==='rejected';
 return <div className="auth-shell"><header className="auth-header"><a className="auth-brand" href="/"><HeartHandshake size={25}/><strong>MadadMesh</strong></a><button className="button secondary" onClick={()=>void signOutAccount().then(()=>location.assign('/')).catch(()=>setFailure('Could not sign out.'))}>Sign out</button></header><main className="auth-centered"><section className="auth-card"><div className="auth-icon">{approved?<CheckCircle2 size={27}/>:<Clock size={27}/>}</div><h1 className="auth-center-title" role="status">{approved?'Your request is approved.':declined?'Your request was declined.':'Your request is pending.'}</h1>{approved?<><p>You can now access your authorized role.</p><a className="button primary" href={'/portal?'+new URLSearchParams({apply:status.memberRole!,workspace:workspaceId})}>Open workspace</a></>:declined?<><p>The coordinator reviewed your application.</p><button className="button secondary" onClick={onBack}>Return to application</button></>:<><p>Wait for coordinator approval. We will update this page automatically.</p><button className="button secondary" onClick={()=>void refresh()}>Refresh status</button></>}{failure&&<p className="auth-error" role="alert">{failure}</p>}</section></main></div>;
}
