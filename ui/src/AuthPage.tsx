import {useEffect,useState,type FormEvent} from 'react';
import {HeartHandshake,UserRound,Warehouse,Truck,HandHeart,Activity,LockKeyhole,ShieldCheck,Eye,EyeOff} from 'lucide-react';
import {api} from './api';
import './auth-page.css';
export const participantRoles=['citizen','provider','rider','sponsor','observer'] as const;
type Role=typeof participantRoles[number];
const cards=[{id:'citizen',name:'Citizen / Recipient',desc:'Request essential aid',Icon:HeartHandshake},{id:'provider',name:'Provider',desc:'Offer supplies and inventory',Icon:Warehouse},{id:'rider',name:'Rider',desc:'Coordinate delivery missions',Icon:Truck},{id:'sponsor',name:'Sponsor',desc:'Support community missions',Icon:HandHeart},{id:'observer',name:'Observer',desc:'View aggregate impact',Icon:Activity}] as const;
export type AuthSession={ready:boolean;authenticated:boolean;account?:{email:string;emailVerified:boolean}};
export const getAccountSession=()=>api<AuthSession>('/api/auth/session');
export const signOutAccount=()=>api<{ok:boolean}>('/api/auth/logout',{});
export default function AuthPage({admin=false}:{admin?:boolean}){
 const params=new URLSearchParams(location.search);
 const initial=params.get('role')||params.get('apply');
 const [role,setRole]=useState<Role|''>(participantRoles.includes(initial as Role)?initial as Role:'');
 const [mode,setMode]=useState<'login'|'register'>(params.get('mode')==='register'?'register':'login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[consent,setConsent]=useState(false),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[existing,setExisting]=useState<AuthSession|null>(null);
 useEffect(()=>{let active=true;void getAccountSession().then(s=>{if(active)setExisting(s)}).catch(()=>{});return()=>{active=false}},[]);
 const target=()=>admin?'/admin':'/portal?'+new URLSearchParams({...(role?{apply:role}:{}),...(params.get('workspace')?{workspace:params.get('workspace')!}:{})});
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');if(!admin&&!role){setError('Choose a participant role first.');return}
  if(mode==='register'&&password!==confirm){setError('Passwords do not match.');return}
  setBusy(true);
  try{await api('/api/auth/'+(mode==='register'?'register':'login'),{email,password,...(mode==='register'?{consent}:{})});location.assign(target())}
  catch(e){setError(e instanceof Error?e.message:'Account service unavailable.')}
  finally{setBusy(false)}
 }
 return <div className="auth-shell"><header className="auth-header"><a className="auth-brand" href="/"><HeartHandshake size={27}/> <strong>MadadMesh</strong></a><a href="/">Back to public website</a></header><main className="auth-main"><section className="auth-intro"><div className="auth-icon"><ShieldCheck size={28}/></div><p className="auth-eyebrow">{admin?'ADMINISTRATION':'SECURE PARTICIPANT ACCESS'}</p><h1>{admin?'Coordinator sign in.':'Choose your role.'}</h1><p>{admin?'Administrator access requires authorized membership. Creating a coordinator workspace requires the private setup code.':'Use your own email and password. Your requested role is reviewed by the network coordinator; selecting it does not grant permission.'}</p>{!admin&&<div className="auth-roles">{cards.map(({id,name,desc,Icon})=><button key={id} type="button" aria-pressed={role===id} className={role===id?'chosen':''} onClick={()=>setRole(id)}><Icon size={24}/><span><strong>{name}</strong><small>{desc}</small></span>{role===id&&<ShieldCheck size={18}/>}</button>)}</div>}</section><section className="auth-card"><div className="auth-icon"><LockKeyhole size={26}/></div><h2>{mode==='register'?'Create your account':'Welcome back'}</h2><p>{admin?'Sign in to your administrator account.':'Sign in to your selected role or create a new account.'}</p>
 {existing?.authenticated&&<div className="auth-existing"><p>Signed in as {existing.account?.email}.</p><button className="button primary" disabled={!admin&&!role} onClick={()=>location.assign(target())}>Continue as {role||'coordinator'}</button><button className="button secondary" onClick={async()=>{try{await signOutAccount();setExisting(null)}catch{setError('Could not sign out; try again.')}}}>Use a different account</button></div>}
 <div className="auth-tabs" role="tablist" aria-label="Account action"><button type="button" role="tab" aria-selected={mode==='login'} onClick={()=>{setMode('login');setError('')}}>Sign in</button><button type="button" role="tab" aria-selected={mode==='register'} onClick={()=>{setMode('register');setError('')}}>Register</button></div>
 <form onSubmit={submit} className="form"><label className="field"><span>Email address</span><input type="email" value={email} required maxLength={254} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com"/></label><label className="field"><span>Password</span><div className="auth-password"><input type={show?'text':'password'} value={password} required minLength={12} maxLength={128} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='register'?'new-password':'current-password'} placeholder="At least 12 characters"/><button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>{mode==='register'&&<><label className="field"><span>Confirm password</span><input type={show?'text':'password'} value={confirm} required minLength={12} maxLength={128} onChange={e=>setConfirm(e.target.value)} autoComplete="new-password"/></label><label className="auth-consent"><input type="checkbox" checked={consent} required onChange={e=>setConsent(e.target.checked)}/> <span>I agree to use my email as my sign-in identifier. I understand the coordinator must independently approve my role.</span></label></>}
 {error&&<p className="auth-error" role="alert">{error}</p>}<button className="button primary" type="submit" disabled={busy||(!admin&&!role)}>{busy?'Please wait…':mode==='register'?'Create account':'Sign in'}</button></form><p className="auth-note">Password sign-in works directly with MadadMesh. Email verification and password-reset email are not connected yet; keep your password safe. Account email does not certify identity.</p>
 {admin&&<a className="button secondary" href="/signin-with-chatgpt?return_to=%2Fadmin" target="_top">Existing coordinator: sign in with ChatGPT</a>}
 </section></main><footer>MadadMesh · Role-based access · Private participant records</footer></div>
}
