import {useCallback,useEffect,useState,type FormEvent} from 'react';
import {CheckCircle2,Clock,Globe2,HeartHandshake,ShieldCheck,RefreshCw,UserPlus} from 'lucide-react';
import {api,type Workspace} from './api';
import './onboarding.css';

const roles=['citizen','provider','rider','sponsor','observer'] as const;
type ApplicantRole=typeof roles[number];
type Application={id:string;role:ApplicantRole;displayName:string;zone:string;status:'pending'|'approved'|'rejected';createdAt:string;reviewedAt?:string;memberId?:string};
type ApplicationStatus={registrationOpen:boolean;application:Application|null;memberRole:ApplicantRole|'admin'|null};
type PublicWorkspace={id:string;name:string};
type OwnApplication={workspaceId:string;workspaceName:string;registrationOpen:boolean;application:Application|null;memberRole:ApplicantRole|'admin'|null};
type AdminData={registrationOpen:boolean;applications:Application[]};
const roleLabels:Record<ApplicantRole,string>={citizen:'Citizen / aid recipient',provider:'Provider / organization',rider:'Delivery rider',sponsor:'Sponsor',observer:'Impact observer'};
const roleDescriptions:Record<ApplicantRole,string>={
  citizen:'Submit your own essential aid requests and verify receipt.',
  provider:'Confirm your organization’s actual stock and accept reservations.',
  rider:'Accept assigned missions, coordinate collection and verify handoff. Fee quotes are not guaranteed earnings.',
  sponsor:'Review eligible delivery quotes and record sponsorship commitments.',
  observer:'Review aggregate impact and shortage reports without individual participant information.'
};
const zones=['Lyari','Saddar','Gulshan','Korangi','North Nazimabad','Orangi'];
const humanDate=(s:string)=>new Date(s).toLocaleString();
const roleFromUrl=():ApplicantRole=>{const selected=new URLSearchParams(window.location.search).get('apply');return roles.includes(selected as ApplicantRole)?selected as ApplicantRole:'citizen'};
const workspaceFromUrl=():string=>new URLSearchParams(window.location.search).get('workspace')||'';
const applicationUrl=(id:string)=>'/api/network/workspaces/'+encodeURIComponent(id)+'/application';
const errorText=(e:unknown)=>e instanceof Error?e.message:'Something went wrong. Try again.';
const memoryKey='madadmesh-last-application-workspace';
function rememberedWorkspace(){try{return localStorage.getItem(memoryKey)||''}catch{return ''}}
function rememberWorkspace(id:string){try{localStorage.setItem(memoryKey,id)}catch{/* storage is optional */}}

export function ApplicationDesk({onJoined,onPending}:{onJoined:(id:string,role:ApplicantRole|'admin')=>void;onPending?:(id:string)=>void}){
  const [directory,setDirectory]=useState<PublicWorkspace[]>([]);
  const [selected,setSelected]=useState(()=>workspaceFromUrl()||rememberedWorkspace());
  const [role,setRole]=useState<ApplicantRole>(roleFromUrl);
  const fixedRole=roles.includes(new URLSearchParams(location.search).get('apply') as ApplicantRole);
  const [loading,setLoading]=useState(true),[checking,setChecking]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[status,setStatus]=useState<ApplicationStatus|null>(null);
  const [directoryError,setDirectoryError]=useState('');
  useEffect(()=>{
    let active=true;
    Promise.allSettled([api<{workspaces:PublicWorkspace[]}>('/api/network/public'),api<{applications:OwnApplication[]}>('/api/network/applications')]).then(([publicResult,ownResult])=>{
      if(!active)return;
      const publicNetworks=publicResult.status==='fulfilled'?publicResult.value.workspaces:[];
      const own=ownResult.status==='fulfilled'?ownResult.value.applications:[];
      const merged=[...publicNetworks];
      for(const a of own)if(!merged.some(x=>x.id===a.workspaceId))merged.push({id:a.workspaceId,name:a.workspaceName});
      setDirectory(merged);
      if(publicResult.status==='rejected'&&ownResult.status==='rejected')setDirectoryError('Unable to discover networks or existing applications. Retry the page.');
      else if(ownResult.status==='rejected')setDirectoryError('Existing applications could not be loaded. Public networks are still available.');
      else if(publicResult.status==='rejected')setDirectoryError('Public discovery is temporarily unavailable. Existing applications remain available.');
      const pending=own.filter(a=>a.application?.status==='pending');
      setSelected(current=>workspaceFromUrl()||(current&&merged.some(x=>x.id===current)?current:'')||(pending.length===1?pending[0].workspaceId:merged.length===1?merged[0].id:''));
    }).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false}
  },[]);
  useEffect(()=>{
    if(!selected){setStatus(null);setError('');setChecking(false);return}
    let active=true;
    setStatus(null);setChecking(true);setError('');
    api<ApplicationStatus>(applicationUrl(selected)).then(data=>{if(active)setStatus(data)}).catch(e=>{if(active)setError(errorText(e))}).finally(()=>{if(active)setChecking(false)});
    return()=>{active=false}
  },[selected]);
  const refresh=useCallback(async()=>{
    if(!selected)return;
    setChecking(true);setError('');
    try{setStatus(await api<ApplicationStatus>(applicationUrl(selected)))}catch(e){setError(errorText(e))}finally{setChecking(false)}
  },[selected]);
  useEffect(()=>{
    if(status?.application?.status!=='pending'||!selected)return;
    let active=true;
    const interval=window.setInterval(()=>{
      if(document.visibilityState==='visible')api<ApplicationStatus>(applicationUrl(selected)).then(s=>{if(active)setStatus(s)}).catch(()=>{});
    },15000);
    return()=>{active=false;window.clearInterval(interval)}
  },[selected,status?.application?.status]);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try{
      const result=await api<ApplicationStatus>(applicationUrl(selected),{role,displayName:String(form.get('displayName')||'').trim(),zone:String(form.get('zone')||''),consent:form.get('consent')==='on'});
      rememberWorkspace(selected);setStatus(result);if(result.application?.status==='pending')onPending?.(selected);
    }catch(e){setError(errorText(e))}finally{setBusy(false)}
  }
  const application=status?.application;
  return <section className="card mm-onboard" id="apply"><header className="card-head"><div><h2><UserPlus size={21}/> Apply for a community role</h2><p>Sign-in proves your account. The selected network coordinator approves access before you can enter a role panel.</p></div><ShieldCheck size={22}/></header>
    <div className="card-body">
      {loading?<p role="status">Discovering participating networks…</p>:<>
      {directoryError&&<p className="mm-onboard-error" role="alert">{directoryError}</p>}
      {!directory.length&&!selected&&<div className="mm-onboard-empty"><Globe2/><strong>No open registration networks currently listed.</strong><p>A coordinator must enable public applications. If you already have an invitation, use the private join option.</p></div>}
      {(directory.length>0||selected)&&<label className="field">Community network<select value={selected} disabled={busy||checking} onChange={e=>setSelected(e.target.value)}>
        <option value="">Select a participating network</option>
        {selected&&!directory.some(w=>w.id===selected)&&<option value={selected}>Previously selected network ({selected.slice(0,8)})</option>}
        {directory.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
      </select></label>}
      {selected&&!checking&&!status&&error&&<button type="button" className="button secondary" onClick={()=>void refresh()}><RefreshCw size={16}/> Retry status check</button>}
      {checking&&!status&&<p role="status">Checking your application…</p>}
      {error&&<div className="mm-onboard-error" role="alert">{error}</div>}
      {status?.memberRole?<div className="mm-onboard-status" role="status"><CheckCircle2/><div><strong>Your request is approved.</strong><p>Open your authorized {status.memberRole} panel.</p></div><button className="button primary" type="button" onClick={()=>onJoined(selected,status.memberRole!)}>Open workspace</button></div>:
      application?.status==='pending'?<div className="mm-onboard-status" role="status"><Clock/><div><strong>Your request is pending.</strong><p>We'll update this page when the coordinator reviews your request.</p></div><button type="button" className="button secondary" disabled={checking} onClick={()=>void refresh()}><RefreshCw size={16}/> Refresh status</button></div>:
      status&&selected&&<>{application?.status==='rejected'&&<div className="mm-onboard-notice" role="status"><strong>Your request was declined.</strong> You may apply again when registration is open.</div>}
      {application?.status==='approved'&&<div className="mm-onboard-notice">Your previous application was approved, but membership is no longer active. Contact the coordinator or apply again.</div>}
      {status.registrationOpen?<form className="form mm-onboard-form" onSubmit={submit}>
        <label className="field">Apply as<select name="role" value={role} required disabled={fixedRole} onChange={e=>setRole(e.target.value as ApplicantRole)}>{roles.map(r=><option key={r} value={r}>{roleLabels[r]}</option>)}</select></label>
        <div className="mm-onboard-notice"><strong>What this role does</strong><p>{roleDescriptions[role]}</p></div>
        <label className="field">{role==='provider'?'Organization display name':'Public display name'}<input name="displayName" required maxLength={80} placeholder={role==='provider'?'Organization name':'Your preferred display name'} autoComplete="off"/></label>
        <label className="field">Neighborhood<select name="zone" required defaultValue=""><option value="">Choose a neighborhood</option>{zones.map(z=><option key={z}>{z}</option>)}</select></label>
        <p className="hint">Do not enter CNIC, phone numbers, private addresses, medical details or financial data. Providers and riders must be checked by the coordinator before real operations.</p>
        <label className="mm-onboard-consent"><input type="checkbox" name="consent" required/> <span>I agree that my submitted display name, role and neighborhood can be reviewed by this network’s coordinator.</span></label>
        <button type="submit" className="button primary" disabled={busy}>{busy?'Submitting…':'Submit application for approval'}</button>
      </form>:<p className="mm-onboard-notice">New registration is closed for this network. Your existing application status remains available.</p>}</>}
      </>}
    </div>
  </section>
}

export function AdminApplications({w,act,busy}:{w:Workspace&{onboarding?:AdminData};act:(name:string,payload:Record<string,unknown>)=>Promise<boolean>;busy:boolean}){
  const data=w.onboarding||{registrationOpen:false,applications:[]};
  const pending=data.applications.filter(a=>a.status==='pending');
  const reviewed=data.applications.filter(a=>a.status!=='pending').sort((a,b)=>(b.reviewedAt||b.createdAt).localeCompare(a.reviewedAt||a.createdAt));
  const [copied,setCopied]=useState(false);
  const shareUrl=window.location.origin+'/login?role=citizen&workspace='+encodeURIComponent(w.id);
  return <section className="card mm-onboard mm-onboard-admin"><header className="card-head"><div><h2><ShieldCheck size={21}/> Registration & access</h2><p>Review applications from real authenticated accounts. Private invitations remain available for manually registered participants.</p></div><span className={'tag '+(data.registrationOpen?'good':'neutral')}>{data.registrationOpen?'Open':'Private'}</span></header>
    <div className="card-body">
      <div className="mm-onboard-toggle"><div><strong>Accept public applications</strong><p>Opening registration lists this network’s name and approved aggregate impact publicly. Applicants cannot enter a workspace until you approve their role.</p></div>
        <button className={'button '+(data.registrationOpen?'secondary':'primary')} disabled={busy} onClick={()=>void act('onboarding.public',{open:!data.registrationOpen})}>{data.registrationOpen?'Close public registration':'Open public registration'}</button>
      </div>
      {data.registrationOpen&&<div className="mm-onboard-share"><label className="field">Public application link<input readOnly value={shareUrl} onFocus={e=>e.currentTarget.select()}/></label><button className="button secondary" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(shareUrl);setCopied(true)}catch{setCopied(false)}}}>{copied?'Copied':'Copy'}</button></div>}
      <h3>Pending review ({pending.length})</h3>
      {pending.length===0?<div className="mm-onboard-empty"><HeartHandshake/><p>No pending public applications.</p></div>:pending.map(a=><article className="mm-onboard-entry" key={a.id}>
        <div><strong>{a.displayName}</strong><p>{roleLabels[a.role]} · {a.zone}</p><p className="hint">Applied {humanDate(a.createdAt)}</p></div>
        <div className="actions"><button className="button primary" type="button" disabled={busy} onClick={()=>void act('onboarding.review',{applicationId:a.id,approve:true})}>Approve role</button>
        <button className="button danger" type="button" disabled={busy} onClick={()=>void act('onboarding.review',{applicationId:a.id,approve:false})}>Decline</button></div>
      </article>)}
      <p className="hint">Review real providers and riders offline before approving. Approval grants immediate access to the submitted role on the applicant’s account; it does not certify the individual’s identity or license.</p>
      {reviewed.length>0&&<details className="mm-onboard-reviewed"><summary>Reviewed applications ({reviewed.length})</summary>{reviewed.map(a=><article className="mm-onboard-entry" key={a.id}><div><strong>{a.displayName}</strong><p>{roleLabels[a.role]} · {a.zone}</p><p className="hint">{a.reviewedAt?humanDate(a.reviewedAt):''}</p></div><span className={'tag '+(a.status==='approved'?'good':'bad')}>{a.status}</span></article>)}</details>}
    </div>
  </section>
}
