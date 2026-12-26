import { SecretDialog } from "./components/dialogs";
import {t,useLocale,tm} from "./i18n/index";
import HistoryPanel from './HistoryPanel';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Box,
  Cloud,
  ExternalLink,
  HeartHandshake,
  LayoutDashboard,
  MapPin,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldCheck,
  Truck,
  Users,
  Warehouse,
  WifiOff,
  X,
} from 'lucide-react';
import { toast, Toaster } from 'sonner';
import * as net from './api';
import {getMarker,saveMarker,clearMarker,markerOf,sameIntent,type CommandMarker} from './commandAttempt';
import NeedRadarView from './NeedRadarView';
import AuthPage, {
  VerificationPending,
  MfaGate,
  getAccountSession,
  participantRoles,
  signOutAccount,
  type AuthSession,
} from './AuthPage';
import { AdminApplications, ApplicationDesk } from './OnboardingView';
import TrackingView from './TrackingView';
import PilotSafeguardsView from './PilotSafeguardsView';
import PendingApplicationPage from './PendingApplicationPage';
import {
  Banner,
  BrandMark,
  Breadcrumb,
  Button,
  Card,
  Field,
  Form,
  IconButton,
  Input,
  PageHeader,
  SkeletonBlock,
  StatusBadge,
  formatDate,
  formatTitle,
} from './components/ui';
import {
  ActivityPanel,
  AllocationsPanel,
  ApprovalMailPanel,
  DonationsInboxPanel,
  InventoryPanel,
  MissionsPanel,
  ParticipantsPanel,
  RequestsPanel,
  RoleOverview,
  SponsorshipPanel,
  type Act,
  type View,
} from './workspace/RolePanels';


const navLabels: Record<View, string> = {
  overview: 'Overview',
  radar: 'Need Radar',
  participants: 'Participants',
  inventory: 'Inventory',
  requests: 'Aid requests',
  allocations: 'Reservations',
  missions: 'Missions',
  sponsorship: 'Sponsorship',
  activity: 'Ledger',
  donations: 'Intentions',
  tracking: 'Tracking',
  pilot: 'Pilot controls',
};

const navIcons: Record<View, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  radar: Activity,
  participants: Users,
  inventory: Warehouse,
  requests: HeartHandshake,
  allocations: Box,
  missions: Truck,
  sponsorship: HeartHandshake,
  activity: Activity,
  donations: HeartHandshake,
  tracking: MapPin,
  pilot: ShieldCheck,
};

const toastMessages: Record<string, string> = {
  'provider.create': 'Provider registered',
  'provider.approve': 'Approval updated',
  'rider.create': 'Rider registered',
  'rider.availability':'Rider availability updated',
  'mission.decline':'Offer declined; coordinator needs to reassign',
  'sla.configure':'Response windows saved',
  'sla.sweep':'Overdue offers processed; check current reservations and missions',
  'mission.reassign':'Mission reassigned; reservations preserved',
  'member.invite': 'Invitation created',
  'member.revoke': 'Member access removed',
  'stock.set': 'Inventory saved',
  'request.create': 'Aid request created',
  'request.policy.configure': 'Request limits saved',
  'request.match': 'Stock matching completed',
  'request.cancel': 'Request cancelled',
  'allocation.decide': 'Reservation decision saved',
  'mission.dispatch': 'Rider dispatched',
  'mission.accept': 'Mission accepted',
  'mission.pickup': 'Pickup recorded',
  'mission.cancel': 'Mission cancelled',
  'sponsor.pledge': 'Pledge recorded',
  'sponsor.cancelPledge': 'Pledge cancelled',
  'delivery.issueCode': 'Receipt code generated',
  'delivery.verify': 'Receipt verified',
};

const allowedByRole: Record<net.Role, View[]> = {
  admin: [
    'overview',
    'radar',
    'participants',
    'inventory',
    'requests',
    'allocations',
    'missions',
    'tracking',
    'donations',
    'activity',
    'pilot',
  ],
  citizen: ['overview', 'requests', 'allocations', 'missions', 'tracking', 'pilot'],
  provider: ['overview', 'inventory', 'requests', 'allocations', 'tracking', 'pilot'],
  rider: ['overview', 'missions', 'tracking'],
  sponsor: ['overview', 'radar', 'sponsorship', 'tracking'],
  observer: ['overview', 'radar', 'tracking'],
};

const str = (fd: FormData, key: string) => String(fd.get(key) || '').trim();

export default function WorkspaceApp({ admin }: { admin: boolean }) {
  useLocale();
  const scope = admin ? 'admin' : 'participant';
  const params = new URLSearchParams(location.search);
  const wanted = participantRoles.includes(params.get('apply') as any) ? params.get('apply') : null;

  const explicitWorkspace = params.get('workspace');
  const manageSecurity=admin&&params.get('security')==='1';
  const [pendingWorkspace, setPendingWorkspace] = useState<string | null>(null);
  const [accountSession, setAccountSession] = useState(false);
  const [accountInfo, setAccountInfo] = useState<AuthSession | null>(null);

  const [status, setStatus] = useState<net.NetworkStatus | null>(null);
  const [list, setList] = useState<net.Summary[]>([]);
  const [snapshot, setSnapshot] = useState<net.Snapshot | null>(null);
  const [view, setView] = useState<View>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stale,setStale]=useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingCommand,setPendingCommand]=useState<CommandMarker|null>(null);
  const [panelEpoch,setPanelEpoch]=useState(0);
  const [online,setOnline]=useState(navigator.onLine);
  const attempt=useRef<net.PreparedCommand|null>(null);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}},[]);
  const [secret, setSecret] = useState<{ title: string; value: string; note: string; assisted?:{network:string;expires?:string} } | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const [narrow,setNarrow]=useState(()=>window.matchMedia('(max-width:900px)').matches);
  const menuButton=useRef<HTMLButtonElement|null>(null),closeButton=useRef<HTMLButtonElement|null>(null),wasOpen=useRef(false);
  useEffect(()=>{const mq=window.matchMedia('(max-width:900px)'); const change=()=>{setNarrow(mq.matches);if(!mq.matches)setMenuOpen(false)};mq.addEventListener('change',change);return()=>mq.removeEventListener('change',change)},[]);
  useEffect(()=>{if(narrow&&menuOpen){wasOpen.current=true;closeButton.current?.focus();const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setMenuOpen(false)};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape)}if(wasOpen.current){wasOpen.current=false;if(narrow)menuButton.current?.focus()}},[menuOpen,narrow]);
  const refreshing=useRef(false),bootEpoch=useRef(0);
  const current = useRef<net.Snapshot | null>(null);
  const locked = useRef(false);
  const epoch = useRef(0);
  const alive = useRef(true);

  const setCurrent = useCallback((next: net.Snapshot | null) => {
    current.current = next;
    setSnapshot(next);
    if(next)setPendingCommand(getMarker(next));else setPendingCommand(null);
  }, []);

  const reloadList = useCallback(async () => {
    const result = await net.list(scope);
    const filtered = result.workspaces.filter((x) =>
      admin ? x.role === 'admin' : x.role !== 'admin' && (!wanted || x.role === wanted),
    );
    setList(filtered);
    return filtered;
  }, [scope, admin, wanted]);

  const load = useCallback(
    async (id: string) => {
      const request = ++epoch.current;
      const next = await net.get(id, scope);
      if (
        (admin && next.workspace.member.role !== 'admin') ||
        (!admin && (next.workspace.member.role === 'admin' || (wanted && next.workspace.member.role !== wanted)))
      ) {
        throw Error('This is not the selected role. Return to sign in and choose your authorized role.');
      }
      if (alive.current && request === epoch.current) {
        setCurrent(next);
        setView('overview');
        setWelcome(false);
        setSecret(null);
      }
    },
    [setCurrent, scope, admin, wanted],
  );

 const boot=useCallback(async()=>{
  const generation=++bootEpoch.current;const valid=()=>alive.current&&generation===bootEpoch.current;
  setLoading(true);setError('');setStale(false);setList([]);setCurrent(null);setSecret(null);setPendingWorkspace(null);setAccountSession(false);setAccountInfo(null);setStatus(null);
  try{
   const s=await net.status();if(!valid())return;setStatus(s);
   const account=await getAccountSession().catch(e=>{if(s.ready&&s.authenticated&&s.mode!=='local-development')throw e;return null});
   if(!valid())return;
   if(s.ready&&s.authenticated&&s.mode!=='local-development'&&account?.ready===false)throw Error('Account service is temporarily unavailable.');
   setAccountSession(!!account?.authenticated);setAccountInfo(account);
   if(account?.mfaEnabled&&account.account?.emailVerified&&(admin||account.account.mfa?.enrolled)&&(!account.account.mfa?.verified||manageSecurity))return;
   if(s.ready&&s.authenticated&&(admin||account?.authenticated||s.mode==='local-development')){
    const found=await net.list(scope);if(!valid())return;
    const ws=found.workspaces.filter(x=>admin?x.role==='admin':x.role!=='admin'&&(!wanted||x.role===wanted));setList(ws);
    const selected=explicitWorkspace?ws.find(x=>x.id===explicitWorkspace):ws[0];
    if(selected){
     const next=await net.get(selected.id,scope);if(!valid())return;
     if((admin&&next.workspace.member.role!=='admin')||(!admin&&(next.workspace.member.role==='admin'||(wanted&&next.workspace.member.role!==wanted))))throw Error('This is not the selected authorized role.');
     setCurrent(next);setView('overview');setWelcome(false);
    }else{
     setWelcome(true);
     if(!admin){
      const mine=await net.collectPages<{workspaceId:string;application:{status:string;role:string}|null}>('/api/network/applications','applications').catch(()=>null);if(!valid())return;
      const candidates=mine?.filter(a=>a.application?.status==='pending'&&(!wanted||a.application.role===wanted)&&(!explicitWorkspace||a.workspaceId===explicitWorkspace))||[];
      if(candidates.length===1)setPendingWorkspace(candidates[0].workspaceId);
     }
    }
   }
  }catch(e){if(valid())setError(e instanceof Error?e.message:'Unable to reach workspace')}
  finally{if(valid())setLoading(false)}
 },[scope,admin,wanted,explicitWorkspace,setCurrent,manageSecurity]);
 useEffect(()=>{alive.current=true;void boot();return()=>{alive.current=false;bootEpoch.current++;epoch.current++}},[boot]);
 const refresh=useCallback(async()=>{if(locked.current||refreshing.current||!current.current)return;refreshing.current=true;const id=current.current.workspace.id,original=current.current;try{const result=await net.get(id,scope);if(!locked.current&&current.current===original&&result.revision>=original.revision){setCurrent(result);setStale(false)}}catch(e){if(current.current===original&&e instanceof net.ApiError&&[401,403,404].includes(e.status)){setCurrent(null);setSecret(null);setList([]);setWelcome(true);setStale(false);if(e.status===401){setAccountSession(false);setAccountInfo(null);setPendingWorkspace(null);setStatus(previous=>previous?{...previous,authenticated:false}:previous);toast.error('Your session or security verification expired. Sign in or verify again.');void boot()}else {try{await reloadList()}catch(err){setError(err instanceof Error?err.message:'Unable to reload authorized workspaces.')}toast.error('Workspace access changed. Choose another authorized workspace.')}}else if(current.current===original){setStale(true)}}finally{refreshing.current=false}},[setCurrent,reloadList,scope,boot]);
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 12000);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const runCommand: Act = async (name, payload) => {
    const original = current.current;
    if (!original || locked.current) return false;
    // Privacy-safe GPS stop must remain available even when a different business
    // command is uncertain. GPS telemetry is ephemeral and already rate-limited.
    if(name==='tracking.location'||name==='tracking.stop'){
      locked.current=true;setBusy(true);
      try{const next=await net.action(original,name,payload);if(current.current?.workspace.id===next.workspace.id)setCurrent(next);return true}
      catch{try{const fresh=await net.get(original.workspace.id,scope);if(current.current?.workspace.id===fresh.workspace.id)setCurrent(fresh)}catch{}return false}
      finally{locked.current=false;setBusy(false)}
    }
    const saved=getMarker(original),prior=attempt.current;
    const sameScope=prior?.workspaceId===original.workspace.id&&prior?.memberId===original.workspace.member.id;
    const pending=saved|| (sameScope&&prior?markerOf(prior):null);
    if(pending && (!sameScope||prior?.id!==pending.id||!sameIntent(prior,name,payload))){
      setPendingCommand(pending);toast.error(t('Review the pending action before submitting another action. Retry uses the original details.'));return false;
    }
    if(!navigator.onLine){toast.error(t('You are offline. Reconnect before submitting.'));return false;}
    const command=pending&&prior?prior:net.prepareAction(original,name,payload);
    if(!pending&&!saveMarker(original,command)){toast.error(t('Private command recovery storage unavailable. No action was sent.'));return false;}
    attempt.current=command;
    setPendingCommand(markerOf(command));
    locked.current = true;
    setBusy(true);
    try {
      const next = await net.sendCommand(command);
      if(!next?.workspace||typeof next.revision!=='number'||next.workspace.id!==original.workspace.id||next.workspace.member.id!==original.workspace.member.id)throw new Error('The server returned an incomplete or mismatched response.');
      clearMarker(original,command.id); attempt.current=null; setPendingCommand(null);
      if (current.current?.workspace.id !== next.workspace.id) return false;
      setCurrent(next);
      if (next.result?.inviteCode) {
        setSecret({
          title: 'One-time invitation',
          value: next.result.inviteCode,
          note: `Workspace ID: ${next.workspace.id} · Expires ${formatDate(next.result.expiresAt)}. Share privately with the intended participant.`,
        });
      }
      if (next.result?.claimReference) {
        setSecret({
          title: 'Private assisted-intake claim',
          value: next.result.claimReference,
          assisted:{network:next.workspace.id,expires:next.result.claimExpiresAt},
          note: `Give the reference and workspace ID ${next.workspace.id} privately to the recipient. They can visit /assisted without an account. Expires ${formatDate(next.result.claimExpiresAt)}.`,
        });
      }
      if (next.result?.deliveryCode) {
        setSecret({
          title: 'One-time receipt code',
          value: next.result.deliveryCode,
          note: `Share this only with the assigned rider after physically receiving the supplies. Expires ${formatDate(next.result.expiresAt)}.`,
        });
      }
      if (name === 'request.match' && typeof next.result?.remaining === 'number' && next.result.remaining > 0) {
        toast.info(`${next.result.remaining} unit(s) still unmatched. Check Need Radar or reconfirm stock.`);
      } else if (name !== 'tracking.location') {
        toast.success(t(toastMessages[name] || 'Saved to live workspace'));
      }
      return true;
    } catch (e) {
      // A transport failure is not proof that a write failed. A committed
      // command must be reconciled before a fresh ID can ever be generated.
      let definitive=e instanceof net.ApiError&&!e.uncertain&&e.status>=400&&e.status<500&&![401,403,408,425,429].includes(e.status);
      if(e instanceof net.ApiError&&e.status===409){
        try{
          const receipt=await net.commandStatus(original.workspace.id,command.id);
          if(receipt.outcome!=='unknown'){
            const next=await net.get(original.workspace.id,scope);
            clearMarker(original,command.id);attempt.current=null;setPendingCommand(null);
            if(current.current?.workspace.id===next.workspace.id)setCurrent(next);
            if(receipt.secretNotReplayable){toast.warning(t('Action recorded. Private code cannot be recovered; use authorized reissue or recovery.'));setPanelEpoch(x=>x+1);return true;}
            if(receipt.outcome==='committed'){toast.success(t('Original action was already recorded. No duplicate created.'));return true;}
            toast.warning(t('Original action was recorded but the result requires review.'));setPanelEpoch(x=>x+1);return false;
          }
        }catch{definitive=false;/* uncertain until confirmed */}
      }
      if(definitive&&!pending){clearMarker(original,command.id);attempt.current=null;setPendingCommand(null);}
      else {setPendingCommand(markerOf(command));toast.warning(t('Outcome not confirmed. Retry the same action or check its status.'));}
      toast.error(e instanceof Error ? e.message : 'Action failed');
      if(e instanceof net.ApiError&&e.status===401){void boot();}
      if (e instanceof net.ApiError && (e.status === 409 || e.revision !== undefined)) {
        try {
          if (current.current?.workspace.id === original.workspace.id) {
            setCurrent(await net.get(original.workspace.id, scope));
          }
        } catch {
          /* ignore */
        }
      }
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const run:Act=async(name,payload)=>{
    const snapshot=current.current;
    if(!snapshot)return false;
    // Web Locks serializes initiating the same workspace/member action across
    // tabs when supported, without retaining any payload outside memory.
    if(navigator.locks&&name!=='tracking.stop'&&name!=='tracking.location'){
      return navigator.locks.request('madadmesh-command:'+snapshot.workspace.id+':'+snapshot.workspace.member.id,{ifAvailable:true},lock=>{
        if(!lock){toast.error(t('Another tab is submitting an action. Wait and review its outcome.'));return false}
        if(current.current?.workspace.id!==snapshot.workspace.id||current.current.workspace.member.id!==snapshot.workspace.member.id)return false;
        return runCommand(name,payload);
      });
    }
    return runCommand(name,payload);
  };

  async function reconcilePending(){
    const original=current.current;
    if(!original||locked.current)return;
    const marker=getMarker(original);if(!marker)return;
    locked.current=true;setBusy(true);
    try{
      const receipt=await net.commandStatus(original.workspace.id,marker.id);
      if(receipt.outcome==='unknown'){
        toast.warning(t('No confirmed result yet. Retry the identical action if available; otherwise ask the coordinator to review before starting a new action.'));return;
      }
      const next=await net.get(original.workspace.id,scope);
      clearMarker(original,marker.id);attempt.current=null;setPendingCommand(null);setCurrent(next);setPanelEpoch(x=>x+1);
      toast.info(receipt.secretNotReplayable?'Action recorded. Use authorized code recovery or reissue.':receipt.outcome==='committed'?'Original action already recorded.':'Recorded outcome requires review.');
    }catch{toast.error(t('Unable to confirm the original action. No new action was sent.'));}
    finally{locked.current=false;setBusy(false);}
  }

  const createOrJoin = async (operation: () => Promise<net.Snapshot>) => {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    try {
      const next = await operation();
      if (admin && next.workspace.member.role !== 'admin') {
        throw Error('Coordinator permission required.');
      }
      if (!admin && next.workspace.member.role === 'admin') {
        throw Error('Coordinator permission belongs in the separate admin portal.');
      }
      if (!admin && wanted && next.workspace.member.role !== wanted) {
        location.assign(
          '/portal?' + new URLSearchParams({ apply: next.workspace.member.role, workspace: next.workspace.id }),
        );
        return true;
      }
      setCurrent(next);
      setView('overview');
      setWelcome(false);
      setSecret(null);
      await reloadList();
      toast.success(t('Workspace ready'));
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to open workspace');
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const w = snapshot?.workspace;
  const role = w?.member.role;
  const nav: View[] = role
    ? w?.pilot?.workerAuthorized && !allowedByRole[role].includes('pilot')
      ? [...allowedByRole[role], 'pilot']
      : allowedByRole[role]
    : [];
  const currentView: View = nav.includes(view) ? view : 'overview';
  const mobileBottomNav = role && ['citizen', 'rider'].includes(role) ? nav.slice(0, 4) : [];

  // Count badges on key sidebar items
  const badgeCount = (v: View): number => {
    if (!w) return 0;
    if (v === 'allocations') return w.allocations.filter((a) => a.status === 'reserved').length;
    if (v === 'missions') return w.missions.filter((m) => ['offered', 'accepted', 'picked-up','awaiting-reassignment'].includes(m.status)).length;
    if (v === 'radar') return w.radar?.summary.overdueRequests || 0;
    if (v === 'donations') return w.donationIntents?.filter((d) => d.status === 'intent-recorded').length || 0;
    return 0;
  };

  if (
    !loading && !error && status?.ready &&
    accountInfo?.authenticated &&
    accountInfo.verificationRequired &&
    !accountInfo.account?.emailVerified &&
    accountInfo.account
  ) {
    return (
      <VerificationPending
        accountEmail={accountInfo.account.email}
        admin={admin}
        mailConfigured={accountInfo.mailConfigured}
      />
    );
  }
  if(!loading&&!error&&accountInfo?.mfaEnabled&&accountInfo.account?.emailVerified&&(admin||accountInfo.account.mfa?.enrolled)&&(!accountInfo.account.mfa?.verified||manageSecurity)){
    return <MfaGate session={accountInfo} manage={manageSecurity} admin={admin}/>;
  }
  if (!loading && !error && status?.authenticated && pendingWorkspace && !admin) {
    return <PendingApplicationPage workspaceId={pendingWorkspace} onBack={() => setPendingWorkspace(null)} />;
  }
  if (!loading && !error && status?.ready && (!status.authenticated || (!admin && !accountSession && status.mode !== 'local-development'))) {
    return <AuthPage admin={admin} />;
  }

  return (
    <div
      className={`mm-shell ${collapsed ? 'mm-shell--collapsed' : ''} ${mobileBottomNav.length ? 'mm-has-bottom-nav' : ''}`}
    >
      <a className="mm-skip" href="#mm-main">{t("Skip to content")+" "}</a>

      {menuOpen && (
        <button
          type="button"
          className="mm-menu-backdrop"
          aria-label={t("Close navigation menu")}
          onClick={() => setMenuOpen(false)}
        />
      )}

      <aside id="workspace-drawer" inert={narrow&&!menuOpen} aria-hidden={narrow&&!menuOpen?true:undefined} className={`mm-sidebar ${menuOpen ? 'mm-sidebar--open' : ''}`} aria-label={t("Workspace sidebar")}>
        <IconButton
          label={t("Close menu")}
          buttonRef={closeButton}
          className="mm-mobile-close"
          onClick={() => setMenuOpen(false)}
        >
          <X size={18} />
        </IconButton>

        <a href="/" className="mm-sidebar-brand">
          <BrandMark size={34} dark />
          {!collapsed && (
            <span className="mm-sidebar-brand-text">
              <strong>
                Madad<span>Mesh</span>
              </strong>
              <small>{admin ? t("Administration") : t("Participant")}</small>
            </span>
          )}
        </a>

        {!collapsed && w && (
          <>
            <span className="mm-sidebar-label">{t("Workspace")}</span>
            <select
              className="mm-workspace-select"
              aria-label={t("Switch workspace")}
              value={welcome ? '' : w.id}
              disabled={busy}
              onChange={(e) => {
                if (!e.target.value) {
                  setWelcome(true);
                  return;
                }
                void load(e.target.value).catch((err) => toast.error(err.message));
              }}
            >
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
              <option value="">{admin ? t("Create another…") : t("Apply or join another…")}</option>
            </select>
          </>
        )}

        <nav className="mm-sidebar-nav" aria-label={t("Workspace sections")}>
          {nav.map((v) => {
            const Icon = navIcons[v];
            const active = currentView === v && !welcome;
            const count = badgeCount(v);
            return (
              <button
                key={v}
                type="button"
                className={`mm-nav-item ${active ? 'mm-nav-item--active' : ''}`}
                disabled={busy}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? t(navLabels[v]) : undefined}
                onClick={() => {
                  setView(v);
                  setWelcome(false);
                  setMenuOpen(false);
                }}
              >
                <Icon size={18} aria-hidden="true" />
                {!collapsed && <span className="mm-nav-item-label">{t(navLabels[v])}</span>}
                {!collapsed && count > 0 && <span className="mm-nav-count">{count}</span>}
              </button>
            );
          })}
        </nav>

        <div className="mm-sidebar-foot">
          {!collapsed && (
            <div className="mm-integrity-box">
              <ShieldCheck size={17} aria-hidden="true" />
              <div>
                <strong>{status?.mode === 'local-development' ? t("Local test mode") : t("Live data only")}</strong>
                <p>
                  {status?.mode === 'local-development'
                    ? t("Isolated dev records only.")
                    : t("No fabricated impact or sample records.")}
                </p>
              </div>
            </div>
          )}

          {!collapsed && !admin && (
            <div style={{ display: 'grid', gap: '0.2rem' }}>
              <a className="mm-sidebar-link" href="/">
                <span>{t("Public website")}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
              <a className="mm-sidebar-link" href="/login">
                <span>{t("Switch role")}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
          )}

          {!collapsed && status?.mode === 'local-development' && (
            <a className="mm-sidebar-link" href="/sandbox">
              <span>{t("Developer sandbox")}</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}

          {accountSession ? (
            <Button
              size="sm"
              variant="ghost-dark"
              full
              onClick={() =>
                void signOutAccount()
                  .then(() => location.assign(admin ? '/admin' : '/'))
                  .catch((e) => toast.error(e.message))
              }
            >
              {collapsed ? t("Out") : t("Sign out")}
            </Button>
          ) : (
            status?.mode === 'live' &&
            status.authenticated && (
              <a
                className="mm-btn mm-btn--ghost-dark mm-btn--sm mm-btn--full"
                href="/signout-with-chatgpt?return_to=%2Fadmin"
                target="_top"
              >
                {collapsed ? t("Out") : t("Sign out")}
              </a>
            )
          )}
        </div>
      </aside>

      <div className="mm-main">
        <header className="mm-topbar">
          <div className="mm-topbar-left">
            <IconButton
              label={t("Toggle navigation menu")}
              buttonRef={menuButton}
              expanded={menuOpen}
              controls="workspace-drawer"
              className="mm-mobile-toggle"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Menu size={19} />
            </IconButton>
            <IconButton
              label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
              className="mm-collapse-btn"
              onClick={() => setCollapsed((v) => !v)}
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </IconButton>
            <Breadcrumb
              items={[
                w ? w.name : 'MadadMesh',
                w && !welcome ? t(navLabels[currentView]) : 'Get started',
              ]}
            />
          </div>

          <div className="mm-topbar-right">
            {admin&&accountInfo?.mfaEnabled&&<a className="mm-btn mm-btn--secondary mm-btn--sm" href="/admin?security=1">{t("Security")}</a>}
            <span className={`mm-conn ${status?.ready ? 'mm-conn--online' : ''}`}>
              <span className="mm-conn-dot" aria-hidden="true" />
              <span className="mm-conn-text">
                {status?.mode === 'local-development'
                  ? t("Local test")
                  : status?.ready
                    ? t("Connected")
                    : t("Checking…")}
              </span>
            </span>
            {w && (
              <IconButton label={t("Refresh workspace")} disabled={busy} onClick={() => void refresh()}>
                <RefreshCw size={16} />
              </IconButton>
            )}
          </div>
        </header>

        <main id="mm-main" className="mm-content" tabIndex={-1}>
          {!online&&<Banner tone="warn" role="status">{t("Offline. Reconnect before submitting; displayed data may be stale.")}</Banner>}
          {pendingCommand&&w&&!busy&&<Banner tone="warn" role="status" title={t("Action outcome not confirmed")}>
            <p>{t("Do not create a second request. Retry the original action with unchanged details, or check its status. A lost connection may mean the action was already saved.")}</p>
            <Button size="sm" variant="secondary" disabled={busy||!online} onClick={()=>void reconcilePending()}>{t("Check original action status")}</Button>
            {attempt.current?.id===pendingCommand.id&&<Button size="sm" variant="secondary" disabled={busy||!online} onClick={()=>{const a=attempt.current;if(a)void run(a.action,a.body.payload as Record<string,unknown>).then(ok=>{if(ok)setPanelEpoch(x=>x+1)})}}>{t("Retry same action")}</Button>}
          </Banner>}
          {stale&&w&&<Banner tone="warn" role="status">{t("Could not refresh workspace. Displayed records may be stale. Refresh before coordinating new actions.")}</Banner>}
          {loading ? (
            <Card title={t("Connecting to MadadMesh")}>
              <div style={{ display: 'grid', gap: '0.75rem' }}>
                <p className="mm-record-meta">
                  <Cloud size={17} aria-hidden="true" />{t("Loading authenticated workspace…")+" "}</p>
                <SkeletonBlock height={36} width="45%" />
                <SkeletonBlock height={110} />
              </div>
            </Card>
          ) : error ? (
            <Card title={t("Connection problem")}>
              <Banner tone="error" role="alert">
                {error}
              </Banner>
              <div>
                <Button onClick={() => void boot()}>{t("Retry connection")}</Button>
              </div>
            </Card>
          ) : !status?.ready ? (
            <Card title={t("Live database unavailable")}>
              <Banner tone="warn">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <WifiOff size={16} aria-hidden="true" />{t("No records can be saved until the server database is configured.")+" "}</span>
              </Banner>
              <div>
                <Button onClick={() => void boot()}>{t("Retry")}</Button>
              </div>
            </Card>
          ) : !status.authenticated ? (
            <AuthPage admin={admin} />
          ) : !w || welcome ? (
            <div className="mm-stack">
              <div className="mm-role-banner">
                <div>
                  <div className="mm-role-banner-kicker">
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span>{admin ? t("Coordinator Setup") : t("Participant Onboarding")}</span>
                  </div>
                  <h2>{admin ? t("Coordinator administration") : t("Join your community network")}</h2>
                  <p>
                    {admin
                      ? t("Create an authorized workspace using the private coordinator setup code, or open an existing workspace.")
                      : t("Submit an application for coordinator review, or join immediately with a one-time private invitation.")}
                  </p>
                </div>
              </div>

              {admin ? (
                <Card
                  title={t("Create coordinator workspace")}
                  subtitle={t("Requires the private coordinator setup code.")}
                >
                  <Form
                    busy={busy}
                    button={t("Create coordinator workspace")}
                    submit={(f) => createOrJoin(() => net.create(str(f, 'name'), str(f, 'setup')))}
                  >
                    <Field label={t("Workspace name")}>
                      <Input name="name" placeholder={t("Your community or organization")} maxLength={80} required />
                    </Field>
                    <Field label={t("Private coordinator setup code")}>
                      <Input
                        name="setup"
                        type="password"
                        required={status.mode !== 'local-development'}
                        maxLength={256}
                      />
                    </Field>
                  </Form>
                </Card>
              ) : (
                <div className="mm-split">
                  <ApplicationDesk
                    onPending={setPendingWorkspace}
                    onJoined={(id, approvedRole) => {
                      if (approvedRole === 'admin') {
                        toast.error('Use the separate coordinator panel.');
                        return;
                      }
                      if (approvedRole !== wanted) {
                        location.assign(
                          '/portal?' + new URLSearchParams({ apply: approvedRole, workspace: id }),
                        );
                        return;
                      }
                      void reloadList()
                        .then(() => load(id))
                        .catch((e) => toast.error(e.message));
                    }}
                  />
                  <Card
                    title={t("Join with private invitation")}
                    subtitle={t("Use the workspace ID and one-time code issued by your coordinator.")}
                  >
                    <Form
                      busy={busy}
                      button={t("Join workspace")}
                      submit={(f) => createOrJoin(() => net.join(str(f, 'id'), str(f, 'code')))}
                    >
                      <Field label={t("Workspace ID")}>
                        <Input name="id" maxLength={36} required />
                      </Field>
                      <Field label={t("One-time invitation code")}>
                        <Input name="code" maxLength={32} required />
                      </Field>
                    </Form>
                  </Card>
                </div>
              )}

              {list.length > 0 && (
                <Card title={t("Existing workspaces")}>
                  {list.map((x) => (
                    <article className="mm-record" key={x.id}>
                      <div className="mm-record-main">
                        <strong>{x.name}</strong>
                        <p className="mm-record-meta">{formatTitle(x.role)}</p>
                      </div>
                      <Button size="sm" disabled={busy} onClick={() => void load(x.id)}>{t("Open workspace")+" "}</Button>
                    </article>
                  ))}
                </Card>
              )}
            </div>
          ) : (
            <motion.div
              key={`${w.id}-${currentView}-${panelEpoch}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="mm-stack"
            >
              <PageHeader
                kicker={tm("CodeStorm Karachi · Revision {0}",[snapshot?.revision])}
                title={t(navLabels[currentView])}
                subtitle={tm("{0} · Authorized as {1}",[w.name,formatTitle(w.member.role)])}
                action={<StatusBadge value={w.member.role} />}
              />

              {status.mode === 'local-development' && (
                <Banner tone="warn">{t("Local testing mode. Simulated local identities and records are not real-world impact or production authentication.")+" "}</Banner>
              )}

              {currentView === 'overview' && (
                <RoleOverview w={w} nav={nav} onNavigate={(v) => setView(v)} />
              )}
              {currentView === 'radar' && (
                <NeedRadarView w={w} busy={busy} act={run} onNavigate={(v) => setView(v)} />
              )}
              {currentView === 'participants' && (
                <div className="mm-stack">
                  <AdminApplications w={w} act={run} busy={busy} />
                  <ApprovalMailPanel w={w} act={run} busy={busy} />
                  <ParticipantsPanel w={w} act={run} busy={busy} />
                </div>
              )}
              {currentView === 'inventory' && <InventoryPanel w={w} act={run} busy={busy} />}
              {currentView === 'requests' && <RequestsPanel w={w} act={run} busy={busy} />}
              {currentView === 'allocations' && <AllocationsPanel w={w} act={run} busy={busy} />}
              {currentView === 'missions' && <MissionsPanel w={w} act={run} busy={busy} />}
              {currentView === 'sponsorship' && <SponsorshipPanel w={w} act={run} busy={busy} />}
              {currentView === 'activity' && <ActivityPanel w={w} />}
              {currentView === 'tracking' && (
                <TrackingView w={w} act={run} busy={busy} refresh={refresh} />
              )}
              {currentView === 'donations' && <DonationsInboxPanel w={w} act={run} busy={busy} />}
              {w.apiVersion===2&&(({requests:['requests'],allocations:['allocations'],missions:['missions'],participants:['providers','riders'],sponsorship:['pledges'],activity:['events'],pilot:['intakes']} as Record<string,string[]>)[currentView]||[]).filter(resource=>(w.historyCounts?.[resource]||0)>0).map(resource=><HistoryPanel key={w.id+'-'+resource} workspaceId={w.id} resource={resource} count={w.historyCounts?.[resource]||0}/>)}
              {currentView === 'pilot' && (
                <PilotSafeguardsView
                  pilot={w.pilot}
                  role={w.member.role}
                  entityId={w.member.entityId}
                  memberId={w.member.id}
                  members={w.members}
                  act={run}
                  busy={busy}
                />
              )}
            </motion.div>
          )}
        </main>

        <footer className="mm-footer">
          <span>{t("MadadMesh v0.9.1 · Dignified, privacy-preserving aid coordination")}</span>
          <span>{t("Early pilot · No automated payments")}</span>
        </footer>
      </div>

      {w && !welcome && mobileBottomNav.length > 0 && (
        <nav className="mm-mobile-bottom-nav" aria-label={t("Quick mobile navigation")}>
          {mobileBottomNav.map((v) => {
            const Icon = navIcons[v];
            const active = currentView === v;
            return (
              <button
                key={v}
                type="button"
                className={active ? 'active' : ''}
                aria-current={active ? 'page' : undefined}
                onClick={() => setView(v)}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{t(navLabels[v])}</span>
              </button>
            );
          })}
        </nav>
      )}

      <Toaster position="bottom-right" richColors closeButton />
      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </div>
  );
}
