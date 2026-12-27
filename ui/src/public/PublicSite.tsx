import {APP_VERSION} from '../version';
import {t,useLocale,tm} from "../i18n/index";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Box,
  CheckCircle2,
  ClipboardCheck,
  HandHeart,
  HeartHandshake,
  Lock,
  MapPin,
  Menu,
  PackageCheck,
  ShieldCheck,
  Truck,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { Banner, BrandMark, Field, Input, SkeletonBlock, StatTile, StatusBadge, formatMoney } from '../components/ui';
import {collectPages} from '../api';
import './public.css';

const NetworkScene3D = lazy(() => import('../components/NetworkScene3D'));

type Category =
  | 'ration packs'
  | 'bottled water'
  | 'hygiene kits'
  | 'blankets'
  | 'school kits'
  | 'delivery fees'
  | 'general operations';

const categories: { name: Category; label: string; group: 'essential' | 'support'; description: string }[] = [
  { name: 'ration packs', label: 'Ration packs', group: 'essential', description: 'Household dry-food parcels counted per sealed pack.' },
  { name: 'bottled water', label: 'Bottled water', group: 'essential', description: 'Drinking water containers tracked in individual units.' },
  { name: 'hygiene kits', label: 'Hygiene kits', group: 'essential', description: 'Personal and household sanitation essentials.' },
  { name: 'blankets', label: 'Blankets', group: 'essential', description: 'Warmth and household shelter support.' },
  { name: 'school kits', label: 'School kits', group: 'essential', description: 'Basic learning supplies for students.' },
  { name: 'delivery fees', label: 'Delivery support', group: 'support', description: 'Agreed rider fee quotes for local community missions.' },
  { name: 'general operations', label: 'Network operations', group: 'support', description: 'Coordination support for participating hubs.' },
];

type PublicNetwork = {
  id: string;
  name: string;
  impact: {
    requests: number;
    verifiedDeliveries: number;
    categories: { category: string; delivered: number }[];
  };
};

type PendingContribution={networkId:string;networkName:string;submissionId:string;allocations:{category:Category;amountPkr:number}[];contact?:string;consent:true};
type ContributionReceipt={id:string;networkId:string;networkName:string;amountPkr:number};
type Role = 'citizen' | 'provider' | 'rider' | 'sponsor' | 'observer';

const roleCards = [
  {
    role: 'citizen' as Role,
    kicker: 'Households',
    title: 'Request essential support',
    description: 'Submit needs at an approved public handoff point, track allocation progress, and confirm actual receipt securely.',
    cta: 'Request aid',
    Icon: HandHeart,
  },
  {
    role: 'provider' as Role,
    kicker: 'NGOs & suppliers',
    title: 'Commit real inventory',
    description: 'Confirm actual on-hand stock every 24 hours, approve or decline reservations, and verify physical handoff to riders.',
    cta: 'Apply as provider',
    Icon: Warehouse,
  },
  {
    role: 'rider' as Role,
    kicker: 'Delivery partners',
    title: 'Carry out local missions',
    description: 'Accept assigned collections, optionally share live GPS while active, and verify receipt with the recipient’s one-time code.',
    cta: 'Apply as rider',
    Icon: Truck,
  },
  {
    role: 'sponsor' as Role,
    kicker: 'Individuals & teams',
    title: 'Record contribution pledges',
    description: 'Commit toward agreed delivery fee quotes and follow aggregate outcomes. Pledges never charge or process money.',
    cta: 'Apply as sponsor',
    Icon: HeartHandshake,
  },
  {
    role: 'observer' as Role,
    kicker: 'Institutions & oversight',
    title: 'Monitor aggregate coverage',
    description: 'Access category shortages, neighborhood summaries, and CSV exports without individual beneficiary records in the aggregate view.',
    cta: 'Request observer access',
    Icon: Activity,
  },
];

const workflowSteps = [
  {
    num: '01',
    Icon: HandHeart,
    title: 'Community need is submitted',
    description: 'A household or authorized assisted-intake worker records the item, quantity, and public community handoff point.',
  },
  {
    num: '02',
    Icon: Warehouse,
    title: 'Available provider stock is matched',
    description: 'Only approved providers with physically confirmed stock refreshed within 24 hours are eligible for matching.',
  },
  {
    num: '03',
    Icon: Box,
    title: 'Providers confirm reservations',
    description: 'Each allocated provider explicitly accepts or declines. Declines release stock and trigger deterministic fallback.',
  },
  {
    num: '04',
    Icon: Truck,
    title: 'Coordinator arranges a rider',
    description: 'Once fully reserved, a coordinator dispatches an active rider and tracks provider handoff attestations before pickup.',
  },
  {
    num: '05',
    Icon: ClipboardCheck,
    title: 'Receipt is recorded',
    description: 'The recipient issues a private expiring one-time code bound to actual received quantities—supporting partial receipts too.',
  },
  {
    num: '06',
    Icon: Activity,
    title: 'Aggregate data surfaces shortages',
    description: 'Need Radar aggregates unmatched demand and stale stock across neighborhoods without revealing private records.',
  },
];

const applyURL = (role: Role, id?: string) =>
  `/login?${new URLSearchParams({ role, mode: 'register', ...(id ? { workspace: id } : {}) })}`;

export default function PublicSite() {
  useLocale();
  const [networks, setNetworks] = useState<PublicNetwork[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const params = new URLSearchParams(location.search);
  const requestedWorkspace = params.get('workspace') || '';
  const requestedRole = roleCards.find((r) => r.role === params.get('apply'));
  const [selected, setSelected] = useState(requestedWorkspace);
  const [allocations, setAllocations] = useState<Partial<Record<Category, string>>>({});
  const [contact, setContact] = useState('');
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<ContributionReceipt | null>(null);
  const [error, setError] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [compact,setCompact]=useState(()=>matchMedia('(max-width: 760px)').matches);
  const [scene,setScene]=useState(false);
  useEffect(()=>{const media=matchMedia('(max-width: 760px)');const change=()=>setCompact(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[]);
  useEffect(()=>{const reveal=(hash=location.hash)=>{const id=hash.slice(1);const section=document.getElementById(id);const details=section?.querySelector('details.pub-compact');if(details instanceof HTMLDetailsElement)details.open=true;};const hashchange=()=>reveal();const clicked=(e:MouseEvent)=>{const target=e.target instanceof Element?e.target.closest('a[href^="#"]'):null;if(target)reveal(target.getAttribute('href')||'')};reveal();window.addEventListener('hashchange',hashchange);document.addEventListener('click',clicked);return()=>{window.removeEventListener('hashchange',hashchange);document.removeEventListener('click',clicked)}},[]);

  const [pending,setPending]=useState<PendingContribution|null>(null);
  const pendingRef=useRef<PendingContribution|null>(null),savingRef=useRef(false),selectedRef=useRef(requestedWorkspace);
  const [showAbandon,setShowAbandon]=useState(false);
  const formLocked=saving||!!pending;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const list=await collectPages<PublicNetwork>('/api/network/public','workspaces',controller.signal);
        setNetworks(list);
        setSelected((old) => { const next=list.some((x) => x.id === old) ? old : list.length === 1 ? list[0].id : ''; selectedRef.current=next; return next; });
        setState('ready');
      } catch {
        if (!controller.signal.aborted) setState('error');
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const network = networks.find((w) => w.id === selected);
  const amount = categories.reduce((n, c) => n + (Number(allocations[c.name]) || 0), 0);

 function chooseNetwork(id:string){
   if(savingRef.current||pendingRef.current)return;
   selectedRef.current=id;setSelected(id);setReceipt(null);setError('');
 }
 function discardUncertain(){
   if(savingRef.current)return;
   pendingRef.current=null;setPending(null);setShowAbandon(false);setError('');
   setReceipt(null);setAllocations({});setContact('');setConsent(false);
 }
 async function contribute(e:FormEvent<HTMLFormElement>){
   e.preventDefault();if(savingRef.current)return;
   setError('');setReceipt(null);setShowAbandon(false);
   let attempt=pendingRef.current;
   if(!attempt){
     const currentNetwork=networks.find(w=>w.id===selectedRef.current);
     if(!currentNetwork||!consent){setError('Select a network and confirm your contribution intent.');return;}
     const rows=categories.filter(c=>Number(allocations[c.name])>0).map(c=>({category:c.name,amountPkr:Number(allocations[c.name])}));
     if(rows.length===0||rows.some(r=>!Number.isInteger(r.amountPkr)||r.amountPkr<1||r.amountPkr>1000000)||amount>1000000){setError('Enter whole PKR amounts, totaling between 1 and 1,000,000.');return;}
     // No personally identifying data is written to browser storage.
     let submissionId:string;try{submissionId=crypto.randomUUID()}catch{setError('Secure contribution submission requires a modern browser on HTTPS.');return;}
     attempt={networkId:currentNetwork.id,networkName:currentNetwork.name,submissionId,allocations:rows,...(contact.trim()?{contact:contact.trim()}:{}),consent:true};
     pendingRef.current=attempt;setPending(attempt);
   }
   savingRef.current=true;setSaving(true);
   const controller=new AbortController(),timer=window.setTimeout(()=>controller.abort(),20000);
   try{
     const {networkId,networkName,...body}=attempt;
     const response=await fetch(`/api/network/public/${encodeURIComponent(networkId)}/donation`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
     let result:any;try{result=await response.json()}catch{throw new Error('The server response was interrupted.')}
     if(!response.ok){
       // A definitive validation/closed-network response does not create an
       // intention. Ambiguous server/transport/rate/conflict responses keep the
       // original attempt available for an idempotent retry.
       if([400,404,413,415,422].includes(response.status)||(response.status===409&&String(result.error||'').startsWith('Submission ID is already associated'))){
         pendingRef.current=null;setPending(null);
       }
       throw new Error(result.error||'Unable to save the contribution intent.');
     }
     const id=result.id||result.reference,submittedAmount=attempt.allocations.reduce((sum,row)=>sum+row.amountPkr,0);
     if(typeof id!=='string'||!id||result.paymentProcessing!==false||result.amountPkr!==submittedAmount)throw new Error('The contribution acknowledgement could not be confirmed.');
     // A receipt is inseparable from the network that actually received it.
     setReceipt({id,networkId,networkName,amountPkr:submittedAmount});
     pendingRef.current=null;setPending(null);
     if(selectedRef.current===networkId){setAllocations({});setContact('');setConsent(false);}
   }catch(err){
     const message=err instanceof Error?err.message:'Could not record your contribution intent.';
     setError(pendingRef.current?'The outcome is not confirmed. Retry the same contribution to avoid creating a duplicate. If the network is busy, wait before retrying.':message);
   }finally{window.clearTimeout(timer);savingRef.current=false;setSaving(false)}
 }
  return (
    <div className="pub-page">
      <a className="mm-skip" href="#pub-main">{t("Skip to main content")+" "}</a>

      <header className="pub-header">
        <div className="pub-wrap pub-nav-row">
          <a href="/" className="pub-brand" aria-label={t("MadadMesh home")}>
            <BrandMark size={38} />
            <span className="pub-brand-text">
              <strong>
                Madad<span>Mesh</span>
              </strong>
              <small>{t("Civic Aid Coordination")}</small>
            </span>
          </a>

          <nav className="pub-nav-links" aria-label={t("Primary")}>
            <a href="#workflow">{t("How it works")}</a>
            <a href="#categories">{t("Essentials")}</a>
            <a href="#activity">{t("Public activity")}</a>
            <a href="#participate">{t("Participate")}</a>
            <a href="#contribute">{t("Contribution intent")}</a>
          </nav>

          <div className="pub-nav-actions">
            <a className="mm-btn mm-btn--secondary pub-nav-desktop-cta" href="/assisted">{t("Assisted aid")+" "}</a>
            <a className="mm-btn mm-btn--ink pub-nav-desktop-cta" href="/login">{t("Sign in / Register")+" "}<ArrowUpRight size={15} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="pub-mobile-btn"
              aria-expanded={mobileMenu}
              aria-controls="pub-mobile-nav"
              onClick={() => setMobileMenu((v) => !v)}
            >
              {mobileMenu ? <X size={16} /> : <Menu size={16} />}
              <span>{mobileMenu ? t("Close") : t("Menu")}</span>
            </button>
          </div>
        </div>

        <nav
          id="pub-mobile-nav"
          className={`pub-mobile-drawer ${mobileMenu ? 'pub-mobile-drawer--open' : ''}`}
          aria-label={t("Mobile navigation")}
        >
          <a href="#workflow" onClick={() => setMobileMenu(false)}>{t("How it works")}</a>
          <a href="#categories" onClick={() => setMobileMenu(false)}>{t("Essential categories")}</a>
          <a href="#activity" onClick={() => setMobileMenu(false)}>{t("Public activity")}</a>
          <a href="#participate" onClick={() => setMobileMenu(false)}>{t("Participate")}</a>
          <a href="#contribute" onClick={() => setMobileMenu(false)}>{t("Contribution intent")}</a>
          <a href="/assisted" onClick={() => setMobileMenu(false)}>{t("Assisted aid lookup")}</a>
          <div style={{ paddingTop: '0.75rem' }}>
            <a className="mm-btn mm-btn--ink mm-btn--full" href="/login">{t("Sign in / Register")+" "}<ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
        </nav>
      </header>

      <main id="pub-main">
        {requestedRole && (
          <section className="pub-apply-banner">
            <div className="pub-wrap pub-apply-banner-inner">
              <div>
                <strong>{t("Continue your")+" "}{requestedRole.role}{t("application")}</strong>
                <p>{t("Use the coordinator’s link to register for review. Access requires coordinator approval.")}</p>
              </div>
              <a className="mm-btn mm-btn--primary" href={applyURL(requestedRole.role, requestedWorkspace)}>{t("Continue application")+" "}<ArrowUpRight size={15} />
              </a>
            </div>
          </section>
        )}

        {/* HERO */}
        <section className="pub-hero">
          <div className="pub-wrap pub-hero-grid">
            <div>
              <div className="pub-hero-kicker">
                <span className="pub-hero-kicker-dot" aria-hidden="true" />
                <span>{t("CodeStorm Karachi · Early Controlled Pilot")}</span>
              </div>
              <h1>{t("Aid coordination built for")+" "}<em>{t("accountable")}</em>{t("delivery.")+" "}</h1>
              <p className="pub-hero-lead">{t("MadadMesh connects household needs, physically confirmed provider inventory, local delivery riders, and receipt-verified handoffs inside one disciplined community network.")+" "}</p>
              <div className="pub-hero-ctas">
                <a className="mm-btn mm-btn--light mm-btn--lg" href={applyURL('citizen', selected)}>{t("Request essential aid")+" "}<ArrowUpRight size={17} aria-hidden="true" />
                </a>
                <a className="mm-btn mm-btn--ghost-dark mm-btn--lg" href="#workflow">{t("See how it works")+" "}<ArrowRight size={17} aria-hidden="true" />
                </a>
              </div>
              <div className="pub-quick-links"><a href="/assisted">{t("Assisted aid lookup")}</a><a href="/login">{t("Sign in / Register")}</a><a href="#contribute">{t("Contribution intent")}</a></div>
              <div className="pub-hero-meta">
                <span>
                  <ShieldCheck size={16} aria-hidden="true" />{t("Privacy-preserving public hubs")+" "}</span>
                <span>
                  <Lock size={16} aria-hidden="true" />{t("Role-authorized access")+" "}</span>
                <span>
                  <Activity size={16} aria-hidden="true" />{t("Zero invented impact")+" "}</span>
              </div>
            </div>

            <div className="pub-optional-scene">
              {scene?<Suspense
                fallback={
                  <div className="mm3d-shell" style={{ padding: '1rem', minHeight: 420, display: 'grid', placeItems: 'center' }}>
                    <span className="mono" style={{ fontSize: '0.75rem', color: '#b8c7d2' }}>{t("Loading interactive network model…")+" "}</span>
                  </div>
                }
              >
                <NetworkScene3D />
              </Suspense>:<div className="pub-static-workflow"><strong>{t("Request → Match → Deliver → Confirm")}</strong><p>{t("See how aid moves through an approved network.")}</p><button type="button" className="mm-btn mm-btn--ghost-dark" onClick={()=>setScene(true)}>{t("Explore interactive workflow")}</button></div>}
              <p className="mm3d-caption">{t("Abstract 3D workflow diagram showing how coordination stages connect. Not a live GPS map.")+" "}</p>
            </div>
          </div>
        </section>

        {/* PRINCIPLES BAR */}
        <div className="pub-principles">
          <div className="pub-wrap pub-principles-grid">
            <div className="pub-principle">
              <PackageCheck size={19} aria-hidden="true" />
              <span>{t("24-hour stock confirmation")}</span>
            </div>
            <div className="pub-principle">
              <MapPin size={19} aria-hidden="true" />
              <span>{t("Approved public handoff hubs")}</span>
            </div>
            <div className="pub-principle">
              <ShieldCheck size={19} aria-hidden="true" />
              <span>{t("Quantity-bound receipt codes")}</span>
            </div>
            <div className="pub-principle">
              <Activity size={19} aria-hidden="true" />
              <span>{t("Aggregate-only public reporting")}</span>
            </div>
          </div>
        </div>

        {/* 01 / WORKFLOW + EDITORIAL PHOTOGRAPHY */}
        <section id="workflow" className="pub-section">
          <details className="pub-compact" open={!compact}><summary>{t("How it works")}</summary>
          <div className="pub-wrap">
            <div className="pub-section-head">
              <div>
                <p className="pub-eyebrow">
                  <span className="mono">01 /</span>
                  <span>{t("Coordination Workflow")}</span>
                </p>
                <h2>{t("From submitted need to verified receipt.")}</h2>
              </div>
              <p>{t("MadadMesh is not a donation listing board. Every stage records explicit participant action so coordinators know what is reserved, collected, confirmed, or still short.")+" "}</p>
            </div>

            <div className="pub-photo-grid">
              <figure className="pub-figure pub-figure-hero">
                <img
                  src="/assets/hero-coordination.jpg"
                  alt={t("Sunlit community courtyard prepared with neatly organized unmarked ration parcels, water containers, and a coordination table")}
                  width={1376}
                  height={768}
                  loading="lazy"
                />
                <figcaption>{t("Illustrative design photograph: calm community coordination courtyard setting. Not an active MadadMesh distribution site.")+" "}</figcaption>
              </figure>
              <figure className="pub-figure pub-figure-side">
                <img
                  src="/assets/supply-preparation.jpg"
                  alt={t("Community volunteers neatly organizing unmarked ration boxes and folded wool blankets on clean shelving")}
                  width={1200}
                  height={900}
                  loading="lazy"
                />
                <figcaption>{t("Illustrative design photograph: preparing supplies and confirming actual counts. Not a real MadadMesh operation.")+" "}</figcaption>
              </figure>
            </div>

            <div className="pub-steps-grid">
              {workflowSteps.map(({ num, Icon, title, description }) => (
                <article className="pub-step-card" key={num}>
                  <div className="pub-step-top">
                    <span className="pub-step-num">{num}</span>
                    <Icon size={20} className="pub-step-icon" aria-hidden="true" />
                  </div>
                  <h3>{t(title)}</h3>
                  <p>{t(description)}</p>
                </article>
              ))}
            </div>
          </div>
        </details>
        </section>

        {/* 02 / ESSENTIAL CATEGORIES */}
        <section id="categories" className="pub-section pub-section--cream">
          <details className="pub-compact" open={!compact}><summary>{t("Essential categories")}</summary>
          <div className="pub-wrap">
            <div className="pub-section-head">
              <div>
                <p className="pub-eyebrow">
                  <span className="mono">02 /</span>
                  <span>{t("Essential Categories")}</span>
                </p>
                <h2>{t("Clear units. Never added together.")}</h2>
              </div>
              <p>{t("Ration packs, water containers, hygiene kits, blankets, and school kits are tracked strictly in their own units so shortage reports stay honest and actionable.")+" "}</p>
            </div>

            <div className="pub-cat-list">
              {categories.map((c) => (
                <div className="pub-cat-item" key={c.name}>
                  <span className="pub-cat-tag">
                    {c.group === 'essential' ? t("Essential item") : t("Support intent")}
                  </span>
                  <strong>{t(c.label)}</strong>
                  <span>{t(c.description)}</span>
                </div>
              ))}
            </div>
          </div>
        </details>
        </section>

        {/* 03 / PUBLIC AGGREGATE ACTIVITY */}
        <section id="activity" className="pub-section">
          <details className="pub-compact" open={!compact}><summary>{t("Public activity")}</summary>
          <div className="pub-wrap">
            <div className="pub-section-head">
              <div>
                <p className="pub-eyebrow">
                  <span className="mono">03 /</span>
                  <span>{t("Public Aggregate Activity")}</span>
                </p>
                <h2>{t("Real workspace records only.")}</h2>
              </div>
              <p>{t("Figures below come directly from participating networks that choose to publish aggregate totals. Zero fabricated beneficiaries, partners, or success percentages are shown.")+" "}</p>
            </div>

            {state === 'loading' ? (
              <div className="mm-card">
                <div className="mm-card-body">
                  <SkeletonBlock height={28} width="35%" />
                  <SkeletonBlock height={88} />
                </div>
              </div>
            ) : state === 'error' ? (
              <Banner tone="warn" title={t("Public activity is temporarily unavailable")} role="status">{t("We do not display cached or unverified figures. Please check back later.")+" "}</Banner>
            ) : networks.length === 0 ? (
              <div className="pub-impact-empty" role="status">
                <div>
                  <StatusBadge value="early pilot" tone="info" label={t("Controlled pilot")} />
                  <h3 style={{ marginTop: '0.75rem' }}>{t("Awaiting published network activity")}</h3>
                  <p>{t("No participating coordinator workspace has published aggregate figures yet. Once real participants join and publish their network, verified counts will appear here automatically.")+" "}</p>
                </div>
                <a className="mm-btn mm-btn--secondary" href="/login">{t("Join or sign in")+" "}<ArrowUpRight size={15} />
                </a>
              </div>
            ) : (
              <div className="mm-stack">
                <div style={{ maxWidth: 420 }}>
                  <Field label={t("Participating network")}>
                    <select
                      className="mm-select"
                      value={selected}
                      onChange={(e) => chooseNetwork(e.target.value)} disabled={formLocked}
                    >
                      <option value="">{t("Choose a participating network")}</option>
                      {networks.map((x) => (
                        <option value={x.id} key={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                {network && (
                  <>
                    <div className="mm-stat-strip mm-stat-strip--3">
                      <StatTile
                        label={t("Recorded aid requests")}
                        value={network.impact.requests.toLocaleString()}
                        icon={<HandHeart size={15} />}
                        note={t("Submitted in this workspace")}
                      />
                      <StatTile
                        label={t("Receipt-verified deliveries")}
                        value={network.impact.verifiedDeliveries.toLocaleString()}
                        icon={<ClipboardCheck size={15} />}
                        note={t("Confirmed by recipient code")}
                      />
                      <StatTile
                        label={t("Active item categories")}
                        value={network.impact.categories.filter((c) => c.delivered > 0).length}
                        icon={<Box size={15} />}
                        note={t("With recorded handoffs")}
                      />
                    </div>

                    <div className="mm-table-wrap">
                      <table className="mm-table">
                        <thead>
                          <tr>
                            <th>{t("Essential category")}</th>
                            <th className="mm-num">{t("Units recorded delivered")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {network.impact.categories.map((c) => (
                            <tr key={c.category}>
                              <th scope="row" style={{ textTransform: 'capitalize' }}>
                                {c.category}
                              </th>
                              <td className="mm-num mono">{c.delivered.toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </details>
        </section>

        {/* 04 / TRUST, PRIVACY & ACCOUNTABILITY */}
        <section className="pub-section pub-section--surface">
          <details className="pub-compact" open={!compact}><summary>{t("Trust & Boundaries")}</summary>
          <div className="pub-wrap">
            <div className="pub-editorial-split">
              <figure className="pub-figure">
                <img
                  src="/assets/civic-hub-architecture.jpg"
                  alt={t("Calm sandstone civic courtyard colonnade with a parked delivery motorbike carrying an unmarked steel cargo box")}
                  width={1200}
                  height={800}
                  loading="lazy"
                />
                <figcaption>{t("Illustrative design photograph: non-residential public handoff concept, not a registered MadadMesh hub.")+" "}</figcaption>
              </figure>

              <div className="pub-editorial-copy">
                <p className="pub-eyebrow">
                  <span className="mono">04 /</span>
                  <span>{t("Trust & Boundaries")}</span>
                </p>
                <h3>{t("Designed for dignity, privacy, and honest limits.")}</h3>
                <p>{t("This public release is a controlled-pilot prototype. It protects participant records by default and clearly distinguishes software workflow states from external certification.")+" "}</p>
                <ul className="pub-trust-list">
                  <li>
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span>
                      <strong>{t("No private home addresses or IDs:")}</strong>{t("Handoffs use approved public hubs.")+" "}</span>
                  </li>
                  <li>
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span>
                      <strong>{t("Email verification ≠ identity approval:")}</strong>{t("Coordinators independently review every participant role before access is granted.")+" "}</span>
                  </li>
                  <li>
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span>
                      <strong>{t("Optional, expiring rider GPS:")}</strong>{t("No continuous background tracking, route history, or invented arrival estimates.")+" "}</span>
                  </li>
                  <li>
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span>
                      <strong>{t("No automated funds transfer:")}</strong>{t("Pledges and contribution intents record voluntary commitments only—never payments.")+" "}</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </details>
        </section>

        {/* 05 / PARTICIPANT ROLE ENTRY POINTS */}
        <section id="participate" className="pub-section">
          <details className="pub-compact" open={!compact}><summary>{t("Participate")}</summary>
          <div className="pub-wrap">
            <div className="pub-section-head">
              <div>
                <p className="pub-eyebrow">
                  <span className="mono">05 /</span>
                  <span>{t("Get Involved")}</span>
                </p>
                <h2>{t("Choose how you contribute to the network.")}</h2>
              </div>
              <p>{t("Each role has its own focused workspace authorized by the server. Holding a printed assisted-aid reference?")}{' '}
                <a href="/assisted" style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>{t("Track your request without an account")+" "}</a>
                .
              </p>
            </div>

            <div className="pub-roles-grid">
              {roleCards.map(({ role, kicker, title, description, cta, Icon }) => (
                <article className="pub-role-card" key={role}>
                  <div className="pub-role-icon">
                    <Icon size={21} aria-hidden="true" />
                  </div>
                  <p className="pub-role-kicker">{t(kicker)}</p>
                  <h3>{t(title)}</h3>
                  <p>{t(description)}</p>
                  <div className="pub-role-foot">
                    <a className="mm-btn mm-btn--secondary mm-btn--sm" href={applyURL(role, selected)}>
                      {t(cta)}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  </div>
                </article>
              ))}

              <article className="pub-role-card pub-role-card--coord">
                <div className="pub-role-icon">
                  <Users size={21} aria-hidden="true" />
                </div>
                <p className="pub-role-kicker">{t("Community leaders")}</p>
                <h3>{t("Coordinate a network")}</h3>
                <p>{t("Manage applications, approve provider evidence, oversee live Need Radar shortages, dispatch riders, and reconcile delivery incidents.")+" "}</p>
                <div className="pub-role-foot">
                  <a className="mm-btn mm-btn--ink mm-btn--sm" href="/admin">{t("Coordinator entrance")+" "}<ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </div>
              </article>
            </div>
          </div>
        </details>
        </section>

        {/* 06 / GUEST CONTRIBUTION INTENTION */}
        <section id="contribute" className="pub-section pub-section--cream">
          <details className="pub-compact" open={!compact}><summary>{t("Contribution intent")}</summary>
          <div className="pub-wrap pub-give-grid">
            <div className="mm-stack">
              <div>
                <p className="pub-eyebrow">
                  <span className="mono">06 /</span>
                  <span>{t("Guest Contribution Intention")}</span>
                </p>
                <h2>{t("Signal how you’d like to support essential work.")}</h2>
              </div>
              <p style={{ color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.65 }}>{t("Record an unpaid contribution intention toward one or more categories for a participating network. Coordinators review intentions privately inside the admin inbox.")+" "}</p>

              <Banner tone="warn" title={t("No payment gateway is connected")}>{t("Submitting this form does not transfer funds, create a charge, or generate a tax/payment receipt. Never enter card numbers or bank account details.")+" "}</Banner>

              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)', margin: 0 }}>{t("Looking to commit toward specific mission delivery quotes?")}{' '}
                <a
                  href={applyURL('sponsor', selected)}
                  style={{ textDecoration: 'underline', textUnderlineOffset: 3, fontWeight: 650 }}
                >{t("Apply as a sponsor")+" "}</a>
                .
              </p>

              <figure className="pub-figure">
                <img
                  src="/assets/community-handoff.jpg"
                  alt={t("Community coordinator and delivery partner exchanging a calm handoff confirmation inside a sunlit courtyard archway")}
                  width={1200}
                  height={900}
                  loading="lazy"
                />
                <figcaption>{t("Illustrative design photograph: dignified neighborhood handoff concept, not a recorded delivery.")+" "}</figcaption>
              </figure>
            </div>

            <form className="pub-give-form" onSubmit={contribute}>
              <div>
                <h3>{t("Plan a contribution intention")}</h3>
                <p style={{ margin: '0.3rem 0 0', fontSize: 'var(--text-sm)', color: 'var(--ink-muted)' }}>{t("Enter whole PKR amounts between 1 and 1,000,000 total.")+" "}</p>
              </div>

              <Field label={t("Participating network")}>
                <select
                  className="mm-select"
                  required
                  value={selected}
                  onChange={(e) => chooseNetwork(e.target.value)}
                  disabled={formLocked || !networks.length}
                >
                  <option value="" disabled>
                    {state === 'loading' ? t("Loading networks…") : t("Choose a network")}
                  </option>
                  {networks.map((x) => (
                    <option value={x.id} key={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>

              {!networks.length && state === 'ready' && (
                <Banner tone="info">{t("Public contribution intentions open once a coordinator publishes their network. You can still register for a participant role above.")+" "}</Banner>
              )}

              <div>
                {categories.map((c) => (
                  <label className="pub-amount-row" key={c.name}>
                    <span>
                      <strong>{t(c.label)}</strong>
                      <small>{t(c.description)}</small>
                    </span>
                    <span className="pub-amount-box">
                      <span>PKR</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={1000000}
                        step={1}
                        aria-label={tm("PKR amount for {0}",[t(c.label)])}
                        value={allocations[c.name] ?? ''}
                        placeholder="0"
                        onChange={(e) =>
                          setAllocations((prev) => ({ ...prev, [c.name]: e.target.value }))
                        }
                        disabled={formLocked}
                      />
                    </span>
                  </label>
                ))}
              </div>

              <div className="pub-total-bar">
                <span style={{ fontSize: 'var(--text-sm)' }}>{t("Intended contribution (unpaid)")}</span>
                <strong>{formatMoney(amount)}</strong>
              </div>

              <Field
                label={t("Email address (optional)")}
                hint="Shared only with the selected network’s coordinator. Cleared on close or after the retention period."
              >
                <Input
                  type="email"
                  maxLength={120}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="you@example.com"
                  disabled={formLocked}
                />
              </Field>

              <label className="mm-check-row">
                <input
                  type="checkbox"
                  required
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  disabled={formLocked}
                />
                <span>{t("I understand this is a contribution intention, not a payment, and consent to the coordinator receiving these details.")+" "}</span>
              </label>

              <button
                type="submit"
                className="mm-btn mm-btn--primary mm-btn--lg mm-btn--full"
                disabled={saving||(!pending&&(!selected||!consent||amount<1||amount>1000000))}
              >
                {saving ? t("Recording intention…") : pending ? t("Retry same contribution") : t("Submit contribution intention")}
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>

              {error && (
                <Banner tone="error" role="alert">
                  {error}
                </Banner>
              )}

              {pending&&!saving&&<Banner tone="warn" title={tm("Pending confirmation for {0}",[pending.networkName])}>{t("The original amount and network are locked so a retry cannot create a different intention.")+" "}{showAbandon?<div className="mm-stack"><p>{t("The first attempt may already have been recorded. Starting another intention will create a new reference. No money was transferred.")}</p><button type="button" className="mm-btn mm-btn--secondary" onClick={discardUncertain}>{t("Discard pending attempt and start new")}</button><button type="button" className="mm-btn mm-btn--secondary" onClick={()=>setShowAbandon(false)}>{t("Keep pending attempt")}</button></div>:<button type="button" className="mm-btn mm-btn--secondary mm-btn--sm" onClick={()=>setShowAbandon(true)}>{t("Start a different intention")}</button>}
              </Banner>}
              {receipt&&receipt.networkId===selected&&(
                <Banner tone="good" title={tm("Contribution intent recorded for {0}.",[receipt.networkName])} role="status">
                  {formatMoney(receipt.amountPkr)}{t("intended. No money was transferred. Reference:")+" "}{receipt.id}
                </Banner>
              )}
            </form>
          </div>
        </details>
        </section>

        {/* CLOSING CTA */}
        <section className="pub-section">
          <details className="pub-compact" open={!compact}><summary>{t("Ready to participate")}</summary>
          <div className="pub-wrap">
            <div className="pub-cta-band">
              <div>
                <p className="pub-eyebrow" style={{ color: 'var(--teal-on-dark)' }}>
                  <span>{t("Ready to participate")}</span>
                </p>
                <h2>{t("Calm coordination, built for real neighborhoods.")}</h2>
                <p>{t("Sign in with a verified email to apply for a community role, or open the assisted-aid lookup if you received a private printed reference.")+" "}</p>
              </div>
              <div className="mm-actions">
                <a className="mm-btn mm-btn--light mm-btn--lg" href="/login">{t("Open portal")+" "}<ArrowUpRight size={17} aria-hidden="true" />
                </a>
                <a className="mm-btn mm-btn--ghost-dark mm-btn--lg" href="/assisted">{t("Assisted lookup")+" "}</a>
              </div>
            </div>
          </div>
        </details>
        </section>
      </main>

      <footer className="pub-footer">
        <div className="pub-wrap">
          <div className="pub-footer-top">
            <div style={{ display: 'grid', gap: '0.85rem', alignContent: 'start' }}>
              <a href="/" className="pub-brand">
                <BrandMark size={36} dark />
                <span className="pub-brand-text">
                  <strong style={{ color: '#ffffff' }}>
                    Madad<span>Mesh</span>
                  </strong>
                  <small style={{ color: 'var(--ink-on-dark-subtle)' }}>{t("Civic Aid Coordination")}</small>
                </span>
              </a>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', maxWidth: '42ch', lineHeight: 1.6 }}>{t("CodeStorm Karachi 2026 · Khidmat Track. Early controlled-pilot prototype for dignified, privacy-preserving community aid coordination.")+" "}</p>
            </div>

            <div>
              <h4>{t("Platform")}</h4>
              <nav aria-label={t("Platform links")}>
                <a href="#workflow">{t("How it works")}</a>
                <a href="#categories">{t("Essential categories")}</a>
                <a href="#activity">{t("Public activity")}</a>
                <a href="#contribute">{t("Contribution intent")}</a>
              </nav>
            </div>

            <div>
              <h4>{t("Access")}</h4>
              <nav aria-label={t("Access links")}>
                <a href="/login">{t("Participant sign in")}</a>
                <a href="/portal">{t("Participant portal")}</a>
                <a href="/admin">{t("Coordinator admin")}</a>
                <a href="/assisted">{t("Assisted aid lookup")}</a>
              </nav>
            </div>
          </div>

          <div className="pub-footer-bottom">
            <span>{tm("MadadMesh v{0} · Privacy-preserving aid coordination",[APP_VERSION])}</span>
            <span>{t("No automated payments, fabricated partners, or invented impact.")}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
