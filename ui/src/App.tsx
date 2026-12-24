import {
  useState,
  useEffect,
  useRef,
  useCallback,
  lazy,
  Suspense,
  type FormEvent,
  type ReactNode
} from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Box,
  Check,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  Copy,
  ExternalLink,
  HeartHandshake,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Menu,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Truck,
  Users,
  Warehouse,
  WifiOff,
  X
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {toast} from 'sonner';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import * as net from './api';
import NetworkSchematic from './components/NetworkSchematic';

const ImpactChart = lazy(() => import('./ImpactChart'));

type Act = (name: string, payload: Record<string, unknown>) => Promise<boolean>;
type View =
  | 'overview'
  | 'participants'
  | 'inventory'
  | 'requests'
  | 'allocations'
  | 'missions'
  | 'sponsorship'
  | 'activity';

const names: Record<View, string> = {
  overview: 'Overview',
  participants: 'Participants',
  inventory: 'Inventory',
  requests: 'Aid requests',
  allocations: 'Reservations',
  missions: 'Delivery missions',
  sponsorship: 'Sponsorship',
  activity: 'Activity ledger'
};

const icons = {
  overview: LayoutDashboard,
  participants: Users,
  inventory: Warehouse,
  requests: HeartHandshake,
  allocations: Box,
  missions: Truck,
  sponsorship: ShieldCheck,
  activity: Activity
};

const messages: Record<string, string> = {
  'provider.create': 'Provider registered',
  'provider.approve': 'Approval updated',
  'rider.create': 'Rider registered',
  'member.invite': 'Invitation created',
  'member.revoke': 'Member access removed',
  'stock.set': 'Inventory saved',
  'request.create': 'Aid request created',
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
  'delivery.verify': 'Receipt verified'
};

const allowed: Record<net.Role, View[]> = {
  admin: ['overview', 'participants', 'inventory', 'requests', 'allocations', 'missions', 'activity'],
  citizen: ['overview', 'requests', 'allocations', 'missions'],
  provider: ['overview', 'inventory', 'requests', 'allocations'],
  rider: ['overview', 'missions'],
  sponsor: ['overview', 'sponsorship'],
  observer: ['overview']
};

const titleCase = (s: string) =>
  s.replace(/(^|\s|[-.])\w/g, (m) => m.replace(/[.-]/, ' ').toUpperCase());
const formatDate = (s?: string | null) => (s ? new Date(s).toLocaleString() : 'Not specified');
const money = (n: number) =>
  new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency: 'PKR',
    maximumFractionDigits: 0
  }).format(n);
const str = (fd: FormData, key: string) => String(fd.get(key) || '').trim();
const num = (fd: FormData, key: string) => Number(fd.get(key));
const opts = (arr: string[]) => arr.map((id) => ({id, label: titleCase(id)}));

function BrandMark() {
  return (
    <div className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 28 28" width="22" height="22" fill="none">
        <path d="M5 14h18M14 5v18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path
          d="M8.5 8.5l11 11M19.5 8.5l-11 11"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.55"
        />
        <circle cx="14" cy="14" r="3.4" fill="currentColor" />
      </svg>
    </div>
  );
}

function Button({
  children,
  onClick,
  disabled = false,
  variant = 'primary',
  type = 'button'
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'light' | 'hero-btn';
  type?: 'button' | 'submit';
}) {
  return (
    <button
      className={'button ' + variant}
      type={type}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Field({label, children}: {label: string; children: ReactNode}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Input({
  name,
  type = 'text',
  placeholder = '',
  required = true,
  min,
  max,
  defaultValue,
  maxLength,
  pattern,
  className,
  inputMode
}: {
  name: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  defaultValue?: string | number;
  maxLength?: number;
  pattern?: string;
  className?: string;
  inputMode?: 'numeric' | 'text';
}) {
  return (
    <input
      name={name}
      type={type}
      required={required}
      placeholder={placeholder}
      min={min}
      max={max}
      defaultValue={defaultValue}
      maxLength={maxLength}
      pattern={pattern}
      className={className}
      inputMode={inputMode}
      autoComplete="off"
    />
  );
}

function Select({
  name,
  options,
  required = true
}: {
  name: string;
  options: {id: string; label: string}[];
  required?: boolean;
}) {
  return (
    <select name={name} required={required}>
      <option value="">Select…</option>
      {options.map((o) => (
        <option value={o.id} key={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Card({
  title: heading,
  kicker,
  subtitle,
  children,
  action
}: {
  title: string;
  kicker?: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="card">
      <header className="card-head">
        <div>
          {kicker && <span className="card-kicker">{kicker}</span>}
          <h2>{heading}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className="card-body">{children}</div>
    </section>
  );
}

function Tag({value}: {value: string}) {
  const cls = ['approved', 'accepted', 'delivered', 'picked-up', 'active', 'pledged', 'connected'].includes(value)
    ? 'good'
    : ['cancelled', 'declined', 'inactive'].includes(value)
      ? 'bad'
      : value === 'dispatched' || value === 'admin'
        ? 'teal'
        : '';
  return <span className={'tag ' + cls}>{titleCase(value)}</span>;
}

function Empty({children}: {children: ReactNode}) {
  return (
    <div className="empty">
      <PackageCheck size={26} />
      <p>{children}</p>
    </div>
  );
}

function Form({
  children,
  submit,
  button,
  busy = false
}: {
  children: ReactNode;
  submit: (fd: FormData) => Promise<boolean>;
  button: string;
  busy?: boolean;
}) {
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form className="form" onSubmit={handle}>
      {children}
      <Button type="submit" disabled={busy}>
        {button}
        <ArrowRight size={15} />
      </Button>
    </form>
  );
}

function Confirm({
  label,
  body,
  onConfirm,
  busy
}: {
  label: string;
  body: string;
  onConfirm: () => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="button danger" disabled={busy}>
          {label}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title>{label}?</Dialog.Title>
          <Dialog.Description>{body}</Dialog.Description>
          <div className="actions">
            <Dialog.Close asChild>
              <button type="button" className="button secondary">
                Keep record
              </button>
            </Dialog.Close>
            <Button
              variant="danger"
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              Confirm
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Metric({
  label,
  value,
  icon,
  note,
  attention = false
}: {
  label: string;
  value: string | number;
  icon: ReactNode;
  note?: string;
  attention?: boolean;
}) {
  return (
    <div className={'metric' + (attention ? ' attention' : '')}>
      <div className="metric-head">
        <span className="metric-label">{label}</span>
        <span className="metric-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

function PipelineStrip({w}: {w: net.Workspace}) {
  const openReqs = w.requests.filter((r) => r.status === 'open').length;
  const reservedCount = w.allocations.filter((a) => a.status === 'reserved').length;
  const activeMissions = w.missions.filter((m) => m.status !== 'delivered').length;
  const verifiedCount = w.impact?.verifiedDeliveries ?? w.missions.filter((m) => m.status === 'delivered').length;

  const steps = [
    {
      label: '01 · Requests',
      meta: openReqs ? `${openReqs} open` : `${w.requests.length} total`,
      state: openReqs > 0 ? 'active' : w.requests.length > 0 ? 'done' : ''
    },
    {
      label: '02 · Reservations',
      meta: reservedCount ? `${reservedCount} pending decision` : `${w.allocations.length} logged`,
      state: reservedCount > 0 ? 'active' : w.allocations.length > 0 ? 'done' : ''
    },
    {
      label: '03 · Missions',
      meta: activeMissions ? `${activeMissions} active` : `${w.missions.length} total`,
      state: activeMissions > 0 ? 'active' : w.missions.length > 0 ? 'done' : ''
    },
    {
      label: '04 · Verified',
      meta: `${verifiedCount} confirmed`,
      state: verifiedCount > 0 ? 'done' : ''
    }
  ];

  return (
    <section className="pipeline-strip" aria-label="Live workspace pipeline">
      {steps.map((s, idx) => (
        <div className={'pipe-step ' + s.state} key={s.label}>
          <span className="pipe-num" aria-hidden="true">
            {s.state === 'done' ? <Check size={13} /> : idx + 1}
          </span>
          <div className="pipe-copy">
            <strong>{s.label}</strong>
            <small>{s.meta}</small>
          </div>
        </div>
      ))}
    </section>
  );
}

function Metrics({w}: {w: net.Workspace}) {
  const impact = w.impact;

  if (!impact) {
    return (
      <Card
        kicker="Role-scoped summary"
        title="Your workspace"
        subtitle="Only records authorized for your server-verified role are shown."
      >
        <div className="kpi-band simple">
          <Metric
            label="Visible requests"
            value={w.requests.length}
            icon={<HeartHandshake />}
            note="Authorized for your role"
          />
          <Metric
            label="Reserved allocations"
            value={w.allocations.filter((a) => a.status === 'reserved').length}
            icon={<Box />}
            attention={w.allocations.some((a) => a.status === 'reserved')}
            note="Awaiting provider decision"
          />
          <Metric
            label="Visible missions"
            value={w.missions.length}
            icon={<Truck />}
            note="Assigned or authorized"
          />
        </div>
      </Card>
    );
  }

  return (
    <>
      <section className="kpi-band" aria-label="Transaction-derived workspace metrics">
        <Metric
          label="Active requests"
          value={impact.requests}
          icon={<HeartHandshake />}
          note={impact.cancelledRequests ? `${impact.cancelledRequests} cancelled` : 'Live database records'}
        />
        <Metric
          label="Verified deliveries"
          value={impact.verifiedDeliveries}
          icon={<ClipboardCheck />}
          note="One-time receipt verified"
        />
        <Metric
          label="Delivery quotes"
          value={money(impact.deliveryFeesQuotedPkr)}
          icon={<Truck />}
          note="Agreed quotes · not earnings"
        />
        <Metric
          label="Sponsor pledges"
          value={money(impact.sponsorshipPledgedPkr)}
          icon={<ShieldCheck />}
          note="Commitments · no payment processed"
        />
      </section>

      <div className="overview-grid">
        <Card
          kicker="01 · Impact by category"
          title="Fulfillment by item"
          subtitle="Live, category-specific unit totals. Different units are never combined."
          action={
            <a className="button secondary" href={net.base + '/' + w.id + '/report'}>
              <ArrowDownToLine size={15} /> Export CSV
            </a>
          }
        >
          <Suspense
            fallback={
              <div className="chart" style={{display: 'grid', placeItems: 'center', color: 'var(--muted)'}}>
                Loading impact chart…
              </div>
            }
          >
            <ImpactChart categories={impact.categories} />
          </Suspense>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Essential item</th>
                  <th>Requested</th>
                  <th>Allocated</th>
                  <th>Delivered</th>
                  <th>Available</th>
                </tr>
              </thead>
              <tbody>
                {impact.categories.map((x) => (
                  <tr key={x.category}>
                    <th scope="row">{titleCase(x.category)}</th>
                    <td>{x.requested}</td>
                    <td>{x.allocated}</td>
                    <td>{x.delivered}</td>
                    <td>{x.available}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          kicker="02 · Neighborhood view"
          title="Karachi schematic coverage"
          subtitle="Counts reflect only authorized providers, active requests, and allocations in this workspace."
        >
          <NetworkSchematic workspace={w} />
        </Card>
      </div>
    </>
  );
}

function Participants({w, act, busy}: {w: net.Workspace; act: Act; busy: boolean}) {
  const [role, setRole] = useState<net.Role>('citizen');
  const entities = role === 'provider' ? w.providers : role === 'rider' ? w.riders : [];

  return (
    <div className="split">
      <Card
        kicker="Supply partners"
        title="Register providers"
        subtitle="Register actual organizations, then approve their participation for matching."
      >
        <Form
          busy={busy}
          button="Register provider"
          submit={(f) => act('provider.create', {name: str(f, 'name'), zone: str(f, 'zone')})}
        >
          <Field label="Organization name">
            <Input name="name" maxLength={80} placeholder="Organization name" />
          </Field>
          <Field label="Neighborhood">
            <Select name="zone" options={opts(w.zones)} />
          </Field>
        </Form>
        {w.providers.length === 0 ? (
          <Empty>No registered providers yet.</Empty>
        ) : (
          <div>
            {w.providers.map((p) => (
              <article className="record" key={p.id}>
                <div>
                  <strong>{p.name}</strong>
                  <p>
                    <MapPin size={13} /> {p.zone}
                  </p>
                  <div style={{marginTop: '6px'}}>
                    <Tag value={p.approved ? 'approved' : 'pending approval'} />
                  </div>
                </div>
                <Button
                  disabled={busy}
                  variant="secondary"
                  onClick={() =>
                    void act('provider.approve', {providerId: p.id, approved: !p.approved})
                  }
                >
                  {p.approved ? 'Remove approval' : 'Approve'}
                </Button>
              </article>
            ))}
          </div>
        )}
      </Card>

      <Card
        kicker="Last-mile team"
        title="Register riders"
        subtitle="Register actual riders before issuing one-time role invitations."
      >
        <Form
          busy={busy}
          button="Register rider"
          submit={(f) => act('rider.create', {name: str(f, 'name'), zone: str(f, 'zone')})}
        >
          <Field label="Rider display name">
            <Input name="name" maxLength={80} placeholder="Display name" />
          </Field>
          <Field label="Neighborhood">
            <Select name="zone" options={opts(w.zones)} />
          </Field>
        </Form>
        {w.riders.length === 0 ? (
          <Empty>No registered riders yet.</Empty>
        ) : (
          <div>
            {w.riders.map((r) => (
              <article className="record" key={r.id}>
                <div>
                  <strong>{r.name}</strong>
                  <p>
                    <MapPin size={13} /> {r.zone}
                  </p>
                </div>
                <Tag value={r.active ? 'active' : 'inactive'} />
              </article>
            ))}
          </div>
        )}
      </Card>

      <Card
        kicker="Access control"
        title="Invite a participant"
        subtitle="A one-time invitation grants a single role. The invitee must sign in and join."
      >
        <Form
          busy={busy}
          button="Create invitation"
          submit={(f) => act('member.invite', {role, entityId: str(f, 'entityId') || null})}
        >
          <Field label="Participant role">
            <select value={role} onChange={(e) => setRole(e.target.value as net.Role)}>
              {['citizen', 'provider', 'rider', 'sponsor', 'observer'].map((r) => (
                <option key={r} value={r}>
                  {titleCase(r)}
                </option>
              ))}
            </select>
          </Field>
          {(role === 'provider' || role === 'rider') && (
            <Field label="Assigned participant">
              <Select
                key={role}
                name="entityId"
                options={entities.map((x) => ({id: x.id, label: x.name}))}
              />
            </Field>
          )}
        </Form>
      </Card>

      <Card
        kicker="Active roster"
        title="Workspace membership"
        subtitle="Membership and permissions are enforced server-side."
      >
        <div>
          {w.members.map((m) => (
            <article className="record" key={m.id}>
              <div>
                <strong>{titleCase(m.role)}</strong>
                <p>
                  {w.providers.find((p) => p.id === m.entityId)?.name ||
                    w.riders.find((r) => r.id === m.entityId)?.name ||
                    'Workspace member'}
                </p>
              </div>
              {m.role !== 'admin' ? (
                <Confirm
                  label="Revoke"
                  body="This participant will lose access to the workspace."
                  busy={busy}
                  onConfirm={() => void act('member.revoke', {memberId: m.id})}
                />
              ) : (
                <Tag value="admin" />
              )}
            </article>
          ))}
        </div>
      </Card>
    </div>
  );
}

function Inventory({w, act, busy}: {w: net.Workspace; act: Act; busy: boolean}) {
  return (
    <div className="split-asymmetric">
      <Card
        kicker="Stock ledger"
        title="Provider availability"
        subtitle="Reported stock is not an independently audited inventory. Reserved units are protected."
      >
        {!w.providers.length ? (
          <Empty>No provider inventory yet.</Empty>
        ) : (
          w.providers.map((p) => (
            <div className="stock-block" key={p.id}>
              <div className="record">
                <div>
                  <strong>{p.name}</strong>
                  <p>
                    <MapPin size={13} /> {p.zone}
                  </p>
                </div>
                <Tag value={p.approved ? 'approved' : 'pending approval'} />
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Essential item</th>
                      <th>On hand</th>
                      <th>Available</th>
                    </tr>
                  </thead>
                  <tbody>
                    {w.categories.map((c) => (
                      <tr key={c}>
                        <th scope="row">{titleCase(c)}</th>
                        <td>{p.stock?.[c] || 0}</td>
                        <td>{p.available?.[c] || 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </Card>

      <Card
        kicker="Record stock"
        title="Update actual stock"
        subtitle="Enter total on-hand quantity. Existing reservations are never overwritten."
      >
        {!w.providers.length ? (
          <Empty>Register a provider before entering stock.</Empty>
        ) : (
          <Form
            busy={busy}
            button="Save stock"
            submit={(f) =>
              act('stock.set', {
                providerId: str(f, 'providerId'),
                category: str(f, 'category'),
                quantity: num(f, 'quantity')
              })
            }
          >
            <Field label="Provider">
              <Select
                name="providerId"
                options={w.providers.map((p) => ({id: p.id, label: p.name}))}
              />
            </Field>
            <Field label="Essential item">
              <Select name="category" options={opts(w.categories)} />
            </Field>
            <Field label="On-hand quantity">
              <Input name="quantity" type="number" min={0} max={100000} placeholder="0" />
            </Field>
          </Form>
        )}
      </Card>
    </div>
  );
}

function RequestForm({w, act, busy}: {w: net.Workspace; act: Act; busy: boolean}) {
  const [natural, setNatural] = useState('');
  const [parsing, setParsing] = useState(false);
  const [extraction, setExtraction] = useState<net.Intake | null>(null);
  const [category, setCategory] = useState('');
  const [quantity, setQuantity] = useState('');
  const [zone, setZone] = useState('');
  const [description, setDescription] = useState('');

  async function parse() {
    if (!natural.trim()) return;
    setParsing(true);
    try {
      const output = await net.intake(natural);
      setExtraction(output);
      const item = output.category?.toLowerCase();
      if (item && w.categories.includes(item)) setCategory(item);
      if (output.quantity != null) setQuantity(String(output.quantity));
      if (output.zone && w.zones.includes(output.zone)) setZone(output.zone);
      if (output.description) setDescription(output.description.slice(0, 200));
      toast.success('Review the extracted fields before submitting.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Intake unavailable');
    } finally {
      setParsing(false);
    }
  }

  return (
    <Card
      kicker="Community intake"
      title="Request essential aid"
      subtitle="Use public meeting points only. Do not enter phone numbers, ID documents, or home addresses."
    >
      <div className="intake">
        <div className="intake-top">
          <div className="eyebrow">SMART INTAKE · ASSISTED</div>
          {extraction ? (
            <span className={'tag ' + (extraction.source === 'gemini' ? 'good' : '')}>
              {extraction.source === 'gemini' ? 'Gemini extraction' : 'Local rules'}
            </span>
          ) : (
            <span className="tag teal">Multilingual</span>
          )}
        </div>
        <p>Describe the need naturally. Review every extracted field below before saving.</p>
        <div className="lang-row" aria-label="Supported languages">
          <span className="lang-pill">اردو</span>
          <span className="lang-pill">Roman Urdu</span>
          <span className="lang-pill">English</span>
        </div>
        <textarea
          aria-label="Describe aid request"
          placeholder="Example: Lyari mein 30 ration packs chahiye"
          value={natural}
          onChange={(e) => setNatural(e.target.value)}
          maxLength={400}
        />
        <div className="intake-footer">
          <span className="char-count">{natural.length} / 400</span>
          <Button
            disabled={parsing || !natural.trim()}
            variant="secondary"
            onClick={() => void parse()}
          >
            {parsing ? 'Extracting…' : 'Extract details'}
          </Button>
        </div>
        {extraction && (
          <div className="notice-strip info">
            <AlertCircle size={15} />
            <div>
              <strong>Source: {extraction.source === 'gemini' ? 'Gemini' : 'Local rules'}.</strong>{' '}
              {extraction.deadline
                ? `Suggested time: ${extraction.deadline} — select the actual date manually. `
                : ''}
              {extraction.missing?.length
                ? `Missing fields left blank: ${extraction.missing.join(', ')}. `
                : ''}
              Verify every field before saving.
            </div>
          </div>
        )}
      </div>

      <Form
        busy={busy}
        button="Create aid request"
        submit={async (f) => {
          const neededBy = str(f, 'neededBy');
          const ok = await act('request.create', {
            category,
            quantity: Number(quantity),
            zone,
            publicHub: str(f, 'publicHub'),
            description,
            ...(neededBy ? {neededBy: new Date(neededBy).toISOString()} : {})
          });
          if (ok) {
            setCategory('');
            setQuantity('');
            setZone('');
            setDescription('');
            setNatural('');
            setExtraction(null);
          }
          return ok;
        }}
      >
        <div className="form-pair">
          <Field label="Essential item">
            <select
              name="category"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Select…</option>
              {opts(w.categories).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Units needed">
            <input
              name="quantity"
              type="number"
              required
              min={1}
              max={1000}
              placeholder="30"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </Field>
        </div>
        <div className="form-pair">
          <Field label="Neighborhood">
            <select name="zone" required value={zone} onChange={(e) => setZone(e.target.value)}>
              <option value="">Select…</option>
              {opts(w.zones).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Needed by (optional)">
            <Input name="neededBy" type="datetime-local" required={false} />
          </Field>
        </div>
        <Field label="Public handoff point">
          <Input
            name="publicHub"
            maxLength={120}
            placeholder="Community hall or distribution point"
          />
        </Field>
        <Field label="Description (optional)">
          <textarea
            name="description"
            maxLength={200}
            placeholder="Brief context without personal info"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </Form>
    </Card>
  );
}

function Requests({w, act, busy}: {w: net.Workspace; act: Act; busy: boolean}) {
  const creator = ['admin', 'citizen'].includes(w.member.role);

  return (
    <div className="stack">
      {creator && (
        <div className="notice-strip info">
          <ShieldCheck size={16} />
          <div>
            <strong>Privacy-first intake:</strong> Enter public community hubs only — no personal
            names, phone numbers, CNICs, or home addresses.
          </div>
        </div>
      )}

      <div className={creator ? 'split' : 'stack'}>
        {creator && <RequestForm w={w} act={act} busy={busy} />}
        <Card
          kicker="Live queue"
          title="Aid requests"
          subtitle="Every quantity and status comes directly from the authenticated workspace."
        >
          {w.requests.length === 0 ? (
            <Empty>No authorized aid requests yet.</Empty>
          ) : (
            w.requests.map((r) => {
              const open = r.status === 'open';
              const canMatch = open && (w.member.role === 'admin' || r.mine);
              const accepted = w.allocations
                .filter((a) => a.requestId === r.id && a.status === 'accepted')
                .reduce((sum, a) => sum + a.qty, 0);
              const pctAlloc = Math.min(100, (100 * r.allocated) / Math.max(1, r.quantity));
              const pctDeliv = Math.min(100, (100 * r.delivered) / Math.max(1, r.quantity));
              return (
                <article className={'request-card status-' + r.status} key={r.id}>
                  <div className="record">
                    <div>
                      <strong>
                        {r.quantity} {titleCase(r.category)}
                      </strong>
                      <p>
                        <MapPin size={13} /> {r.zone} · {r.publicHub}
                      </p>
                    </div>
                    <Tag value={r.status} />
                  </div>
                  {r.description && <p className="hint">{r.description}</p>}
                  <div
                    className="progress"
                    aria-label={`${r.allocated} of ${r.quantity} allocated, ${r.delivered} delivered`}
                  >
                    <span className="delivered" style={{width: pctDeliv + '%'}} />
                    <span style={{width: Math.max(0, pctAlloc - pctDeliv) + '%'}} />
                  </div>
                  <p className="hint">
                    <strong>{r.allocated}</strong>/{r.quantity} allocated ·{' '}
                    <strong>{r.delivered}</strong> delivered · Needed: {formatDate(r.neededBy)}
                  </p>
                  {canMatch && (
                    <div className="actions">
                      <Button
                        disabled={busy}
                        onClick={() => void act('request.match', {requestId: r.id})}
                      >
                        Match available supply
                      </Button>
                      <Confirm
                        label="Cancel request"
                        body="Release undispatched reservations and cancel this request?"
                        busy={busy}
                        onConfirm={() => void act('request.cancel', {requestId: r.id})}
                      />
                    </div>
                  )}
                  {w.member.role === 'admin' &&
                    open &&
                    accepted === r.quantity &&
                    w.riders.length > 0 && (
                      <Form
                        busy={busy}
                        button="Dispatch rider"
                        submit={(f) =>
                          act('mission.dispatch', {
                            requestId: r.id,
                            riderId: str(f, 'riderId'),
                            deliveryFeePkr: num(f, 'deliveryFeePkr')
                          })
                        }
                      >
                        <div className="form-pair">
                          <Field label="Rider">
                            <Select
                              name="riderId"
                              options={w.riders.map((x) => ({id: x.id, label: x.name}))}
                            />
                          </Field>
                          <Field label="Fee quote (PKR · not payment)">
                            <Input
                              name="deliveryFeePkr"
                              type="number"
                              min={0}
                              max={100000}
                              defaultValue={0}
                            />
                          </Field>
                        </div>
                      </Form>
                    )}
                </article>
              );
            })
          )}
        </Card>
      </div>
    </div>
  );
}

function Allocations({w, act, busy}: {w: net.Workspace; act: Act; busy: boolean}) {
  const pending = w.allocations.filter((a) => a.status === 'reserved');
  const settled = w.allocations.filter((a) => a.status !== 'reserved');

  const renderRow = (a: net.Allocation) => (
    <article
      className={'alloc-row' + (a.status === 'reserved' ? ' pending' : '')}
      key={a.id}
    >
      <div>
        <strong>
          {a.qty} {titleCase(a.category)}
        </strong>
        <p className="hint">
          {w.providers.find((p) => p.id === a.providerId)?.name || 'Assigned provider'} ·{' '}
          {w.requests.find((r) => r.id === a.requestId)?.zone || 'Allocated request'}
        </p>
      </div>
      <div className="actions">
        <Tag value={a.status} />
        {['admin', 'provider'].includes(w.member.role) && a.status === 'reserved' && (
          <>
            <Button
              disabled={busy}
              onClick={() => void act('allocation.decide', {allocationId: a.id, accept: true})}
            >
              <Check size={14} /> Accept
            </Button>
            <Button
              disabled={busy}
              variant="danger"
              onClick={() => void act('allocation.decide', {allocationId: a.id, accept: false})}
            >
              Decline
            </Button>
          </>
        )}
      </div>
    </article>
  );

  return (
    <Card
      kicker="Decision queue"
      title="Stock reservations"
      subtitle="Approving locks stock for dispatch. Declining releases stock immediately and triggers fallback matching."
    >
      {w.allocations.length === 0 ? (
        <Empty>No stock reservations yet.</Empty>
      ) : (
        <div className="stack">
          {pending.length > 0 && (
            <div style={{display: 'grid', gap: '10px'}}>
              <div className="alloc-group-title">Awaiting decision ({pending.length})</div>
              {pending.map(renderRow)}
            </div>
          )}
          {settled.length > 0 && (
            <div style={{display: 'grid', gap: '10px'}}>
              <div className="alloc-group-title">Decision history ({settled.length})</div>
              {settled.map(renderRow)}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Missions({w, act, busy}: {w: net.Workspace; act: Act; busy: boolean}) {
  const order = ['offered', 'accepted', 'picked-up', 'delivered'];
  const labels = ['Offered', 'Accepted', 'Picked up', 'Verified'];

  return (
    <div className="stack">
      <div className="notice-strip info">
        <ShieldCheck size={16} />
        <div>
          <strong>Transparent fee quotes:</strong> Agreed PKR delivery quotes are shown upfront
          before acceptance and are <em>not</em> automatic payments or processed earnings.
        </div>
      </div>

      <Card
        kicker="Last-mile dispatch"
        title="Delivery missions"
        subtitle="Verified physical pickup and one-time six-digit recipient confirmation."
      >
        {w.missions.length === 0 ? (
          <Empty>No authorized delivery missions yet.</Empty>
        ) : (
          w.missions.map((m) => {
            const r = w.requests.find((x) => x.id === m.requestId);
            const cur = order.indexOf(m.status);
            const pickups = m.allocationIds
              .map((id) => w.allocations.find((a) => a.id === id))
              .filter((a): a is net.Allocation => !!a);

            return (
              <article className={'request-card status-' + m.status} key={m.id}>
                <div className="record">
                  <div>
                    <strong>
                      {r ? `${r.quantity} ${titleCase(r.category)} · ${r.zone}` : 'Delivery mission'}
                    </strong>
                    <p>
                      <MapPin size={13} /> {r?.publicHub || 'Assigned public handoff'}
                    </p>
                  </div>
                  <div style={{display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap'}}>
                    <Tag value={m.status} />
                    <div className="fee-chip">
                      <span>Fee quote</span>
                      <strong>{money(m.deliveryFeePkr || 0)}</strong>
                    </div>
                  </div>
                </div>

                {cur >= 0 && (
                  <div className="mission-rail" aria-label="Mission progress">
                    {labels.map((lbl, i) => {
                      const cls =
                        m.status === 'delivered' || i < cur
                          ? 'done'
                          : i === cur
                            ? 'current'
                            : '';
                      return (
                        <div className={'m-step ' + cls} key={lbl}>
                          {lbl}
                        </div>
                      );
                    })}
                  </div>
                )}

                {pickups.length > 0 && (
                  <div className="pickup-box">
                    <span className="pickup-box-label">Pickup stops ({pickups.length})</span>
                    {pickups.map((a) => (
                      <div className="pickup-line" key={a.id}>
                        <span>
                          {w.providers.find((p) => p.id === a.providerId)?.name || 'Assigned provider'}
                        </span>
                        <strong>
                          {a.qty} {titleCase(a.category)}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}

                <div className="actions">
                  {w.member.role === 'admin' && ['offered', 'accepted'].includes(m.status) && (
                    <Confirm
                      label="Cancel mission"
                      body="Cancel this mission before pickup?"
                      busy={busy}
                      onConfirm={() => void act('mission.cancel', {missionId: m.id})}
                    />
                  )}
                  {w.member.role === 'rider' && m.status === 'offered' && (
                    <Button
                      disabled={busy}
                      onClick={() => void act('mission.accept', {missionId: m.id})}
                    >
                      Accept mission
                      <ArrowRight size={15} />
                    </Button>
                  )}
                  {w.member.role === 'rider' && m.status === 'accepted' && (
                    <Button
                      disabled={busy}
                      onClick={() => void act('mission.pickup', {missionId: m.id})}
                    >
                      <Check size={15} /> Confirm physical pickup
                    </Button>
                  )}
                  {m.canIssueCode && (
                    <Button
                      disabled={busy}
                      onClick={() => void act('delivery.issueCode', {missionId: m.id})}
                    >
                      <KeyRound size={15} /> Issue one-time receipt code
                    </Button>
                  )}
                </div>

                {w.member.role === 'rider' && m.status === 'picked-up' && (
                  <Form
                    busy={busy}
                    button="Verify receipt"
                    submit={(f) =>
                      act('delivery.verify', {missionId: m.id, code: str(f, 'code')})
                    }
                  >
                    <div className="notice-strip info">
                      <KeyRound size={15} />
                      <span>
                        {m.receiptPending
                          ? 'Recipient has issued a one-time six-digit receipt code.'
                          : 'Ask the recipient to issue their one-time receipt code before verifying.'}
                      </span>
                    </div>
                    <Field label="Six-digit recipient code">
                      <Input
                        name="code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        inputMode="numeric"
                        placeholder="000000"
                        className="code-input"
                      />
                    </Field>
                  </Form>
                )}
              </article>
            );
          })
        )}
      </Card>
    </div>
  );
}

function Sponsorship({w, act, busy}: {w: net.Workspace; act: Act; busy: boolean}) {
  const openOpts = w.sponsorshipOptions.filter((m) => m.deliveryFeePkr > m.pledgedPkr);
  return (
    <div className="split">
      <Card
        kicker="Open commitments"
        title="Delivery commitments"
        subtitle="Pledges record voluntary commitments only. No money moves through MadadMesh."
      >
        {openOpts.length === 0 ? (
          <Empty>No open delivery quotes requiring a pledge.</Empty>
        ) : (
          openOpts.map((m) => {
            const pctPledged = Math.min(100, (100 * m.pledgedPkr) / Math.max(1, m.deliveryFeePkr));
            return (
              <article className="request-card" key={m.missionId}>
                <strong>
                  {m.quantity} {titleCase(m.category)} · {m.zone}
                </strong>
                <p className="hint">
                  {money(m.deliveryFeePkr)} quote · {money(m.pledgedPkr)} pledged
                </p>
                <div className="progress">
                  <span style={{width: pctPledged + '%'}} />
                </div>
                <Form
                  busy={busy}
                  button="Record pledge"
                  submit={(f) =>
                    act('sponsor.pledge', {
                      missionId: m.missionId,
                      amountPkr: num(f, 'amountPkr')
                    })
                  }
                >
                  <Field label="Pledge amount (PKR · commitment only)">
                    <Input
                      name="amountPkr"
                      type="number"
                      min={1}
                      max={m.deliveryFeePkr - m.pledgedPkr}
                    />
                  </Field>
                </Form>
              </article>
            );
          })
        )}
      </Card>

      <Card
        kicker="History"
        title="My pledge history"
        subtitle="Voluntary commitments recorded in this workspace."
      >
        {w.pledges.length === 0 ? (
          <Empty>No pledges recorded yet.</Empty>
        ) : (
          <div>
            {w.pledges.map((p) => (
              <article className="record" key={p.id}>
                <div>
                  <strong>{money(p.amountPkr)}</strong>
                  <p>Commitment only · not a processed payment</p>
                  <div style={{marginTop: '6px'}}>
                    <Tag value={p.status} />
                  </div>
                </div>
                {p.status === 'pledged' && (
                  <Confirm
                    label="Cancel pledge"
                    body="Withdraw this commitment if the delivery is not complete?"
                    busy={busy}
                    onConfirm={() => void act('sponsor.cancelPledge', {pledgeId: p.id})}
                  />
                )}
              </article>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function Ledger({w}: {w: net.Workspace}) {
  return (
    <Card
      kicker="Audit trail"
      title="Activity ledger"
      subtitle="Immutable server-recorded history of every workspace transaction."
    >
      {w.events.length === 0 ? (
        <Empty>No activity has been recorded yet.</Empty>
      ) : (
        <div className="timeline">
          {w.events.map((e) => {
            const dotCls =
              e.action.includes('cancel') ||
              e.action.includes('revoke') ||
              e.action.includes('decline')
                ? 'bad'
                : e.action.includes('verify') ||
                    e.action.includes('approve') ||
                    e.action.includes('accept')
                  ? 'good'
                  : e.action.includes('match') ||
                      e.action.includes('dispatch') ||
                      e.action.includes('invite')
                    ? 'warn'
                    : '';
            return (
              <article className="tl-item" key={e.id}>
                <div className="tl-rail">
                  <span className={'tl-dot ' + dotCls} aria-hidden="true" />
                </div>
                <div className="tl-body">
                  <strong>{messages[e.action] || titleCase(e.action.replace('.', ' '))}</strong>
                  <small>
                    {titleCase(e.actorRole)} · {formatDate(e.time)}
                  </small>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function JoinCreate({
  onCreate,
  onJoin,
  busy
}: {
  onCreate: (name: string) => Promise<boolean>;
  onJoin: (id: string, code: string) => Promise<boolean>;
  busy: boolean;
}) {
  return (
    <Tabs.Root defaultValue="create" className="welcome-tabs">
      <Tabs.List className="tabs" aria-label="Workspace options">
        <Tabs.Trigger value="create">Create workspace</Tabs.Trigger>
        <Tabs.Trigger value="join">Join with invitation</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="create">
        <Form
          busy={busy}
          button="Create live workspace"
          submit={(f) => onCreate(str(f, 'name'))}
        >
          <Field label="Workspace name">
            <Input name="name" placeholder="Your community or organization" maxLength={80} />
          </Field>
        </Form>
      </Tabs.Content>
      <Tabs.Content value="join">
        <Form
          busy={busy}
          button="Join workspace"
          submit={(f) => onJoin(str(f, 'id'), str(f, 'code'))}
        >
          <Field label="Workspace ID">
            <Input name="id" maxLength={36} placeholder="Workspace UUID" />
          </Field>
          <Field label="One-time invitation code">
            <Input name="code" maxLength={32} placeholder="Private invite code" />
          </Field>
        </Form>
      </Tabs.Content>
    </Tabs.Root>
  );
}

function SecretDialog({
  secret,
  onClose
}: {
  secret: {title: string; value: string; note: string} | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [secret?.value]);

  return (
    <Dialog.Root
      open={!!secret}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title>{secret?.title}</Dialog.Title>
          <Dialog.Description>{secret?.note}</Dialog.Description>
          <code className="secret">{secret?.value}</code>
          <div className="actions">
            <Button
              onClick={() => {
                if (!secret) return;
                void navigator.clipboard
                  .writeText(secret.value)
                  .then(() => {
                    setCopied(true);
                    toast.success('Copied. Share privately.');
                  })
                  .catch(() => toast.error('Copy the displayed code manually.'));
              }}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Copied' : 'Copy code'}
            </Button>
            <Dialog.Close asChild>
              <button type="button" className="button secondary">
                Done
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Hero({
  heading,
  emphasis,
  text
}: {
  heading: string;
  emphasis?: string;
  text: string;
}) {
  return (
    <motion.section
      className="hero"
      initial={{opacity: 0, y: 10}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.32, ease: [0.22, 1, 0.36, 1]}}
    >
      <svg
        className="hero-topo"
        viewBox="0 0 900 240"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 190 Q180 120 360 175 T720 130 T900 170" fill="none" stroke="#8ad3d7" strokeWidth="1" />
        <path d="M0 148 Q210 78 420 132 T780 92 T900 118" fill="none" stroke="#8ad3d7" strokeWidth="1" />
        <path d="M0 98 Q190 28 390 84 T760 40 T900 74" fill="none" stroke="#8ad3d7" strokeWidth="0.9" />
        <path d="M0 52 Q230 8 470 48 T900 24" fill="none" stroke="#d98212" strokeWidth="0.8" />
      </svg>
      <div className="hero-inner">
        <div className="eyebrow">A COORDINATED NETWORK · KARACHI</div>
        <h2>
          {heading}
          {emphasis && (
            <>
              {' '}
              <em>{emphasis}</em>
            </>
          )}
        </h2>
        <p>{text}</p>
      </div>
      <div className="hero-art" aria-hidden="true">
        <svg viewBox="0 0 280 156" fill="none">
          <path
            d="M32 82 C 74 82, 84 42, 132 42 M32 82 C 74 82, 84 122, 132 122 M162 42 L 210 82 M162 122 L 210 82 M224 82 L 252 82"
            stroke="#7bd0d4"
            strokeWidth="1.8"
            strokeDasharray="4 4"
            opacity="0.85"
          />
          <circle cx="32" cy="82" r="14" fill="#d98212" stroke="#fff" strokeWidth="2" />
          <circle cx="147" cy="42" r="13" fill="#17384d" stroke="#7bd0d4" strokeWidth="1.8" />
          <circle cx="147" cy="122" r="13" fill="#17384d" stroke="#7bd0d4" strokeWidth="1.8" />
          <circle cx="212" cy="82" r="16" fill="#0b6e74" stroke="#8ed1d5" strokeWidth="2" />
          <path d="M206 82h12M212 76v12" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
          <circle cx="256" cy="82" r="11" fill="#166540" stroke="#8edbb5" strokeWidth="1.8" />
          <path d="M251 82l3.5 3.5 6.5-6.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>REQUEST · SUPPLY · VERIFY</span>
      </div>
    </motion.section>
  );
}

export default function App() {
  const [status, setStatus] = useState<net.NetworkStatus | null>(null);
  const [list, setList] = useState<net.Summary[]>([]);
  const [snapshot, setSnapshot] = useState<net.Snapshot | null>(null);
  const [view, setView] = useState<View>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{title: string; value: string; note: string} | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [menu, setMenu] = useState(false);

  const current = useRef<net.Snapshot | null>(null);
  const locked = useRef(false);
  const epoch = useRef(0);
  const alive = useRef(true);

  const setCurrent = useCallback((next: net.Snapshot | null) => {
    current.current = next;
    setSnapshot(next);
  }, []);

  const reloadList = useCallback(async () => {
    const result = await net.list();
    setList(result.workspaces);
    return result.workspaces;
  }, []);

  const load = useCallback(
    async (id: string) => {
      const request = ++epoch.current;
      const next = await net.get(id);
      if (alive.current && request === epoch.current) {
        setCurrent(next);
        setView('overview');
        setWelcome(false);
        setSecret(null);
      }
    },
    [setCurrent]
  );

  const boot = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const s = await net.status();
      setStatus(s);
      if (s.ready && s.authenticated) {
        const ws = await reloadList();
        if (ws.length) await load(ws[0].id);
      } else {
        setCurrent(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach workspace');
    } finally {
      setLoading(false);
    }
  }, [reloadList, load, setCurrent]);

  useEffect(() => {
    alive.current = true;
    void boot();
    return () => {
      alive.current = false;
      epoch.current++;
    };
  }, [boot]);

  const refresh = useCallback(
    async (manual = false) => {
      if (locked.current || !current.current) return;
      const id = current.current.workspace.id;
      const original = current.current;
      if (manual) setRefreshing(true);
      try {
        const result = await net.get(id);
        if (!locked.current && current.current === original && result.revision >= original.revision) {
          setCurrent(result);
        }
      } catch (e) {
        if (e instanceof net.ApiError && [401, 403, 404].includes(e.status)) {
          setCurrent(null);
          setSecret(null);
          void reloadList().catch(() => {});
          toast.error('Workspace access changed. Sign in or choose another workspace.');
        }
      } finally {
        if (manual) setRefreshing(false);
      }
    },
    [setCurrent, reloadList]
  );

  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 12000);
    const onVis = () => {
      if (!document.hidden) void refresh();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false);
    };
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('keydown', onKey);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onKey);
    };
  }, [refresh]);

  const run: Act = async (name, payload) => {
    const original = current.current;
    if (!original || locked.current) return false;
    locked.current = true;
    setBusy(true);
    try {
      const next = await net.action(original, name, payload);
      if (current.current?.workspace.id !== next.workspace.id) return false;
      setCurrent(next);
      if (next.result?.inviteCode) {
        setSecret({
          title: 'One-time invitation',
          value: next.result.inviteCode,
          note:
            'Workspace ID: ' +
            next.workspace.id +
            ' · Expires ' +
            formatDate(next.result.expiresAt) +
            '. Share privately with the intended participant.'
        });
      }
      if (next.result?.deliveryCode) {
        setSecret({
          title: 'One-time receipt code',
          value: next.result.deliveryCode,
          note:
            'Give this only to the assigned rider after receiving the supplies. Expires ' +
            formatDate(next.result.expiresAt) +
            '.'
        });
      }
      toast.success(messages[name] || 'Saved to live workspace');
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action failed');
      if (e instanceof net.ApiError && (e.status === 409 || e.revision !== undefined)) {
        try {
          if (current.current?.workspace.id === original.workspace.id) {
            setCurrent(await net.get(original.workspace.id));
          }
        } catch {}
      }
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const createOrJoin = async (operation: () => Promise<net.Snapshot>) => {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    try {
      const next = await operation();
      setCurrent(next);
      setView('overview');
      setWelcome(false);
      setSecret(null);
      await reloadList();
      toast.success('Workspace ready');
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
  const nav = role ? allowed[role] : [];
  const currentView = nav.includes(view) ? view : 'overview';

  const getBadge = (v: View) => {
    if (!w) return null;
    if (v === 'allocations') {
      const n = w.allocations.filter((a) => a.status === 'reserved').length;
      return n ? <span className="nav-count alert">{n}</span> : null;
    }
    if (v === 'requests') {
      const n = w.requests.filter((r) => r.status === 'open').length;
      return n ? <span className="nav-count alert">{n}</span> : null;
    }
    if (v === 'missions') {
      const n = w.missions.filter((m) => m.status !== 'delivered').length;
      return n ? <span className="nav-count active-teal">{n}</span> : null;
    }
    return null;
  };

  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>

      {menu && (
        <button
          type="button"
          className="menu-overlay"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}

      <aside className={'sidebar ' + (menu ? 'show' : '')} aria-label="Workspace navigation">
        <button
          type="button"
          className="mobile-close"
          aria-label="Close menu"
          onClick={() => setMenu(false)}
        >
          <X size={18} />
        </button>

        <div className="brand">
          <BrandMark />
          <div>
            <strong>
              madad<span>mesh</span>
            </strong>
            <small>COMMUNITY OPERATIONS</small>
          </div>
        </div>

        <div className="workspace-label">WORKSPACE</div>
        {w && (
          <select
            className="workspace-picker"
            aria-label="Choose workspace"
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
            <option value="">Create or join another…</option>
          </select>
        )}

        <nav aria-label="Workspace views">
          {nav.map((v) => {
            const Icon = icons[v];
            const active = currentView === v && !welcome;
            return (
              <button
                type="button"
                key={v}
                className={active ? 'active' : ''}
                aria-current={active ? 'page' : undefined}
                disabled={busy}
                onClick={() => {
                  setView(v);
                  setWelcome(false);
                  setMenu(false);
                }}
              >
                <Icon size={17} />
                <span className="nav-label-txt">{names[v]}</span>
                {getBadge(v)}
                <ChevronRight className="chevron" size={14} />
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="integrity">
            <ShieldCheck size={18} />
            <div>
              <strong>
                {status?.mode === 'local-development' ? 'Isolated development' : 'Live data only'}
              </strong>
              <p>
                {status?.mode === 'local-development'
                  ? 'Local test identities and records only.'
                  : 'No fictional organizations or invented impact.'}
              </p>
            </div>
          </div>
          <div className="rail-links">
            <a href="/live">
              Operational fallback <ExternalLink size={13} />
            </a>
            <a href="/sandbox">
              Developer sandbox <ExternalLink size={13} />
            </a>
          </div>
        </div>
      </aside>

      <main id="main" className="main">
        <header className="topbar">
          <button
            type="button"
            className="mobile-menu"
            aria-label="Toggle menu"
            onClick={() => setMenu(!menu)}
          >
            <Menu size={20} />
          </button>
          <div className="breadcrumb">
            <span>MadadMesh</span>
            <ChevronRight size={14} />
            <strong>{w && !welcome ? names[currentView] : 'Get started'}</strong>
          </div>
          <div className="top-actions">
            <span
              className={
                'connection ' +
                (status?.mode === 'local-development'
                  ? 'dev'
                  : status?.ready
                    ? 'online'
                    : '')
              }
            >
              <i aria-hidden="true" />
              {status?.mode === 'local-development'
                ? 'Local test'
                : status?.ready
                  ? 'Database connected'
                  : 'Checking database'}
            </span>
            {w && (
              <button
                type="button"
                className="icon-button"
                aria-label="Refresh workspace"
                onClick={() => void refresh(true)}
                disabled={busy || refreshing}
              >
                <RefreshCw size={16} className={refreshing ? 'spinning' : ''} />
              </button>
            )}
          </div>
        </header>

        <div className="content">
          {loading ? (
            <div className="skeleton-grid" aria-busy="true" aria-label="Connecting to MadadMesh">
              <div className="skeleton-bar tall" />
              <Card title="Connecting to MadadMesh">
                <p className="hint" style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                  <Cloud size={18} /> Loading authenticated workspace…
                </p>
                <div className="skeleton-bar" style={{width: '72%'}} />
                <div className="skeleton-bar" style={{width: '54%'}} />
              </Card>
            </div>
          ) : error ? (
            <Card title="Connection problem" subtitle="Could not reach the MadadMesh backend.">
              <div className="warning">
                <AlertCircle size={17} />
                <span>{error}</span>
              </div>
              <div className="actions">
                <Button onClick={() => void boot()}>Retry connection</Button>
              </div>
            </Card>
          ) : !status?.ready ? (
            <Card title="Live database unavailable">
              <div className="warning">
                <WifiOff size={17} />
                <span>No records can be saved until the server database is configured.</span>
              </div>
              <div className="actions">
                <Button onClick={() => void boot()}>Retry</Button>
              </div>
            </Card>
          ) : !status.authenticated ? (
            <>
              <Hero
                heading="Help that actually"
                emphasis="reaches people."
                text="Coordinate essential aid with real providers, delivery teams, and community members inside a private, role-verified workspace."
              />
              <Card
                kicker="Authentication"
                title="Sign in to your network"
                subtitle="Authorized members see only their own workspace records."
              >
                <div className="signin-steps">
                  <div className="signin-step">
                    <span>1</span>
                    <strong>Request &amp; match</strong>
                    <p>Public hub needs matched to approved stock.</p>
                  </div>
                  <div className="signin-step">
                    <span>2</span>
                    <strong>Confirm &amp; fallback</strong>
                    <p>Declines release stock automatically.</p>
                  </div>
                  <div className="signin-step">
                    <span>3</span>
                    <strong>Verify receipt</strong>
                    <p>One-time 6-digit confirmation closes delivery.</p>
                  </div>
                </div>
                <div className="actions">
                  <a className="button primary" href="/signin-with-chatgpt?return_to=/">
                    Sign in with ChatGPT <ArrowRight size={16} />
                  </a>
                </div>
              </Card>
            </>
          ) : !w || welcome ? (
            <>
              <Hero
                heading="Start a community"
                emphasis="network."
                text="Create an empty workspace for real participants, or join an existing workspace using a private one-time invitation."
              />
              <Card
                kicker="Onboarding"
                title="Your workspace"
                subtitle="No organizations or impact numbers are pre-populated."
              >
                <JoinCreate
                  busy={busy}
                  onCreate={(name) => createOrJoin(() => net.create(name))}
                  onJoin={(id, code) => createOrJoin(() => net.join(id, code))}
                />
              </Card>
              {list.length > 0 && (
                <Card kicker="Available" title="Existing workspaces">
                  <div>
                    {list.map((x) => (
                      <article className="record" key={x.id}>
                        <div>
                          <strong>{x.name}</strong>
                          <p>{titleCase(x.role)}</p>
                        </div>
                        <Button disabled={busy} onClick={() => void load(x.id)}>
                          Open
                        </Button>
                      </article>
                    ))}
                  </div>
                </Card>
              )}
            </>
          ) : (
            <>
              <div className="page-title">
                <div>
                  <div className="eyebrow">CODESTORM KARACHI · KHIDMAT</div>
                  <h1>{names[currentView]}</h1>
                  <p>
                    {w.name} · Signed in as {titleCase(w.member.role)}
                  </p>
                </div>
                <div style={{display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap'}}>
                  <span className="page-meta-chip">Rev {snapshot?.revision}</span>
                  <Tag value={w.member.role} />
                </div>
              </div>

              {status.mode === 'local-development' && (
                <div className="warning">
                  <AlertCircle size={16} />
                  <span>
                    <strong>Local testing mode.</strong> These records are isolated development
                    data, not real-world impact.
                  </span>
                </div>
              )}

              <AnimatePresence mode="wait">
                <motion.div
                  key={currentView}
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  exit={{opacity: 0, y: -4}}
                  transition={{duration: 0.18, ease: 'easeOut'}}
                  style={{display: 'grid', gap: '20px'}}
                >
                  {currentView === 'overview' && (
                    <>
                      <Hero
                        heading="Turn community need into"
                        emphasis="coordinated action."
                        text="Match approved workspace participants to actual inventory, coordinate handoff, and record verified delivery outcomes."
                      />
                      <PipelineStrip w={w} />
                      {nav.length > 1 && (
                        <div className="quick-links">
                          {nav
                            .filter((v) => v !== 'overview')
                            .slice(0, 4)
                            .map((v) => {
                              const Icon = icons[v];
                              return (
                                <button type="button" key={v} onClick={() => setView(v)}>
                                  <span className="ql-left">
                                    <Icon size={17} />
                                    {names[v]}
                                  </span>
                                  <ArrowRight size={15} />
                                </button>
                              );
                            })}
                        </div>
                      )}
                      <Metrics w={w} />
                    </>
                  )}
                  {currentView === 'participants' && (
                    <Participants w={w} act={run} busy={busy} />
                  )}
                  {currentView === 'inventory' && <Inventory w={w} act={run} busy={busy} />}
                  {currentView === 'requests' && <Requests w={w} act={run} busy={busy} />}
                  {currentView === 'allocations' && <Allocations w={w} act={run} busy={busy} />}
                  {currentView === 'missions' && <Missions w={w} act={run} busy={busy} />}
                  {currentView === 'sponsorship' && <Sponsorship w={w} act={run} busy={busy} />}
                  {currentView === 'activity' && <Ledger w={w} />}
                </motion.div>
              </AnimatePresence>
            </>
          )}
        </div>

        <footer>
          <span>MadadMesh · Dignified, privacy-preserving aid coordination</span>
          <span aria-hidden="true">·</span>
          <span>Early pilot · No automatic payments</span>
        </footer>
      </main>

      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </div>
  );
}
