import { ConfirmDialog } from "../components/dialogs";
import {t,useLocale,tm} from "../i18n/index";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {createLatestRequest} from '../safetyHelpers.mjs';
import { toast } from 'sonner';
import {
  Activity,
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Box,
  ClipboardCheck,
  HeartHandshake,
  KeyRound,
  MapPin,
  ShieldCheck,
  Sparkles,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import * as net from '../api';
import { memberLabel } from '../safetyHelpers.mjs';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  Form,
  Input,
  Pagination,
  ProgressBar,
  SearchField,
  Select,
  StatTile,
  StatusBadge,
  Textarea,
  formatDate,
  formatMoney,
  formatTitle,
} from '../components/ui';

const ImpactChart = lazy(() => import('../ImpactChart'));
const CoordinationCenter = lazy(() => import('../CoordinationCenter'));

export type Act = (name: string, payload: Record<string, unknown>) => Promise<boolean>;
export type View =
  | 'overview'
  | 'radar'
  | 'participants'
  | 'inventory'
  | 'requests'
  | 'allocations'
  | 'missions'
  | 'sponsorship'
  | 'activity'
  | 'donations'
  | 'tracking'
  | 'pilot';

const str = (fd: FormData, key: string) => String(fd.get(key) || '').trim();
const num = (fd: FormData, key: string) => Number(fd.get(key));
const opts = (arr: string[]) => arr.map((id) => ({ id, label: formatTitle(id) }));

const riderEligible = (w: net.Workspace, r: net.Rider) => r.active !== false && !r.retiredAt && r.available !== false &&
  (w.member.role !== 'admin' || w.members.some(m=>m.role==='rider'&&m.entityId===r.id)) &&
  !w.missions.some(m => m.riderId === r.id && !['delivered','cancelled','partially-delivered'].includes(m.status));


/* Distinct Role-Specific Overviews */
export function RoleOverview({
  w,
  nav,
  onNavigate,
}: {
  w: net.Workspace;
  nav: View[];
  onNavigate: (v: View) => void;
}) {
  useLocale();
  const role = w.member.role;
  const openReqs = w.requests.filter((r) => r.status === 'open');
  const pendingAllocs = w.allocations.filter((a) => a.status === 'reserved');
  const activeMissions = w.missions.filter((m) => !['delivered', 'cancelled', 'partially-delivered'].includes(m.status));
  const staleCount = w.radar?.summary.unconfirmedListings ?? 0;
  const overdueCount = w.radar?.summary.overdueRequests ?? 0;

  if (role === 'citizen') {
    return (
      <div className="mm-stack">
        <div className="mm-role-banner">
          <div>
            <div className="mm-role-banner-kicker">
              <HeartHandshake size={14} aria-hidden="true" />
              <span>{t("Personal Aid Workspace")}</span>
            </div>
            <h2>{t("Need essential supplies?")}</h2>
            <p>{t("Submit a request for an approved public handoff point, follow allocation progress, and verify receipt privately with your one-time code.")+" "}</p>
          </div>
          <Button variant="light" size="lg" onClick={() => onNavigate('requests')}>{t("Request essential aid")+" "}<ArrowRight size={17} aria-hidden="true" />
          </Button>
        </div>

        <div className="mm-stat-strip mm-stat-strip--3">
          <StatTile
            label={t("My active requests")}
            value={openReqs.length}
            icon={<HeartHandshake size={15} />}
            note={t("Open in this workspace")}
          />
          <StatTile
            label={t("Reserved supplies")}
            value={pendingAllocs.length}
            icon={<Box size={15} />}
            note={t("Awaiting provider confirmation")}
          />
          <StatTile
            label={t("Active deliveries")}
            value={activeMissions.length}
            icon={<Truck size={15} />}
            note={t("Assigned missions in progress")}
          />
        </div>

        <Card
          title={t("My recent requests")}
          subtitle={t("Only your own authorized requests are visible here. Never share your receipt code before physical handoff.")}
          action={
            <Button size="sm" variant="secondary" onClick={() => onNavigate('requests')}>{t("Open requests")+" "}</Button>
          }
        >
          {w.requests.length === 0 ? (
            <EmptyState
              icon={<HeartHandshake size={26} aria-hidden="true" />}
              title={t("No aid requests yet")}
              action={
                <Button size="sm" onClick={() => onNavigate('requests')}>{t("Create your first request")+" "}</Button>
              }
            >{t("Use public community handoff points only—never home addresses or ID numbers.")+" "}</EmptyState>
          ) : (
            w.requests.slice(0, 4).map((r) => (
              <div className="mm-item-panel" key={r.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong>
                    {r.quantity} {r.category} · {r.zone}
                  </strong>
                  <StatusBadge value={r.status} />
                </div>
                <p className="mm-field-hint" style={{ margin: 0 }}>
                  {r.publicHub}{t("· Needed by")+" "}{formatDate(r.neededBy)}
                </p>
                <ProgressBar value={r.allocated} max={r.quantity} label={tm("{0} of {1} allocated",[r.allocated,r.quantity])} />
                <span className="mm-field-hint mono">
                  {r.allocated}/{r.quantity}{t("allocated ·")+" "}{r.delivered}{t("delivered")+" "}</span>
              </div>
            ))
          )}
        </Card>
      </div>
    );
  }

  if (role === 'rider') {
    return (
      <div className="mm-stack">
        <div className="mm-role-banner">
          <div>
            <div className="mm-role-banner-kicker">
              <Truck size={14} aria-hidden="true" />
              <span>{t("Delivery Mission Workspace")}</span>
            </div>
            <h2>
              {activeMissions.length
                ? tm("{0} active mission{1} assigned",[activeMissions.length,activeMissions.length === 1 ? '' : 's'])
                : t("No active missions right now")}
            </h2>
            <p>{t("Accept missions, confirm provider handoffs before pickup, optionally share GPS while active, and enter the recipient’s 6-digit code after delivery.")+" "}</p>
          </div>
          <Button variant="light" size="lg" onClick={() => onNavigate('missions')}>{t("Open missions")+" "}<ArrowRight size={17} aria-hidden="true" />
          </Button>
        </div>

        <div className="mm-stat-strip mm-stat-strip--3">
          <StatTile label={t("Assigned active")} value={activeMissions.length} icon={<Truck size={15} />} />
          <StatTile
            label={t("Awaiting acceptance")}
            value={w.missions.filter((m) => m.status === 'offered').length}
            icon={<ClipboardCheck size={15} />}
          />
          <StatTile
            label={t("Ready for receipt code")}
            value={w.missions.filter((m) => m.status === 'picked-up').length}
            icon={<KeyRound size={15} />}
          />
        </div>

        <Card
          title={t("Quick mobile checklist")}
          subtitle={t("GPS sharing is optional and requires your explicit consent inside Delivery tracking.")}
        >
          <div className="mm-quick-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            <button type="button" className="mm-quick-tile" onClick={() => onNavigate('missions')}>
              <span className="mm-quick-tile-left">
                <Truck size={18} />
                <span>{t("Missions & pickup")}</span>
              </span>
              <ArrowRight size={15} />
            </button>
            <button type="button" className="mm-quick-tile" onClick={() => onNavigate('tracking')}>
              <span className="mm-quick-tile-left">
                <MapPin size={18} />
                <span>{t("GPS & incidents")}</span>
              </span>
              <ArrowRight size={15} />
            </button>
          </div>
        </Card>
      </div>
    );
  }

  if (role === 'provider') {
    const freshnessAlerts = w.providers.flatMap((p) =>
      w.categories
        .map((c) => ({ provider: p.name, category: c, status: p.stockFreshness?.[c]?.status || 'unreported' }))
        .filter((x) => x.status !== 'fresh' && x.status !== 'unreported'),
    );
    return (
      <div className="mm-stack">
        <div className="mm-role-banner">
          <div>
            <div className="mm-role-banner-kicker">
              <Warehouse size={14} aria-hidden="true" />
              <span>{t("Inventory & Reservation Workspace")}</span>
            </div>
            <h2>{t("Keep stock fresh. Confirm reservations promptly.")}</h2>
            <p>{t("Counts older than 24 hours are excluded from new matching. Physically recount stock before updating and confirm handoffs when riders collect.")+" "}</p>
          </div>
          <Button variant="light" size="lg" onClick={() => onNavigate('inventory')}>{t("Update inventory")+" "}<ArrowRight size={17} aria-hidden="true" />
          </Button>
        </div>

        <div className="mm-stat-strip mm-stat-strip--3">
          <StatTile
            label={t("Pending reservations")}
            value={pendingAllocs.length}
            icon={<Box size={15} />}
            alert={pendingAllocs.length > 0}
            note={t("Waiting for accept/decline")}
          />
          <StatTile
            label={t("Stock needing recount")}
            value={freshnessAlerts.length}
            icon={<AlertCircle size={15} />}
            alert={freshnessAlerts.length > 0}
            note={t("Stale or unknown timestamp")}
          />
          <StatTile
            label={t("Active missions")}
            value={activeMissions.length}
            icon={<Truck size={15} />}
            note={t("Check handoff attestations")}
          />
        </div>

        {pendingAllocs.length > 0 && (
          <Banner tone="warn" title={tm("{0} reservation(s) need your decision",[pendingAllocs.length])}>{t("Review and accept or decline reserved stock so coordinators can dispatch riders or trigger fallback matching.")+" "}</Banner>
        )}

        <div className="mm-quick-grid">
          {nav
            .filter((v) => v !== 'overview')
            .slice(0, 4)
            .map((v) => (
              <button key={v} type="button" className="mm-quick-tile" onClick={() => onNavigate(v)}>
                <span className="mm-quick-tile-left">
                  <Warehouse size={17} aria-hidden="true" />
                  <span>{formatTitle(v)}</span>
                </span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            ))}
        </div>
      </div>
    );
  }

  if (role === 'sponsor') {
    const openOptions = w.sponsorshipOptions.filter((m) => m.deliveryFeePkr > m.pledgedPkr);
    return (
      <div className="mm-stack">
        <div className="mm-role-banner">
          <div>
            <div className="mm-role-banner-kicker">
              <HeartHandshake size={14} aria-hidden="true" />
              <span>{t("Transparent Contribution Workspace")}</span>
            </div>
            <h2>{t("Support delivery quotes with full transparency.")}</h2>
            <p>{t("Pledges record voluntary commitments only—no payment gateway is connected, and unpaid pledges are never counted as processed money or earnings.")+" "}</p>
          </div>
          <Button variant="light" size="lg" onClick={() => onNavigate('sponsorship')}>{t("View open quotes (")}{openOptions.length})
            <ArrowRight size={17} aria-hidden="true" />
          </Button>
        </div>

        <ImpactMetricsCard w={w} />
      </div>
    );
  }

  if (role === 'observer') {
    return (
      <div className="mm-stack">
        <div className="mm-role-banner">
          <div>
            <div className="mm-role-banner-kicker">
              <Activity size={14} aria-hidden="true" />
              <span>{t("Read-only Transparency Workspace")}</span>
            </div>
            <h2>{t("Independent aggregate oversight.")}</h2>
            <p>{t("Monitor demand, stock freshness, neighborhood gaps, and recorded outcomes. Zero personal beneficiary records, contact details, or precise rider locations are exposed.")+" "}</p>
          </div>
          <a className="mm-btn mm-btn--light mm-btn--lg" href={`${net.base}/${w.id}/report`}>
            <ArrowDownToLine size={17} aria-hidden="true" />{t("Export CSV")+" "}</a>
        </div>

        <ImpactMetricsCard w={w} />

        <Banner tone="info" title={t("Observer access scope")}>{t("Observer accounts cannot modify stock, approve participants, assign riders, or verify deliveries.")+" "}</Banner>
      </div>
    );
  }

  /* Administrator — Coordination Command Center */
  return (
    <div className="mm-stack">
      <div className="mm-role-banner">
        <div>
          <div className="mm-role-banner-kicker">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{t("Coordinator Command Center")}</span>
          </div>
          <h2>{t("Monitor needs, stock freshness, and live missions.")}</h2>
          <p>{t("Every record shown comes from the authenticated workspace. Human coordinators approve access, verify evidence, dispatch riders, and reconcile exceptions.")+" "}</p>
        </div>
        <div className="mm-actions">
          <Button variant="light" onClick={() => onNavigate('radar')}>{t("Need Radar")+" "}</Button>
          <Button variant="ghost-dark" onClick={() => onNavigate('participants')}>{t("Participants")+" "}</Button>
        </div>
      </div>

      {(overdueCount > 0 || staleCount > 0) && (
        <Banner tone="warn" title={t("Operational attention needed")}>
          {overdueCount > 0 ? tm("{0} overdue request(s). ",[overdueCount]) : ''}
          {staleCount > 0 ? tm("{0} stock listing(s) need fresh 24-hour reconfirmation.",[staleCount]) : ''}
        </Banner>
      )}

      <div className="mm-quick-grid">
        {[
          { view: 'radar' as View, label: 'Need Radar', Icon: Activity },
          { view: 'requests' as View, label: `Aid requests (${openReqs.length})`, Icon: HeartHandshake },
          { view: 'allocations' as View, label: `Reservations (${pendingAllocs.length})`, Icon: Box },
          { view: 'missions' as View, label: `Missions (${activeMissions.length})`, Icon: Truck },
        ].map(({ view, label, Icon }) => (
          <button key={view} type="button" className="mm-quick-tile" onClick={() => onNavigate(view)}>
            <span className="mm-quick-tile-left">
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        ))}
      </div>

      <Suspense
        fallback={
          <Card title={t("Live request lifecycle")}>
            <p className="mm-field-hint">{t("Loading coordination center…")}</p>
          </Card>
        }
      >
        <CoordinationCenter w={w} onNavigate={(v) => onNavigate(v)} />
      </Suspense>

      <ImpactMetricsCard w={w} />
    </div>
  );
}

export function ImpactMetricsCard({ w }: { w: net.Workspace }) {
  useLocale();
  const impact = w.impact;
  if (!impact) {
    return (
      <Card title={t("Your workspace")} subtitle={t("Only records authorized for your role are shown.")}>
        <div className="mm-stat-strip mm-stat-strip--3">
          <StatTile label={t("Visible requests")} value={w.requests.length} icon={<HeartHandshake size={15} />} />
          <StatTile
            label={t("Reserved allocations")}
            value={w.allocations.filter((a) => a.status === 'reserved').length}
            icon={<Box size={15} />}
          />
          <StatTile label={t("Visible missions")} value={w.missions.length} icon={<Truck size={15} />} />
        </div>
      </Card>
    );
  }

  return (
    <div className="mm-stack">
      <div className="mm-stat-strip">
        <StatTile
          label={t("Recorded requests")}
          value={impact.requests}
          icon={<HeartHandshake size={15} />}
          note={t("Submitted in workspace")}
        />
        <StatTile
          label={t("Verified deliveries")}
          value={impact.verifiedDeliveries}
          icon={<ClipboardCheck size={15} />}
          note={t("Confirmed by recipient OTP")}
        />
        <StatTile
          label={t("Delivery quotes")}
          value={formatMoney(impact.deliveryFeesQuotedPkr)}
          icon={<Truck size={15} />}
          note={t("Agreed quotes, not earnings")}
        />
        <StatTile
          label={t("Sponsor pledges")}
          value={formatMoney(impact.sponsorshipPledgedPkr)}
          icon={<ShieldCheck size={15} />}
          note={t("Unpaid commitments, not payments")}
        />
      </div>

      {!!impact.partialCommitmentReviewPkr&&<Banner tone="warn">{formatMoney(impact.partialCommitmentReviewPkr)}{t("unpaid partial-receipt commitments require review. Not payments.")}</Banner>}
      {!!impact.partialReceipts && (
        <Banner tone="info">
          {impact.partialReceipts}{t("partial receipt(s) recorded separately from completed missions.")+" "}</Banner>
      )}

      <Card
        title={t("Fulfillment by essential item")}
        subtitle={t("Category-specific units from live workspace records. Unlike units are never summed.")}
        action={
          <a className="mm-btn mm-btn--secondary mm-btn--sm" href={`${net.base}/${w.id}/report`}>
            <ArrowDownToLine size={14} aria-hidden="true" />{t("Export CSV")+" "}</a>
        }
      >
        <Suspense fallback={<div className="mm-field-hint">{t("Loading chart…")}</div>}>
          <ImpactChart categories={impact.categories} />
        </Suspense>

        <div className="mm-table-wrap">
          <table className="mm-table">
            <thead>
              <tr>
                <th>{t("Essential item")}</th>
                <th className="mm-num">{t("Requested")}</th>
                <th className="mm-num">{t("Allocated")}</th>
                <th className="mm-num">{t("Delivered")}</th>
                <th className="mm-num">{t("Safe allocatable")}</th>
                <th className="mm-num">{t("Reported free")}</th>
                <th className="mm-num">{t("Blocked free")}</th>
                <th className="mm-num">{t("Cancelled remainder")}</th>
              </tr>
            </thead>
            <tbody>
              {impact.categories.map((x) => (
                <tr key={x.category}>
                  <th scope="row">{formatTitle(x.category)}</th>
                  <td className="mm-num mono">{x.requested}</td>
                  <td className="mm-num mono">{x.allocated}</td>
                  <td className="mm-num mono">{x.delivered}</td>
                  <td className="mm-num mono">{x.available}</td>
                  <td className="mm-num mono">{x.reportedAvailable??x.available}</td>
                  <td className="mm-num mono">{x.blockedAvailable??0}</td>
                  <td className="mm-num mono">{x.cancelledOutstanding??0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/* Participants & Membership (Admin) */
export function ParticipantsPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  const [role, setRole] = useState<net.Role>('citizen');
  const entities = (role === 'provider' ? w.providers : role === 'rider' ? w.riders : []).filter(x => !x.retiredAt && x.active !== false);

  return (
    <div className="mm-split">
      <Card
        title={t("Register providers")}
        subtitle={t("Coordinator-created providers are pre-approved. Send a private invitation so they can join.")}
      >
        <Form
          busy={busy}
          button={t("Register provider")}
          submit={(f) => act('provider.create', { name: str(f, 'name'), zone: str(f, 'zone') })}
        >
          <Field label={t("Organization name")}>
            <Input name="name" maxLength={80} required />
          </Field>
          <Field label={t("Neighborhood")}>
            <Select name="zone" options={opts(w.zones)} />
          </Field>
        </Form>

        <div className="mm-item-divider">
          {w.providers.length === 0 ? (
            <EmptyState>{t("No registered providers yet.")}</EmptyState>
          ) : (
            w.providers.map((p) => (
              <article className="mm-record" key={p.id}>
                <div className="mm-record-main">
                  <strong>{p.name}</strong>
                  <p className="mm-record-meta">{p.zone}</p>
                </div>
                <div className="mm-actions">
                  <StatusBadge value={p.retiredAt ? 'neutral' : p.approved ? 'approved' : 'pending approval'} label={p.retiredAt ? t("Retired historical record") : undefined} />
                  <Button
                    size="sm"
                    disabled={busy || !!p.retiredAt}
                    variant="secondary"
                    onClick={() => void act('provider.approve', { providerId: p.id, approved: !p.approved })}
                  >
                    {p.approved ? t("Remove approval") : t("Approve")}
                  </Button>
                </div>
              </article>
            ))
          )}
        </div>
      </Card>

      <Card
        title={t("Register riders")}
        subtitle={t("Register delivery riders before issuing private role invitations.")}
      >
        <Form
          busy={busy}
          button={t("Register rider")}
          submit={(f) => act('rider.create', { name: str(f, 'name'), zone: str(f, 'zone') })}
        >
          <Field label={t("Rider display name")}>
            <Input name="name" maxLength={80} required />
          </Field>
          <Field label={t("Neighborhood")}>
            <Select name="zone" options={opts(w.zones)} />
          </Field>
        </Form>

        <div className="mm-item-divider">
          {w.riders.length === 0 ? (
            <EmptyState>{t("No registered riders yet.")}</EmptyState>
          ) : (
            w.riders.map((r) => (
              <article className="mm-record" key={r.id}>
                <div className="mm-record-main">
                  <strong>{r.name}</strong>
                  <p className="mm-record-meta">{r.zone}</p>
                </div>
                <StatusBadge value={r.retiredAt ? 'neutral' : r.active ? 'active' : 'inactive'} label={r.retiredAt ? t("Retired historical record") : undefined} />
              </article>
            ))
          )}
        </div>
      </Card>

      <Card
        title={t("Invite a participant")}
        subtitle={t("One-time invitation grants a single role. Share privately with the intended participant.")}
      >
        <Form
          busy={busy}
          button={t("Create invitation")}
          submit={(f) => act('member.invite', { role, entityId: str(f, 'entityId') || null })}
        >
          <Field label={t("Participant role")}>
            <select className="mm-select" value={role} onChange={(e) => setRole(e.target.value as net.Role)}>
              {['citizen', 'provider', 'rider', 'sponsor', 'observer'].map((r) => (
                <option key={r} value={r}>
                  {formatTitle(r)}
                </option>
              ))}
            </select>
          </Field>
          {(role === 'provider' || role === 'rider') && (
            <Field label={t("Assigned participant")}>
              <Select key={role} name="entityId" options={entities.map((x) => ({ id: x.id, label: x.name }))} />
            </Field>
          )}
        </Form>
      </Card>

      <Card
        title={t("Workspace membership")}
        subtitle={t("Membership and permissions are enforced strictly by the server.")}
      >
        {w.members.map((m) => {
          const {name, reference} = memberLabel(m,(w as net.Workspace & {onboarding?: {applications?: {memberId?: string; status: string; displayName: string}[]}}).onboarding?.applications || [],w.providers,w.riders);
          return (
            <article className="mm-record" key={m.id}>
              <div className="mm-record-main">
                <strong>{name} · {formatTitle(m.role)}</strong>
                <p className="mm-record-meta">{t("Member reference:")+" "}{reference}</p>
              </div>
              {m.role !== 'admin' && (
                <ConfirmDialog
                  size="sm"
                  label={t("Revoke")}
                  body={'Remove workspace access for '+name+' ('+formatTitle(m.role)+', member '+reference+')? Check the intended member before confirming. Provider or rider records are retired for historical accountability; register a new representative as a new entity.'}
                  busy={busy}
                  onConfirm={() => void act('member.revoke', { memberId: m.id })}
                />
              )}
            </article>
          );
        })}
      </Card>
    </div>
  );
}

/* Inventory Panel (Provider & Admin) */
export function InventoryPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  return (
    <div className="mm-split mm-split--weighted">
      <Card
        title={t("Confirm actual stock")}
        subtitle={t("Counts older than 24 hours, or without a confirmation timestamp, are excluded from new matching. Accurate shortages are recorded; blocked commitments require coordinator review instead of invented counts. Physical custody is deducted once at handoff.")}
      >
        {!w.providers.length ? (
          <EmptyState>{t("Register a provider before entering stock.")}</EmptyState>
        ) : (
          <Form
            busy={busy}
            button={t("Save confirmed stock")}
            submit={(f) =>
              act('stock.set', {
                providerId: str(f, 'providerId'),
                category: str(f, 'category'),
                quantity: num(f, 'quantity'),
                ...(w.pilot?.enabled && {
                  quality: {
                    physicallyConfirmed: f.get('physicallyConfirmed') === 'on',
                    safeQuantity: num(f, 'safeQuantity'),
                    condition: str(f, 'condition'),
                    expiryAt: str(f, 'expiryAt') ? new Date(str(f, 'expiryAt')).toISOString() : null,
                    reference: str(f, 'qualityReference'),
                    batchId: str(f, 'batchId'),
                    sourceReference: str(f, 'sourceReference'),
                  },
                }),
              })
            }
          >
            <Field label={t("Provider")}>
              <Select name="providerId" options={w.providers.filter(p => !p.retiredAt).map((p) => ({ id: p.id, label: p.name }))} />
            </Field>
            <Field label={t("Essential item")}>
              <Select name="category" options={opts(w.categories)} />
            </Field>
            <Field label={t("Total on-hand quantity")}>
              <Input name="quantity" type="number" min={0} max={100000} required />
            </Field>
            {w.pilot?.enabled && (
              <>
                <Field label={t("Physically safe units (undamaged & unexpired)")}>
                  <Input name="safeQuantity" type="number" min={0} max={100000} required />
                </Field>
                <Field label={t("Packaging condition")}>
                  <Select name="condition" options={opts(['intact', 'damaged', 'unknown'])} />
                </Field>
                <Field label={t("Earliest expiry (required for consumables)")}>
                  <Input name="expiryAt" type="datetime-local" />
                </Field>
                <Field label={t("Batch / lot ID")}>
                  <Input name="batchId" maxLength={80} pattern="[-A-Za-z0-9_.]{3,80}" required />
                </Field>
                <Field label={t("Stock source reference")}>
                  <Input name="sourceReference" maxLength={80} pattern="[-A-Za-z0-9_.]{3,80}" required />
                </Field>
                <Field label={t("Internal count reference (no personal data)")}>
                  <Input name="qualityReference" maxLength={80} pattern="[-A-Za-z0-9_.]{3,80}" required />
                </Field>
                <label className="mm-check-row">
                  <input type="checkbox" name="physicallyConfirmed" required />
                  <span>{t("Confirm actual count, condition, and expiry")}</span>
                </label>
              </>
            )}
          </Form>
        )}
      </Card>

      <Card
        title={t("Provider availability & freshness")}
        subtitle={t("Distinguishes fresh (<24h), stale (>24h), unknown (no timestamp), and unreported counts. Not independently audited.")}
      >
        {!w.providers.length ? (
          <EmptyState>{t("No provider inventory recorded yet.")}</EmptyState>
        ) : (
          <div className="mm-stack">
            {w.providers.map((p) => (
              <div className="mm-item-panel" key={p.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div>
                    <strong>{p.name}</strong>
                    <p className="mm-record-meta" style={{ marginTop: '0.1rem' }}>
                      {p.zone}
                    </p>
                  </div>
                  <StatusBadge value={p.retiredAt ? 'retired historical record' : p.approved ? 'approved' : 'pending approval'} />
                </div>

                <div className="mm-table-wrap">
                  <table className="mm-table">
                    <thead>
                      <tr>
                        <th>{t("Item")}</th>
                        <th className="mm-num">{t("On hand")}</th>
                        <th className="mm-num">{t("Reported free")}</th>
                        <th className="mm-num">{t("Fresh safe allocatable")}</th>
                        <th>{t("Freshness")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {w.categories.map((c) => {
                        const f = p.stockFreshness?.[c];
                        return (
                          <tr key={c}>
                            <th scope="row">{formatTitle(c)}</th>
                            <td className="mm-num mono">{p.stock?.[c] || 0}</td>
                            <td className="mm-num mono">{p.available?.[c] || 0}</td>
                            <td className="mm-num mono">{p.safeAvailable?.[c] || 0}</td>
                            <td>
                              <StatusBadge value={f?.status || 'unknown'} />
                              {f?.lastConfirmedAt && (
                                <span className="mm-field-hint" style={{ display: 'block', marginTop: 3 }}>
                                  {formatDate(f.lastConfirmedAt)}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* Request Form & List (Citizen & Admin) */
type IntakeSuggestion=net.Intake&{missingFields?:string[];ambiguousFields?:string[];needsClarification?:boolean;notice?:string;geminiPreview?:string;previewToken?:string;humanReviewRequired?:boolean};
function RequestForm({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  const [natural, setNatural] = useState('');
  const [parsing, setParsing] = useState(false);
  const [extraction, setExtraction] = useState<IntakeSuggestion | null>(null);
  const [intakeError,setIntakeError]=useState('');
  const [adultProfessional,setAdultProfessional]=useState(false);
  const [externalConsent,setExternalConsent]=useState(false);
  const [reviewedAiFields,setReviewedAiFields]=useState(false);
  const [category, setCategory] = useState('');
  const [quantity, setQuantity] = useState('');
  const [zone, setZone] = useState('');
  const [description, setDescription] = useState('');

  const intakeRequest=useRef(createLatestRequest());
  useEffect(()=>{intakeRequest.current.cancel();setExtraction(null);setAdultProfessional(false);setExternalConsent(false);setReviewedAiFields(false);return ()=>intakeRequest.current.cancel();},[w.id]);
  function resetIntakeConsent(){setAdultProfessional(false);setExternalConsent(false);setReviewedAiFields(false);}
  function editNatural(text:string){intakeRequest.current.cancel();setParsing(false);setExtraction(null);setIntakeError('');resetIntakeConsent();setNatural(text)}
  async function parse(mode:'local'|'gemini'='local') {
    if (!natural.trim()||parsing) return;
    const prior=extraction;
    if(mode==='gemini'&&(w.member.role!=='admin'||!prior?.geminiPreview||!prior.previewToken||!adultProfessional||!externalConsent))return;
    const request=intakeRequest.current.begin();setParsing(true);setIntakeError('');setReviewedAiFields(false);
    if(mode==='local'){setExtraction(null);resetIntakeConsent();}

    try {
      const response=await fetch('/api/intake',{method:'POST',credentials:'same-origin',cache:'no-store',signal:request.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({text:natural,workspaceId:w.id,mode,...(mode==='gemini'?{approvedPreview:prior?.geminiPreview,previewToken:prior?.previewToken,externalConfirmed:externalConsent,adultProfessionalConfirmed:adultProfessional}:{})})});
      const output=await response.json().catch(()=>null);
      if(!response.ok||!output)throw Error(output?.error||'Intake unavailable.');
      if(request.isCurrent()){setExtraction(output as IntakeSuggestion);resetIntakeConsent();}
    } catch (e) {
      if(request.isCurrent())setIntakeError(e instanceof Error ? e.message : 'Intake unavailable. Enter the details manually.');
    } finally {
      if(request.isCurrent())setParsing(false);request.finish();
    }
  }
  function applySuggestions(){
    if(!extraction||(extraction.source==='gemini'&&!reviewedAiFields))return;
    const item=extraction.category?.toLowerCase();
    if(item&&w.categories.includes(item))setCategory(current=>current||item);
    if(extraction.quantity!=null)setQuantity(current=>current||String(extraction.quantity));
    if(extraction.zone&&w.zones.includes(extraction.zone)){const candidate=extraction.zone;setZone(current=>current||candidate)}
    toast.info('Only blank fields were filled. Review and correct every detail before saving.');
  }

  return (
    <Card
      title={t("Request essential aid")}
      subtitle={t("Use public meeting points only. Do not enter phone numbers, ID documents, or home addresses.")}
    >
      <div className="mm-intake">
        <p className="mm-card-kicker" style={{ margin: 0 }}>
          <Sparkles size={13} aria-hidden="true" />{t("Smart intake helper")+" "}</p>
        <p>{t("Describe only the essential item, quantity, neighborhood and deadline in Urdu, Roman Urdu, or English. Do not include personal or medical details. Extraction is local by default. Restricted AI, if authorized, requires review of a minimized task-only preview and separate consent.")}</p>
        <Textarea
          aria-label={t("Describe aid request")}
          placeholder={t("e.g. Lyari mein bees ration packs chahiye")}
          value={natural}
          onChange={(e) => editNatural(e.target.value)}
          maxLength={400}
        />
        <div>
          <Button size="sm" variant="secondary" disabled={parsing || busy || !natural.trim()} onClick={() => void parse()}>
            {parsing ? t("Extracting…") : t("Extract details")}
          </Button>
        </div>
        {intakeError && <Banner tone="error" role="alert">{intakeError}</Banner>}
        {extraction && (
          <div className="mm-stack" role="status">
            <p className="mm-field-hint">{t("Source:")+" "}{extraction.source === 'gemini' ? t("Restricted Gemini suggestion (requires review)") : t("Local rules")}. {extraction.notice || ''}</p>
            <p><strong>{t("Review suggestions:")}</strong> {extraction.category||t("Item needs clarification")} · {extraction.quantity??t("Quantity needs clarification")} · {extraction.zone||t("Neighborhood needs clarification")} · {extraction.deadline||t("Time not confirmed")}</p>
            {extraction.missingFields?.length ? <p className="mm-field-hint">{t("Clarify manually:")+" "}{extraction.missingFields.join(', ')}.</p> : null}
            {extraction.deadline && <p className="mm-field-hint">{t("Suggested time")+" "}{extraction.deadline}{t("; select the actual date manually.")}</p>}
            {w.pilot?.enabled&&extraction.zone&&<p className="mm-field-hint">{t("Choose an approved hub in")+" "}{extraction.zone}{t("manually.")}</p>}
            {extraction.ambiguousFields?.length ? <Banner tone="warn">{t("Conflicting or ambiguous details:")+" "}{extraction.ambiguousFields.join(', ')}{t(". Check them manually.")}</Banner> : null}
            {extraction.source==='gemini'&&<label className="mm-check-row"><input type="checkbox" checked={reviewedAiFields} onChange={e=>setReviewedAiFields(e.target.checked)}/>{t("I personally checked these suggestions against the request.")}</label>}
            <Button size="sm" variant="secondary" disabled={busy||parsing||(extraction.source==='gemini'&&!reviewedAiFields)} onClick={applySuggestions}>{t("Fill blank fields from suggestions")}</Button>
            <p className="mm-field-hint">{t("Existing fields are never overwritten. Verify every detail before submitting.")}</p>
            {w.member.role==='admin'&&extraction.geminiPreview&&extraction.previewToken&&(
              <div className="mm-stack">
                <strong>{t("Optional restricted AI extraction")}</strong>
                <p className="mm-field-hint">{t("Exact minimized task-only data that would be sent to Gemini. External processing is optional; you can enter missing fields manually. Remove anything private first.")}</p>
                <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',margin:0}} data-testid="gemini-preview">{extraction.geminiPreview}</pre>
                <label className="mm-check-row"><input type="checkbox" checked={adultProfessional} onChange={e=>setAdultProfessional(e.target.checked)}/>{t("I am an adult, authorized professional coordinator, using this for the approved work purpose.")}</label>
                <label className="mm-check-row"><input type="checkbox" checked={externalConsent} onChange={e=>setExternalConsent(e.target.checked)}/>{t("I reviewed the exact preview, confirm it contains no personal or sensitive data, and consent to sending it to Gemini.")}</label>
                <Button size="sm" variant="secondary" disabled={busy||parsing||!adultProfessional||!externalConsent} onClick={()=>void parse('gemini')}>{t("Send reviewed preview to Gemini")}</Button>
              </div>
            )}
          </div>
        )}
      </div>

      <Form
        busy={busy||parsing}
        button={t("Create aid request")}
        submit={async (f) => {
          const neededBy = str(f, 'neededBy');
          const ok = await act('request.create', {
            category,
            quantity: Number(quantity),
            ...(w.pilot?.enabled ? { hubId: str(f, 'hubId') } : { zone, publicHub: str(f, 'publicHub') }),
            description,
            ...(w.member.role==='admin'&&str(f,'exceptionReason')?{exceptionReason:str(f,'exceptionReason')}:{ }),
            ...(neededBy ? { neededBy: new Date(neededBy).toISOString() } : {}),
          });
          if (ok) {
            intakeRequest.current.cancel();setParsing(false);setIntakeError('');resetIntakeConsent();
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
        <Field label={t("Essential item")}>
          <select
            name="category"
            className="mm-select"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">{t("Select…")}</option>
            {opts(w.categories).map((x) => (
              <option key={x.id} value={x.id}>
                {t(x.label)}
              </option>
            ))}
          </select>
        </Field>
        {w.requestPolicy && <p className="mm-field-hint">{t("Pilot limit:")+" "}{w.requestPolicy.activeRequests}{t("active requests and")+" "}{w.requestPolicy.outstandingUnitsPerCategory}{t("outstanding units per category, per recipient account. Stock is reserved only after coordinator approval.")}</p>}
        {w.member.role==='admin' && <Field label={t("Quota exception reason (only if needed)")}><Input name="exceptionReason" minLength={8} maxLength={200}/></Field>}
        <Field label={t("Units needed")}>
          <Input
            name="quantity"
            type="number"
            required
            min={1}
            max={1000}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </Field>
        {w.pilot?.enabled ? (
          <Field
            label={t("Approved public handoff hub")}
            hint={
              !w.pilot.hubs.some((h) => h.status === 'approved')
                ? 'Ask your coordinator to approve a public hub first.'
                : undefined
            }
          >
            <Select
              name="hubId"
              options={w.pilot.hubs
                .filter((h) => h.status === 'approved')
                .map((h) => ({ id: h.id, label: `${h.name} · ${h.zone}` }))}
            />
          </Field>
        ) : (
          <>
            <Field label={t("Neighborhood")}>
              <select
                name="zone"
                className="mm-select"
                required
                value={zone}
                onChange={(e) => setZone(e.target.value)}
              >
                <option value="">{t("Select…")}</option>
                {opts(w.zones).map((x) => (
                  <option key={x.id} value={x.id}>
                    {t(x.label)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Public handoff point (legacy)")}>
              <Input name="publicHub" maxLength={100} required placeholder={t("Community hall or distribution point")} />
            </Field>
          </>
        )}
        <Field label={t("Needed by (optional)")}>
          <Input name="neededBy" type="datetime-local" />
        </Field>
        <Field label={t("Description (optional)")}>
          <Textarea
            name="description"
            maxLength={200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </Form>
    </Card>
  );
}

export function RequestsPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  const creator = ['admin', 'citizen'].includes(w.member.role);
  const eligibleRiders = w.riders.filter(r => riderEligible(w,r));
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return w.requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.category.toLowerCase().includes(q) ||
        r.zone.toLowerCase().includes(q) ||
        r.publicHub.toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
      );
    });
  }, [w.requests, query, statusFilter]);

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className={creator ? 'mm-split mm-split--weighted' : 'mm-stack'}>
      {creator && <RequestForm key={w.id} w={w} act={act} busy={busy} />}
      <Card
        title={t("Aid requests")}
        subtitle={t("Matching uses fresh, approved stock only. Deadlines are coordination cues, not medical triage.")}
      >
        {w.requests.length > 0 && (
          <div className="mm-filter-bar">
            <Field label={t("Search")}>
              <SearchField
                value={query}
                onChange={(v) => {
                  setQuery(v);
                  setPage(1);
                }}
                placeholder={t("Category, zone, or hub…")}
              />
            </Field>
            <Field label={t("Status")}>
              <select
                className="mm-select"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">{t("All")}</option>
                <option value="open">{t("Open")}</option>
                <option value="dispatched">{t("Dispatched")}</option>
                <option value="delivered">{t("Delivered")}</option>
                <option value="cancelled">{t("Cancelled")}</option>
              </select>
            </Field>
          </div>
        )}

        {filtered.length === 0 ? (
          <EmptyState>{t("No authorized aid requests match this view.")}</EmptyState>
        ) : (
          <>
            <div className="mm-stack">
              {paged.map((r) => {
                const open = r.status === 'open';
                const canManage = open && (w.member.role === 'admin' || r.mine);
                const canMatch = open && w.member.role === 'admin';
                const accepted = w.allocations
                  .filter((a) => a.requestId === r.id && a.status === 'accepted')
                  .reduce((sum, a) => sum + a.qty, 0);
                const urgent = r.deadlineStatus === 'overdue';
                const soon = r.deadlineStatus === 'due-soon';
                return (
                  <article
                    className={`mm-item-panel ${urgent ? 'mm-item-panel--urgent' : soon ? 'mm-item-panel--warn' : ''}`}
                    key={r.id}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div>
                        <strong>
                          {r.quantity} {r.category}
                        </strong>
                        <p className="mm-record-meta" style={{ marginTop: '0.15rem' }}>
                          <MapPin size={14} aria-hidden="true" />
                          {r.zone} · {r.publicHub}
                        </p>
                      </div>
                      <div className="mm-actions">
                        <StatusBadge value={r.status} />
                        {open && <StatusBadge value={r.approvalStatus==='approved'?'approved':'pending'} label={r.approvalStatus==='approved'?t("Approved"):t("Pending coordinator approval")} />}
                        {r.deadlineStatus && ['overdue', 'due-soon'].includes(r.deadlineStatus) && (
                          <StatusBadge value={r.deadlineStatus} />
                        )}
                      </div>
                    </div>

                    {r.description && (
                      <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
                        {r.description}
                      </p>
                    )}

                    <ProgressBar value={r.allocated} max={r.quantity} />
                    <p className="mm-field-hint mono" style={{ margin: 0 }}>
                      {r.allocated}/{r.quantity}{t("allocated ·")+" "}{r.delivered}{t("delivered · Needed:")}{' '}
                      {formatDate(r.neededBy)}
                    </p>

                    {canManage && (
                      <div className="mm-actions">
                        {canMatch && <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => void act('request.match', { requestId: r.id })}
                        >
                          {r.approvalStatus==='approved'?t("Match available supply"):t("Approve and match supply")}
                        </Button>}
                        <ConfirmDialog
                          size="sm"
                          label={t("Cancel request")}
                          body={t("Confirm no goods physically changed custody. This cancels only the remaining uncollected request; verified units are retained.")}
                          busy={busy}
                          onConfirm={() => void act('request.cancel', { requestId: r.id, confirmedNoPhysicalHandoff: true })}
                        />
                      </div>
                    )}

                    {canMatch && r.approvalStatus!=='approved' && <details className="mm-item-divider">
                      <summary>{t("Document a coordinator quota exception")}</summary>
                      <Form busy={busy} button={t("Approve exception and match")} submit={f=>act('request.match',{requestId:r.id,exceptionReason:str(f,'exceptionReason')})}>
                        <Field label={t("Exception reason")}><Input name="exceptionReason" minLength={8} maxLength={200} required/></Field>
                      </Form>
                    </details>}
                    {canManage && (
                      <div className="mm-item-divider">
                        <Form
                          busy={busy}
                          variant="secondary"
                          button={t("Update deadline")}
                          submit={(f) =>
                            act('request.reschedule', {
                              requestId: r.id,
                              neededBy: new Date(str(f, 'newDeadline')).toISOString(),
                            })
                          }
                        >
                          <Field label={t("New future deadline")}>
                            <Input name="newDeadline" type="datetime-local" required />
                          </Field>
                        </Form>
                      </div>
                    )}

                    {w.pilot?.enabled && (w.member.role === 'admin' || r.mine && open) && ['open','dispatched'].includes(r.status) && (
                      <details className="mm-item-divider">
                        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t("Reassign to another approved public hub before handoff")}</summary>
                        <p className="mm-field-hint">{t("If goods physically changed custody, report an incident instead.")}</p>
                        <Form busy={busy} variant="secondary" button={t("Reassign handoff hub")} submit={f => act('request.reassignHub',{requestId:r.id,hubId:str(f,'hubId'),reason:str(f,'reason'),confirmedNoPhysicalHandoff:f.get('noHandoff')==='on'})}>
                          <Field label={t("Replacement approved hub")}><Select name="hubId" options={w.pilot!.hubs.filter(h=>h.status==='approved'&&h.id!==r.hubId).map(h=>({id:h.id,label:h.name+' · '+h.zone}))}/></Field>
                          <Field label={t("Hub reassignment reason")}><Select name="reason" options={opts(['hub-suspended','hub-unsafe','recipient-access','other'])}/></Field>
                          <label className="mm-check-row"><input name="noHandoff" type="checkbox" required/><span>{t("I checked that no goods physically changed custody.")}</span></label>
                        </Form>
                      </details>
                    )}

                    {w.member.role === 'admin' && open && accepted === r.quantity - r.delivered && eligibleRiders.length > 0 && !['review-hub','resolve-unsafe-stock','recover-recipient-reference'].includes(w.radar?.actions.find(a=>a.requestId===r.id)?.nextAction||'') && (
                      <div className="mm-item-divider">
                        <Form
                          busy={busy}
                          button={t("Dispatch rider")}
                          submit={(f) =>
                            act('mission.dispatch', {
                              requestId: r.id,
                              riderId: str(f, 'riderId'),
                              deliveryFeePkr: num(f, 'deliveryFeePkr'),
                            })
                          }
                        >
                          <div className="mm-form-grid">
                            <Field label={t("Assigned rider")}>
                              <Select name="riderId" options={eligibleRiders.map((x) => ({ id: x.id, label: x.name }))} />
                            </Field>
                            <Field label={t("Agreed delivery quote (PKR; not payment)")}>
                              <Input name="deliveryFeePkr" type="number" min={0} max={100000} defaultValue={0} />
                            </Field>
                          </div>
                        </Form>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            <Pagination page={page} pageSize={pageSize} total={filtered.length} onPage={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}

/* Response deadlines are server-enforced; the clock is informational. */
function useResponseClock(){
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{const refresh=()=>setNow(Date.now());const timer=window.setInterval(refresh,1000);document.addEventListener('visibilitychange',refresh);return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}},[]);
 return now;
}
function responseOverdue(offer:net.ResponseOffer,now:number){return offer.responseStatus==='overdue'||(!!offer.respondBy&&Date.parse(offer.respondBy)<=now)}
function ResponseDeadline({offer,now}:{offer:net.ResponseOffer;now:number}){
  useLocale();
 if(offer.expiredAt||offer.offerExpiredAt)return <p className="mm-field-hint">{t("Response window expired. Coordinator review available.")}</p>;
 if(offer.responseStatus==='closed')return null;
 if(!offer.respondBy)return <p className="mm-field-hint">{t("Legacy offer: no recorded response deadline. Coordinator review required.")}</p>;
 const seconds=Math.max(0,Math.ceil((Date.parse(offer.respondBy)-now)/1000));
 return <p className="mm-field-hint"><strong>{responseOverdue(offer,now)?t("Response overdue"):Math.floor(seconds/60)+'m '+String(seconds%60).padStart(2,'0')+'s remaining'}</strong>{t("· Respond by")+" "}{formatDate(offer.respondBy)}. {responseOverdue(offer,now)?t("Do not accept; contact the coordinator."):''}</p>;
}
/* Allocations / Reservations */
export function AllocationsPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  const now=useResponseClock();
  return (
    <div className="mm-stack">
    {w.member.role==='admin'&&w.requestPolicy&&<Card title={t("Recipient request limits")} subtitle={t("Changes apply to new requests and approvals. Existing accepted commitments are not automatically released.")}>
      <Form busy={busy} button={t("Save request limits")} submit={f=>act('request.policy.configure',{activeRequests:num(f,'activeRequests'),outstandingUnitsPerCategory:num(f,'outstandingUnitsPerCategory')})}>
        <div className="mm-form-grid"><Field label={t("Active requests per account")}><Input name="activeRequests" type="number" min={1} max={20} defaultValue={w.requestPolicy.activeRequests} required/></Field><Field label={t("Outstanding units per category")}><Input name="outstandingUnitsPerCategory" type="number" min={1} max={1000} defaultValue={w.requestPolicy.outstandingUnitsPerCategory} required/></Field></div>
      </Form>
    </Card>}
    {w.member.role==='admin'&&w.slaPolicy&&<Card title={t("Response policy")} subtitle={t("New offers use these windows. Existing deadlines never change silently; review legacy offers manually.")}>
      <Form key={w.slaPolicy.providerMinutes+'-'+w.slaPolicy.riderMinutes} busy={busy} button={t("Save response windows")} submit={f=>act('sla.configure',{providerMinutes:num(f,'providerMinutes'),riderMinutes:num(f,'riderMinutes')})}>
        <div className="mm-form-grid"><Field label={t("Provider response (minutes)")}><Input name="providerMinutes" type="number" min={5} max={1440} defaultValue={w.slaPolicy.providerMinutes} required/></Field><Field label={t("Rider response (minutes)")}><Input name="riderMinutes" type="number" min={2} max={120} defaultValue={w.slaPolicy.riderMinutes} required/></Field></div>
      </Form>
      <Button variant="secondary" disabled={busy} onClick={()=>void act('sla.sweep',{})}>{t("Process overdue offers")}</Button>
      <p className="mm-field-hint">{t("Only unaccepted, pre-custody offers are eligible. Accepted stock and sponsor pledges stay protected.")}</p>
    </Card>}
    <Card
      title={t("Stock reservations")}
      subtitle={t("Declining releases reserved stock and triggers deterministic fallback matching across eligible providers.")}
    >
      {w.allocations.length === 0 ? (
        <EmptyState>{t("No stock reservations yet.")}</EmptyState>
      ) : (
        w.allocations.map((a) => (
          <article className="mm-item-panel" key={a.id}>
            <div className="mm-record">
            <div className="mm-record-main">
              <strong>
                {a.qty} {a.category}
              </strong>
              <p className="mm-record-meta">
                {w.providers.find((p) => p.id === a.providerId)?.name || t("Assigned provider")} ·{' '}
                {w.requests.find((r) => r.id === a.requestId)?.zone || t("Allocated request")}
              </p>
              {(a.status==='reserved'||a.expiredAt)&&<ResponseDeadline offer={a} now={now}/>}
            </div>
            <div className="mm-actions">
              <StatusBadge value={a.status} />
              {['admin', 'provider'].includes(w.member.role) && a.status === 'reserved' && (
                <>
                  <Button
                    size="sm"
                    disabled={busy||responseOverdue(a,now)}
                    onClick={() => void act('allocation.decide', { allocationId: a.id, accept: true })}
                  >{t("Accept")+" "}</Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy||responseOverdue(a,now)}
                    onClick={() => void act('allocation.decide', { allocationId: a.id, accept: false })}
                  >{t("Decline")+" "}</Button>
                </>
              )}
            </div>
            </div>
            {['admin','provider'].includes(w.member.role) && ['reserved','accepted'].includes(a.status) && (
              <details className="mm-item-divider">
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t("Release blocked reservation")}</summary>
                <p className="mm-field-hint">{t("Only the coordinator can release dispatched reservations. If physical handoff occurred, report an incident instead.")}</p>
                <Form busy={busy} button={t("Release for rematching")} variant="secondary" submit={f=>act('allocation.release',{allocationId:a.id,reason:str(f,'reason'),confirmedNoPhysicalHandoff:f.get('noHandoff')==='on'})}>
                  <Field label={t("Release reason")}><Select name="reason" options={opts(['stock-shortage','stock-unsafe','provider-unavailable','provider-verification','reassign-provider','other'])}/></Field>
                  <label className="mm-check-row"><input name="noHandoff" type="checkbox" required/><span>{t("I checked that no goods physically changed custody.")}</span></label>
                </Form>
              </details>
            )}
          </article>
        ))
      )}
    </Card>
    </div>
  );
}

/* Delivery Missions (Rider-optimized large targets) */
export function MissionsPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  const isRider = w.member.role === 'rider';
  const now=useResponseClock();
  const self = w.riders.find(r=>r.id===w.member.entityId);
  const eligible = w.riders.filter(r=>riderEligible(w,r));

  return (
    <div className="mm-stack">
    {isRider && self && <Card title={t("Rider availability")} subtitle={t("Off duty prevents new offers and acceptance, not an existing accepted mission. Report an incident or contact the coordinator if you cannot safely continue.")}>
      <div className="mm-actions"><StatusBadge value={self.available===false?'off-duty':'available'}/><Button variant="secondary" disabled={busy||self.active===false} onClick={()=>void act('rider.availability',{available:self.available===false})}>{self.available===false?t("Mark available"):t("Go off duty")}</Button></div>
    </Card>}
    <Card
      title={t("Delivery missions")}
      subtitle={t("Newly dispatched missions require all provider handoff attestations before pickup. Delivery quotes are not payments.")}
    >
      {w.member.role==='admin'&&<Button variant="secondary" disabled={busy} onClick={()=>void act('sla.sweep',{})}>{t("Process overdue offers")}</Button>}
      {w.missions.length === 0 ? (
        <EmptyState icon={<Truck size={26} aria-hidden="true" />}>{t("No authorized delivery missions.")}</EmptyState>
      ) : (
        <div className="mm-stack">
          {w.missions.map((m) => {
            const r = w.requests.find((x) => x.id === m.requestId);
            return (
              <article className="mm-item-panel" key={m.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: '1.05rem' }}>
                      {r ? `${m.quantity??w.allocations.filter(a=>m.allocationIds.includes(a.id)).reduce((n,a)=>n+a.qty,0)} ${r.category} · ${r.zone}` : t("Delivery mission")}
                    </strong>
                    <p className="mm-record-meta" style={{ marginTop: '0.15rem' }}>
                      {r?.publicHub || t("Assigned public handoff")} · {formatMoney(m.deliveryFeePkr || 0)}{t("fee quote")+" "}</p>
                  </div>
                  <StatusBadge value={m.status} />
                </div>

                {(m.status==='offered'||m.offerExpiredAt)&&<ResponseDeadline offer={m} now={now}/>}
                {m.scheduledPickupAt && (
                  <p className="mm-field-hint" style={{ margin: 0 }}>
                    {m.pickupScheduleEnforced?t("Pickup not before"):t("Legacy advisory pickup time")}: {formatDate(m.scheduledPickupAt)}
                  </p>
                )}

                <div style={{ display: 'grid', gap: '0.2rem' }}>
                  {m.allocationIds
                    .map((id) => w.allocations.find((a) => a.id === id))
                    .filter((a): a is net.Allocation => !!a)
                    .map((a) => (
                      <p className="mm-field-hint" key={a.id} style={{ margin: 0 }}>{t("Collect")+" "}{a.qty} {a.category}{t("from")}{' '}
                        <strong>{w.providers.find((p) => p.id === a.providerId)?.name || t("Assigned provider")}</strong>
                      </p>
                    ))}
                </div>

                <div className="mm-actions" style={{ flexDirection: isRider ? 'column' : 'row', alignItems: isRider ? 'stretch' : 'center' }}>
                  {w.member.role === 'admin' && ['offered', 'accepted','awaiting-reassignment'].includes(m.status) && (
                    <ConfirmDialog
                      size="sm"
                      label={t("Cancel mission")}
                      body={t("Confirm no goods physically changed custody. If there was an actual handoff, report an incident instead.")}
                      busy={busy}
                      onConfirm={() => void act('mission.cancel', { missionId: m.id, confirmedNoPhysicalHandoff:true })}
                    />
                  )}
                  {isRider && m.status === 'offered' && (
                    <Button
                      size="lg"
                      full
                      disabled={busy||self?.available===false||m.incidentStatus==='open'||responseOverdue(m,now)}
                      onClick={() => void act('mission.accept', { missionId: m.id })}
                    >{t("Accept mission")+" "}</Button>
                  )}
                  {isRider && m.status === 'accepted' && m.incidentStatus !== 'open' && (
                    <Button
                      size="lg"
                      full
                      disabled={busy||(m.pickupScheduleEnforced===true&&!!m.scheduledPickupAt&&Date.parse(m.scheduledPickupAt)>Date.now())||(m.handoffRequired===true&&!(w as net.Workspace&{tracking?:{missions:{id:string;confirmedHandoffs:number;totalHandoffs:number}[]}}).tracking?.missions.some(t=>t.id===m.id&&t.totalHandoffs>0&&t.confirmedHandoffs===t.totalHandoffs))}
                      onClick={() => void act('mission.pickup', { missionId: m.id })}
                    >{t("Confirm aggregate pickup after provider handoffs")+" "}</Button>
                  )}
                  {m.canIssueCode && (
                    <Button
                      size="lg"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Confirm that all collected units were physically received. For a partial receipt, use Delivery tracking.',
                          )
                        ) {
                          void act('delivery.issueCode', { missionId: m.id });
                        }
                      }}
                    >
                      <KeyRound size={17} aria-hidden="true" />{t("Issue full-receipt code")+" "}</Button>
                  )}
                </div>

                {isRider && m.status==='offered' && m.incidentStatus!=='open' && (
                  <div className="mm-item-divider">
                    <Form busy={busy} button={t("Decline offer")} variant="secondary" submit={f=>window.confirm('Confirm you did not physically receive any goods. The coordinator can reassign this offer; stock and pledges stay attached.')?act('mission.decline',{missionId:m.id,reason:str(f,'reason'),confirmedNoPhysicalHandoff:true}):Promise.resolve(false)}>
                      <Field label={t("Reason")}><Select name="reason" options={opts(['unavailable','schedule-conflict','other'])}/></Field>
                    </Form>
                  </div>
                )}
                {w.member.role==='admin' && ['offered','accepted','awaiting-reassignment'].includes(m.status) && m.incidentStatus!=='open' && eligible.filter(r=>r.id!==m.riderId).length>0 && (
                  <div className="mm-item-divider">
                    <Form busy={busy} button={t("Reassign rider")} variant="secondary" submit={f=>window.confirm('Confirm no goods physically changed custody. The same mission, stock and sponsor pledges remain; prior rider access ends.')?act('mission.reassign',{missionId:m.id,riderId:str(f,'riderId'),reason:str(f,'reason'),confirmedNoPhysicalHandoff:true}):Promise.resolve(false)}>
                      <Field label={t("Available rider")}><Select name="riderId" options={eligible.filter(r=>r.id!==m.riderId).map(r=>({id:r.id,label:r.name}))}/></Field>
                      <Field label={t("Reassignment reason")}><Select name="reason" options={opts(['rider-declined','rider-unavailable','schedule-conflict','other'])}/></Field>
                    </Form>
                  </div>
                )}
                {w.member.role === 'admin' && ['offered', 'accepted','awaiting-reassignment'].includes(m.status) && m.incidentStatus !== 'open' && (
                  <div className="mm-item-divider">
                    <Form
                      busy={busy}
                      variant="secondary"
                      button={t("Reschedule pickup")}
                      submit={(f) =>
                        window.confirm('Confirm no goods physically changed custody. Normal pickup is blocked before the selected time.')?act('mission.reschedule', {
                          missionId: m.id,
                          pickupAt: new Date(str(f, 'pickupAt')).toISOString(), confirmedNoPhysicalHandoff:true,
                        }):Promise.resolve(false)
                      }
                    >
                      <Field label={t("New pickup time")}>
                        <Input name="pickupAt" type="datetime-local" required />
                      </Field>
                    </Form>
                  </div>
                )}

                {isRider && m.status === 'picked-up' && m.incidentStatus!=='open' && (
                  <div className="mm-item-divider">
                    <Form
                      busy={busy}
                      full
                      button={t("Verify receipt code")}
                      submit={(f) => act('delivery.verify', { missionId: m.id, code: str(f, 'code') })}
                    >
                      <p className="mm-field-hint" style={{ margin: 0 }}>
                        {m.receiptPending
                          ? t("Recipient has issued a receipt code.")
                          : t("Ask the recipient to generate a 6-digit receipt code after handoff.")}
                      </p>
                      <Field label={t("Six-digit recipient code")}>
                        <Input
                          name="code"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          inputMode="numeric"
                          placeholder="000000"
                          required
                          className="mono"
                          style={{ fontSize: '1.2rem', letterSpacing: '0.18em', minHeight: 50 }}
                        />
                      </Field>
                    </Form>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </Card>
    </div>
  );
}

/* Sponsorship */
export function SponsorshipPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  const openOptions = w.sponsorshipOptions.filter((m) => m.deliveryFeePkr > m.pledgedPkr);
  return (
    <div className="mm-split">
      <Card
        title={t("Open delivery quotes")}
        subtitle={t("Voluntary unpaid commitments only. No funds are collected or processed through MadadMesh.")}
      >
        {openOptions.length === 0 ? (
          <EmptyState>{t("No open delivery quotes requiring a pledge.")}</EmptyState>
        ) : (
          <div className="mm-stack">
            {openOptions.map((m) => (
              <article className="mm-item-panel" key={m.missionId}>
                <strong>
                  {m.quantity} {m.category} · {m.zone}
                </strong>
                <p className="mm-field-hint mono" style={{ margin: 0 }}>
                  {formatMoney(m.deliveryFeePkr)}{t("quote ·")+" "}{formatMoney(m.pledgedPkr)}{t("pledged")+" "}</p>
                <ProgressBar value={m.pledgedPkr} max={m.deliveryFeePkr} />
                <Form
                  busy={busy}
                  button={t("Record unpaid pledge")}
                  submit={(f) =>
                    act('sponsor.pledge', {
                      missionId: m.missionId,
                      amountPkr: num(f, 'amountPkr'),
                    })
                  }
                >
                  <Field label={t("Pledge amount (PKR)")}>
                    <Input
                      name="amountPkr"
                      type="number"
                      min={1}
                      max={m.deliveryFeePkr - m.pledgedPkr}
                      required
                    />
                  </Field>
                </Form>
              </article>
            ))}
          </div>
        )}
      </Card>

      <Card title={t("My pledge history")} subtitle={t("Unpaid commitments recorded in this workspace.")}>
        {w.pledges.length === 0 ? (
          <EmptyState>{t("No pledges recorded yet.")}</EmptyState>
        ) : (
          w.pledges.map((p) => (
            <article className="mm-record" key={p.id}>
              <div className="mm-record-main">
                <strong className="mono">{formatMoney(p.amountPkr)}</strong>
                <p className="mm-record-meta">{t("Commitment only · not a payment")}{p.disposition==="partial-receipt-review"?t(" · Partial receipt; coordinator review required"):""}</p>
              </div>
              <div className="mm-actions">
                <StatusBadge value={p.status} />
                {p.status === 'pledged' && (
                  <ConfirmDialog
                    size="sm"
                    label={t("Cancel pledge")}
                    body={t("Withdraw this commitment before delivery completes?")}
                    busy={busy}
                    onConfirm={() => void act('sponsor.cancelPledge', { pledgeId: p.id })}
                  />
                )}
              </div>
            </article>
          ))
        )}
      </Card>
    </div>
  );
}

/* Activity Ledger */
export function ActivityPanel({ w }: { w: net.Workspace }) {
  useLocale();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return w.events.filter(
      (e) =>
        !q ||
        e.action.toLowerCase().includes(q) ||
        e.actorRole.toLowerCase().includes(q) ||
        e.reference.toLowerCase().includes(q),
    );
  }, [w.events, query]);

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <Card title={t("Activity ledger")} subtitle={t("Immutable server-recorded workspace transaction history.")}>
      {w.events.length > 0 && (
        <SearchField
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(1);
          }}
          placeholder={t("Filter by action, role, or reference…")}
        />
      )}
      {filtered.length === 0 ? (
        <EmptyState icon={<Activity size={24} aria-hidden="true" />}>{t("No activity recorded yet.")}</EmptyState>
      ) : (
        <>
          {paged.map((e) => (
            <article className="mm-record" key={e.id}>
              <div className="mm-record-main">
                <strong>{formatTitle(e.action.replace('.', ' '))}</strong>
                <p className="mm-record-meta">
                  {formatTitle(e.actorRole)} · {formatDate(e.time)}
                </p>
              </div>
              <span className="mono mm-field-hint">{e.reference.slice(0, 8)}</span>
            </article>
          ))}
          <Pagination page={page} pageSize={pageSize} total={filtered.length} onPage={setPage} />
        </>
      )}
    </Card>
  );
}

/* Guest Contribution Intentions Inbox (Admin) */
export function DonationsInboxPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  return (
    <Card
      title={t("Guest contribution intentions")}
      subtitle={t("Recorded unpaid intentions—never money received. Optional contacts are cleared when closed and pruned after 30 days.")}
    >
      {!w.donationIntents?.length ? (
        <EmptyState>{t("No guest contribution intentions yet. Open public registration in Participants to receive them.")+" "}</EmptyState>
      ) : (
        <div className="mm-stack">
          {w.donationIntents.map((d) => (
            <article className="mm-item-panel" key={d.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div>
                  <strong className="mono" style={{ fontSize: '1.1rem' }}>
                    {formatMoney(d.amountPkr)}
                  </strong>
                  <p className="mm-record-meta">
                    {formatDate(d.createdAt)}{t("· Ref")+" "}{d.id.slice(0, 8)}
                  </p>
                </div>
                <StatusBadge value={d.status} />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {d.allocations.map((a) => (
                  <span key={a.category} className="mm-badge mm-badge--neutral">
                    {formatTitle(a.category)}: {formatMoney(a.amountPkr)}
                  </span>
                ))}
              </div>

              <p className="mm-field-hint" style={{ margin: 0 }}>
                {d.contact ? tm("Consented contact: {0}",[d.contact]) : t("Anonymous intention (no contact provided).")}
              </p>

              <div className="mm-actions">
                {d.status === 'intent-recorded' && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void act('donation.review', { id: d.id, status: 'acknowledged' })}
                  >{t("Acknowledge intention")+" "}</Button>
                )}
                {d.status !== 'closed' && (
                  <ConfirmDialog
                    size="sm"
                    label={t("Close intention")}
                    body={t("Close this intention and permanently clear any contact email? This never marks funds received.")}
                    busy={busy}
                    onConfirm={() => void act('donation.review', { id: d.id, status: 'closed' })}
                  />
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </Card>
  );
}

/* Application Decision Mail Outbox (Admin) */
export function ApprovalMailPanel({ w, act, busy }: { w: net.Workspace; act: Act; busy: boolean }) {
  useLocale();
  const notifications =
    (
      w as net.Workspace & {
        onboarding?: {
          notifications?: {
            id: string;
            role: string;
            decision: string;
            status: string;
            attempts: number;
            nextAttemptAt?: string;
          }[];
        };
      }
    ).onboarding?.notifications || [];

  return (
    <Card
      title={t("Application decision emails")}
      subtitle={t("Access decisions are saved independently of email. Provider acceptance is not proof of inbox delivery. An uncertain attempt may already have delivered.")}
    >
      {!notifications.length ? (
        <EmptyState>{t("No decision emails queued yet.")}</EmptyState>
      ) : (
        notifications.map((n) => (
          <article className="mm-record" key={n.id}>
            <div className="mm-record-main">
              <strong>
                {formatTitle(n.role)} · {formatTitle(n.decision)}
              </strong>
              <p className="mm-record-meta">
                {n.status === 'sent' ? t("Accepted by mail provider") : n.status === 'uncertain' ? t("Delivery outcome uncertain — check provider records") : n.status === 'deferred' ? t("Deferred due to notification backlog") : formatTitle(n.status)} · {n.attempts}{' '}{t("attempt(s)")+" "}</p>
            </div>
            <div className="mm-actions">
              <StatusBadge value={n.status} />
              {['pending', 'failed', 'deferred'].includes(n.status) && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || n.attempts >= 5 || !!n.nextAttemptAt && Date.parse(n.nextAttemptAt) > Date.now()}
                  onClick={() => void act('onboarding.notification.retry', { notificationId: n.id })}
                >{t("Retry notice")+" "}</Button>
              )}
              {n.status === 'uncertain' && n.attempts < 5 && (
                <ConfirmDialog
                  label={t("Review and retry")}
                  variant="secondary"
                  size="sm"
                  body={t("First check the transactional provider records. If delivery cannot be confirmed, retrying may send a duplicate email; the provider deduplication period is limited. Continue only if you accept this risk.")}
                  confirmLabel={t("Accept risk and retry")}
                  cancelLabel="Cancel"
                  busy={busy || !!n.nextAttemptAt && Date.parse(n.nextAttemptAt) > Date.now()}
                  onConfirm={() => void act('onboarding.notification.retry', { notificationId: n.id, confirmDuplicateRisk: true })}
                />
              )}
            </div>
          </article>
        ))
      )}
    </Card>
  );
}
