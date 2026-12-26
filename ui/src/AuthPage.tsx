import {t,useLocale} from "./i18n/index";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  HandHeart,
  HeartHandshake,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Truck,
  Warehouse,
} from 'lucide-react';
import { api } from './api';
import { Banner, BrandMark, Button, Field, Input } from './components/ui';
import './auth/auth.css';

export const participantRoles = ['citizen', 'provider', 'rider', 'sponsor', 'observer'] as const;
type Role = (typeof participantRoles)[number];

const cards = [
  { id: 'citizen', name: 'Citizen / Recipient', desc: 'Request essential aid and verify receipt', Icon: HeartHandshake },
  { id: 'provider', name: 'Provider', desc: 'Confirm actual stock and reservations', Icon: Warehouse },
  { id: 'rider', name: 'Rider', desc: 'Carry out assigned delivery missions', Icon: Truck },
  { id: 'sponsor', name: 'Sponsor', desc: 'Record pledges toward delivery quotes', Icon: HandHeart },
  { id: 'observer', name: 'Observer', desc: 'View aggregate impact and shortages', Icon: Activity },
] as const;

export type AuthSession = {
  ready?: boolean;
  registrationPending?: boolean;
  message?: string;
  authenticated: boolean;
  account?: { id: string; email: string; emailVerified: boolean; mfa?:{enrolled:boolean;verified:boolean;expiresAt:number|null} };
  mfaEnabled?: boolean;
  verificationRequired?: boolean;
  verificationEnforced?: boolean;
  mailConfigured?: boolean;
  verificationDelivery?: 'accepted' | 'uncertain';
};

export const getAccountSession = () => api<AuthSession>('/api/auth/session');
export const signOutAccount = () => api<{ ok: boolean }>('/api/auth/logout', {});

const genericMail =
  'If the account is eligible and email service is available, a link will be sent. Check your inbox and spam folder.';
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function AuthChrome({ children }: { children: ReactNode }) {
  useLocale();
  return (
    <div className="auth-page">
      <header className="auth-topbar">
        <a className="auth-brand" href="/">
          <BrandMark size={34} />
          <span>
            <strong>
              Madad<span>Mesh</span>
            </strong>
            <small>{t("Civic Aid Coordination")}</small>
          </span>
        </a>
        <a className="mm-btn mm-btn--secondary mm-btn--sm" href="/">
          <ArrowLeft size={14} aria-hidden="true" />{t("Public website")+" "}</a>
      </header>
      {children}
      <footer className="auth-footer">{t("MadadMesh · Server-authorized role access · Private participant records")+" "}</footer>
    </div>
  );
}

function CenterCard({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  useLocale();
  return (
    <AuthChrome>
      <main className="auth-centered">
        <motion.section
          className="auth-panel"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          <div className="auth-panel-icon">{icon || <Mail size={20} aria-hidden="true" />}</div>
          <h1 className="auth-center-title">{title}</h1>
          {children}
        </motion.section>
      </main>
    </AuthChrome>
  );
}

export function MfaGate({session,manage=false,admin=false}:{session:AuthSession;manage?:boolean;admin?:boolean}){
  useLocale();
 const enrolled=!!session.account?.mfa?.enrolled,verified=!!session.account?.mfa?.verified;
 const setup=!enrolled||(manage&&verified);
 const [password,setPassword]=useState(''),[code,setCode]=useState(''),[secret,setSecret]=useState(''),[recovery,setRecovery]=useState<string[]>([]),[saved,setSaved]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const operation=useRef(false);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(operation.current)return;operation.current=true;setBusy(true);setError('');
  try{
   if(setup&&!secret){
    const data=await api<{secret:string}>('/api/auth/mfa/start',{password});setSecret(data.secret);setPassword('');
   }else if(setup){
    const data=await api<{recoveryCodes:string[]}>('/api/auth/mfa/confirm',{code});setRecovery(data.recoveryCodes);setSecret('');setCode('');
   }else{
    await api('/api/auth/mfa/verify',{code});location.reload();
   }
  }catch(e){setError(errText(e,'Security verification failed. Try again.'))}finally{setBusy(false);operation.current=false}
 }
 const done=()=>location.assign(admin?'/admin':'/portal'+location.search);
 return <CenterCard title={recovery.length?t("Save your recovery codes"):setup?(enrolled?t("Replace authenticator"):t("Set up two-step verification")):t("Two-step verification")} icon={<ShieldCheck size={24} aria-hidden="true"/>}>
  {recovery.length?<div className="mm-stack">
    <Banner tone="warn">{t("These eight one-time recovery codes are shown only now. Store them privately in a password manager or offline. Do not share them. Replacing your authenticator invalidates previous codes.")}</Banner>
    <div className="mm-stack" aria-label={t("Recovery codes")}>{recovery.map(c=><code key={c}>{c}</code>)}</div>
    <label className="mm-check-row"><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/><span>{t("I saved my recovery codes securely.")}</span></label>
    <Button full disabled={!saved} onClick={done}>{t("Continue to workspace")}</Button>
  </div>:<form className="mm-form" onSubmit={submit}>
    <p className="mm-field-hint">{setup?(secret?t("In your authenticator app, add a time-based account named MadadMesh using this setup key. Enter the six-digit code."):t("Confirm your password to set up a private authenticator. Coordinator access requires it.")): t("Enter your six-digit authenticator code or unused recovery code. Verification expires after 30 minutes.")}</p>
    {setup&&!secret?<Field label={t("Current password")}><Input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} minLength={12} maxLength={128} required/></Field>:<>
      {secret&&<Field label={t("Authenticator setup key")}><Input readOnly value={secret} autoComplete="off"/></Field>}
      <Field label={setup?t("Authenticator code"):t("Authenticator or recovery code")}><Input type="text" autoComplete="one-time-code" inputMode={setup?'numeric':'text'} value={code} onChange={e=>setCode(e.target.value)} maxLength={setup?6:40} required/></Field>
    </>}
    <Button type="submit" full disabled={busy}>{busy?t("Checking…"):setup&&!secret?t("Get setup key"):setup?t("Confirm authenticator"):t("Verify code")}</Button>
    {secret&&<Button variant="secondary" disabled={busy} onClick={()=>{setSecret('');setCode('')}}>{t("Start again")}</Button>}
    {manage&&verified&&<Button variant="secondary" disabled={busy} onClick={done}>{t("Cancel")}</Button>}
    <Button variant="secondary" full disabled={busy} onClick={async()=>{try{await signOutAccount();location.assign(admin?'/admin':'/login')}catch{setError('Could not sign out. Try again.')}}}>{t("Sign out")}</Button>
  </form>}
  {error&&<Banner tone="error" role="alert">{error}</Banner>}
 </CenterCard>;
}

export function VerificationPending({
  accountEmail,
  admin = false,
  continueHref,
  mailConfigured,
  verificationDelivery,
}: {
  accountEmail: string;
  admin?: boolean;
  continueHref?: string;
  mailConfigured?: boolean;
  verificationDelivery?: 'accepted' | 'uncertain';
}) {
  useLocale();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const retry = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/api/auth/resend', { email: accountEmail });
      setNotice(genericMail);
    } catch (e) {
      setError(errText(e, 'Unable to request a verification link. Try again later.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CenterCard title={t("Verify your email address")} icon={<Mail size={20} aria-hidden="true" />}>
      <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>{t("Email verification is required before entering a workspace.")+" "}</p>
      <div className="auth-email-chip">{accountEmail}</div>

      {mailConfigured === false ? (
        <Banner tone="warn">{t("Verification email service is temporarily unavailable. Access remains pending until a valid link can be used.")+" "}</Banner>
      ) : (
        <Banner tone="info">{t("Open the verification link in your inbox if it arrives. Email verification confirms address possession only—it does not certify identity or grant coordinator approval.")+" "}</Banner>
      )}

      {verificationDelivery === 'uncertain' && (
        <Banner tone="warn" role="status">{t("Email delivery could not be confirmed. The original link remains valid if it arrives; check your inbox and spam folder before requesting another.")+" "}</Banner>
      )}

      <div className="mm-stack" style={{ gap: '0.6rem' }}>
        <Button
          variant="primary"
          full
          disabled={busy || !accountEmail || mailConfigured === false}
          onClick={() => void retry()}
        >
          {busy ? t("Requesting link…") : t("Resend verification link")}
        </Button>
        <a className="mm-btn mm-btn--secondary mm-btn--full" href={continueHref || (admin ? '/admin' : '/portal')}>{t("Continue after verifying")+" "}</a>
        <Button
          variant="secondary"
          full
          disabled={busy}
          onClick={async () => {
            try {
              await signOutAccount();
              location.assign(admin ? '/admin' : '/login');
            } catch {
              setError('Unable to sign out. Try again.');
            }
          }}
        >{t("Use a different account")+" "}</Button>
      </div>

      {notice && (
        <Banner tone="good" role="status">
          {notice}
        </Banner>
      )}
      {error && (
        <Banner tone="error" role="alert">
          {error}
        </Banner>
      )}
    </CenterCard>
  );
}

export function EmailVerificationPage({ reset = false }: { reset?: boolean }) {
  useLocale();
  const token = useRef(new URLSearchParams(location.hash.slice(1)).get('token') || '');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    if (!token.current) {
      setError('This link is incomplete. Request a new link from the sign-in page.');
      return;
    }
    if (reset && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api(reset ? '/api/auth/reset' : '/api/auth/verify', {
        token: token.current,
        ...(reset ? { password } : {}),
      });
      token.current = '';
      setPassword('');
      setConfirm('');
      setDone(true);
    } catch (e) {
      setError(errText(e, 'This link is invalid or expired. Request a new one.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CenterCard
      title={reset ? t("Choose a new password") : t("Confirm email verification")}
      icon={done ? <CheckCircle2 size={20} aria-hidden="true" /> : <LockKeyhole size={20} aria-hidden="true" />}
    >
      {done ? (
        <>
          <Banner tone="good" title={reset ? t("Password updated") : t("Email verified")} role="status">
            {reset
              ? t("Sign in with your new password. Earlier sessions have been invalidated.")
              : t("You can now sign in and continue your application. Coordinator approval remains a separate step.")}
          </Banner>
          <a className="mm-btn mm-btn--primary mm-btn--full" href="/login">{t("Go to sign in")+" "}</a>
        </>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
            {reset
              ? t("Enter a new, unique password of at least 12 characters.")
              : t("Confirm below to verify possession of this email address.")}
          </p>
          {!token.current ? (
            <>
              <Banner tone="error" role="alert">{t("This link is missing its verification token.")+" "}</Banner>
              <a className="mm-btn mm-btn--secondary mm-btn--full" href="/login">{t("Return to sign in")+" "}</a>
            </>
          ) : (
            <form className="mm-form" onSubmit={submit}>
              {reset && (
                <>
                  <Field label={t("New password")}>
                    <div className="auth-password-wrap">
                      <Input
                        type={show ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={12}
                        maxLength={128}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="auth-eye-btn"
                        aria-label={show ? t("Hide password") : t("Show password")}
                        onClick={() => setShow((v) => !v)}
                      >
                        {show ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </Field>
                  <Field label={t("Confirm new password")}>
                    <Input
                      type={show ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                  </Field>
                </>
              )}
              <Button type="submit" variant="primary" full disabled={busy}>
                {busy ? t("Please wait…") : reset ? t("Reset password") : t("Verify email")}
              </Button>
            </form>
          )}
          {error && (
            <Banner tone="error" role="alert">
              {error}
            </Banner>
          )}
        </>
      )}
    </CenterCard>
  );
}

export default function AuthPage({ admin = false }: { admin?: boolean }) {
  useLocale();
  const params = new URLSearchParams(location.search);
  const initial = params.get('role') || params.get('apply');
  const [role, setRole] = useState<Role | ''>(
    participantRoles.includes(initial as Role) ? (initial as Role) : '',
  );
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(
    params.get('mode') === 'register' ? 'register' : 'login',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [consent, setConsent] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [existing, setExisting] = useState<AuthSession | null>(null);
  const [pending, setPending] = useState<{session:AuthSession;href:string;email:string} | null>(null);
  const [sessionError,setSessionError]=useState('');
  const operation=useRef(false),mounted=useRef(true);

  useEffect(() => {
    let active = true;
    mounted.current=true;
    void getAccountSession()
      .then((s) => {
        if (active && !operation.current) setExisting(s);
      })
      .catch(() => {if(active&&!operation.current)setSessionError('Could not check your existing session. You can still try signing in.')});
    return () => {
      active = false;
      mounted.current=false;
    };
  }, []);

  const target = () =>
    admin
      ? '/admin'
      : '/portal?' +
        new URLSearchParams({
          ...(role ? { apply: role } : {}),
          ...(params.get('workspace') ? { workspace: params.get('workspace')! } : {}),
        });

  function changeMode(next: 'login' | 'register' | 'forgot') {
    if(operation.current)return;
    setMode(next);
    setPassword('');
    setConfirm('');
    setError('');
    setNotice('');
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(operation.current)return;
    setError('');
    setNotice('');
    if (mode !== 'forgot' && !admin && !role) {
      setError('Choose a participant role first.');
      return;
    }
    if (mode === 'register' && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    operation.current=true;
    setBusy(true);
    setSessionError('');
    const submission={mode,email,password,consent,href:target()};
    try {
      if (submission.mode === 'forgot') {
        await api('/api/auth/forgot', { email:submission.email });
        if(mounted.current)setNotice(genericMail);
        return;
      }
      const session = await api<AuthSession>('/api/auth/' + (submission.mode === 'register' ? 'register' : 'login'), {
        email:submission.email,
        password:submission.password,
        ...(submission.mode === 'register' ? { consent:submission.consent } : {}),
      });
      if(!mounted.current)return;
      if(session.registrationPending){
        setMode('login');setPassword('');setConfirm('');
        setNotice(session.message||'If registration is available, check your email. Sign in before opening the verification link.');
        return;
      }
      if (session.verificationRequired && !session.account?.emailVerified) {
        setPending({session,href:submission.href,email:submission.email});
        setPassword('');
        setConfirm('');
        return;
      }
      location.assign(submission.href);
    } catch (e) {
      if(mounted.current)setError(errText(e, 'Account service unavailable. Try again.'));
    } finally {
      operation.current=false;
      if(mounted.current)setBusy(false);
    }
  }

  if (pending) {
    return (
      <VerificationPending
        accountEmail={pending.session.account?.email || pending.email}
        admin={admin}
        continueHref={pending.href}
        mailConfigured={pending.session.mailConfigured}
        verificationDelivery={pending.session.verificationDelivery}
      />
    );
  }

  return (
    <AuthChrome>
      <main className="auth-grid">
        <motion.section
          className="auth-intro"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28 }}
        >
          <p className="auth-eyebrow">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>{admin ? t("Coordinator Administration") : t("Participant Portal")}</span>
          </p>
          <h1>{admin ? t("Coordinator sign in.") : t("Select your role.")}</h1>
          <p>
            {admin
              ? t("Authorized coordinator access only. Creating a new network workspace requires the private setup code.")
              : t("Use your own email and password. Selecting a role starts an application—access is only granted after coordinator review.")}
          </p>

          {admin ? (
            <figure className="auth-admin-photo">
              <img
                src="/assets/hero-coordination.jpg"
                alt={t("Sunlit community courtyard prepared for organized aid coordination")}
                width={1376}
                height={768}
              />
              <figcaption>{t("Separate coordinator entrance. Email verification does not grant administrator permissions.")+" "}</figcaption>
            </figure>
          ) : (
            <div className="auth-roles" role="group" aria-label={t("Participant roles")}>
              {cards.map(({ id, name, desc, Icon }) => {
                const chosen = role === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={chosen}
                    disabled={busy}
                    className={`auth-role-option ${chosen ? 'chosen' : ''}`}
                    onClick={() => {if(!operation.current)setRole(id)}}
                  >
                    <span className="auth-role-icon">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <span className="auth-role-copy">
                      <strong>{t(name)}</strong>
                      <small>{t(desc)}</small>
                    </span>
                    {chosen && <CheckCircle2 size={18} color="var(--teal)" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
        </motion.section>

        <motion.section
          className="auth-panel"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.05 }}
        >
          <div className="auth-panel-head">
            <div className="auth-panel-icon">
              <LockKeyhole size={20} aria-hidden="true" />
            </div>
            <h2>
              {mode === 'register'
                ? t("Create your account")
                : mode === 'forgot'
                  ? t("Reset your password")
                  : t("Welcome back")}
            </h2>
            <p>
              {mode === 'forgot'
                ? t("Enter your account email to request a single-use reset link.")
                : admin
                  ? t("Sign in to manage your authorized workspace.")
                  : t("Sign in to your selected role or register a new account.")}
            </p>
          </div>

          {sessionError && <Banner tone="error" role="alert">{sessionError}</Banner>}
          {existing?.authenticated && (
            <div className="auth-existing">
              <p>{t("Signed in as")+" "}{existing.account?.email}</p>
              <div className="mm-actions">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy || (!admin && !role)}
                  onClick={() => {
                    if(operation.current)return;
                    const href=target();
                    if(existing.verificationRequired&&!existing.account?.emailVerified)setPending({session:existing,href,email:existing.account?.email||email});
                    else location.assign(href);
                  }}
                >{t("Continue as")+" "}{t(role || "coordinator")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={async () => {
                    if(operation.current)return;
                    operation.current=true;setBusy(true);
                    try {
                      await signOutAccount();
                      if(mounted.current)setExisting(null);
                    } catch {
                      if(mounted.current)setError('Could not sign out; try again.');
                    } finally {
                      operation.current=false;if(mounted.current)setBusy(false);
                    }
                  }}
                >{t("Use different account")+" "}</Button>
              </div>
            </div>
          )}

          <div className="auth-tabs" role="group" aria-label={t("Account mode")}>
            <button type="button" disabled={busy} aria-pressed={mode === 'login'} onClick={() => changeMode('login')}>{t("Sign in")+" "}</button>
            <button type="button" disabled={busy} aria-pressed={mode === 'register'} onClick={() => changeMode('register')}>{t("Register")+" "}</button>
          </div>

          <form onSubmit={submit} className="mm-form">
            <Field label={t("Email address")}>
              <Input
                type="email"
                value={email}
                disabled={busy}
                required
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@example.com"
              />
            </Field>

            {mode !== 'forgot' && (
              <Field label={t("Password")}>
                <div className="auth-password-wrap">
                  <Input
                    type={show ? 'text' : 'password'}
                    value={password}
                    disabled={busy}
                    required
                    minLength={12}
                    maxLength={128}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    placeholder={t("At least 12 characters")}
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    disabled={busy}
                    aria-label={show ? t("Hide password") : t("Show password")}
                    onClick={() => setShow((v) => !v)}
                  >
                    {show ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </Field>
            )}

            {mode === 'register' && (
              <>
                <Field label={t("Confirm password")}>
                  <Input
                    type={show ? 'text' : 'password'}
                    value={confirm}
                    disabled={busy}
                    required
                    minLength={12}
                    maxLength={128}
                    onChange={(e) => setConfirm(e.target.value)}
                    autoComplete="new-password"
                  />
                </Field>
                <label className="mm-check-row">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={busy}
                    required
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                  <span>{t("I agree to use my email as my sign-in identifier. I understand the coordinator must independently approve my role.")+" "}</span>
                </label>
              </>
            )}

            {error && (
              <Banner tone="error" role="alert">
                {error}
              </Banner>
            )}
            {notice && (
              <Banner tone="good" role="status">
                {notice}
              </Banner>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              full
              disabled={busy || (mode !== 'forgot' && !admin && !role)}
            >
              {busy
                ? t("Please wait…")
                : mode === 'register'
                  ? t("Create account")
                  : mode === 'forgot'
                    ? t("Request reset link")
                    : t("Sign in")}
            </Button>
          </form>

          {mode === 'login' && (
            <button
              type="button"
              className="mm-btn mm-btn--link"
              disabled={busy}
              style={{ justifySelf: 'start', paddingInline: 0 }}
              onClick={() => changeMode('forgot')}
            >{t("Forgot your password?")+" "}</button>
          )}
          {mode === 'forgot' && (
            <button
              type="button"
              className="mm-btn mm-btn--link"
              disabled={busy}
              style={{ justifySelf: 'start', paddingInline: 0 }}
              onClick={() => changeMode('login')}
            >{t("Back to sign in")+" "}</button>
          )}

          <p className="mm-field-hint">{t("Email verification proves address control only—never independent identity or coordinator approval.")+" "}</p>

          {admin && existing?.verificationEnforced === false && (
            <a
              className="mm-btn mm-btn--secondary mm-btn--full"
              href="/signin-with-chatgpt?return_to=%2Fadmin"
              target="_top"
            >{t("Existing coordinator: sign in with ChatGPT")+" "}</a>
          )}
        </motion.section>
      </main>
    </AuthChrome>
  );
}
