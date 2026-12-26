import {t,useLocale,tm} from "./i18n/index";
import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  Box,
  Clock3,
  MapPin,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { RadarZone, Workspace } from './api';
import { base } from './api';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  ProgressBar,
  StatTile,
  StatusBadge,
  formatDate,
  formatTitle,
} from './components/ui';

type Nav = 'requests' | 'allocations' | 'missions' | 'inventory';
type Props = {
  w: Workspace;
  busy: boolean;
  act: (action: string, payload: Record<string, unknown>) => Promise<boolean>;
  onNavigate: (view: Nav) => void;
};

const nextActionMap: Record<string, { label: string; nav: Nav }> = {
  'approve-request': { label: 'Review and approve request', nav: 'requests' },
  'match-supply': { label: 'Mobilize or match supply', nav: 'requests' },
  'reservation-overdue': { label: 'Process overdue provider reservations', nav: 'allocations' },
  'rider-overdue': { label: 'Process overdue rider offer', nav: 'missions' },
  'confirm-providers': { label: 'Follow up on reservations', nav: 'allocations' },
  'review-hub': { label: 'Resolve closed or unsafe handoff hub', nav: 'requests' },
  'recover-recipient-reference': { label: 'Arrange independent recipient reference recovery', nav: 'requests' },
  'resolve-unsafe-stock': { label: 'Resolve unsafe or blocked stock commitments', nav: 'allocations' },
  'reassign-rider': { label: 'Reassign declined rider offer', nav: 'missions' },
  'dispatch-rider': { label: 'Dispatch an available rider', nav: 'requests' },
  'rider-accept': { label: 'Follow up on rider acceptance', nav: 'missions' },
  'confirm-pickup': { label: 'Coordinate pickup', nav: 'missions' },
  'reconcile-incident': { label: 'Reconcile recorded delivery incident', nav: 'missions' },
  'verify-receipt': { label: 'Coordinate recipient verification', nav: 'missions' },
  review: { label: 'Review request', nav: 'requests' },
};

function RadarTable({ rows }: { rows: RadarZone[] }) {
  useLocale();
  return (
    <div className="mm-table-wrap">
      <table className="mm-table">
        <thead>
          <tr>
            <th>{t("Neighborhood")}</th>
            <th>{t("Essential item")}</th>
            <th className="mm-num">{t("Unallocated")}</th>
            <th className="mm-num">{t("Fresh free local")}</th>
            <th className="mm-num">{t("Unconfirmed free")}</th>
            <th className="mm-num">{t("Blocked free")}</th>
            <th className="mm-num">{t("Blocked commitments")}</th>
            <th className="mm-num">{t("Local gap")}</th>
            <th className="mm-num">{t("Overdue / due soon")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.zone}|${r.category}`}>
              <th scope="row">{r.zone}</th>
              <td>{formatTitle(r.category)}</td>
              <td className="mm-num mono">{r.unmatched}</td>
              <td className="mm-num mono">{r.freshAvailable}</td>
              <td className="mm-num mono">{r.unconfirmedAvailable}</td>
              <td className="mm-num mono">{r.blockedAvailable??0}</td>
              <td className="mm-num mono">{r.blockedCommitmentQty??0}</td>
              <td className="mm-num mono">
                <strong style={{ color: r.localGap > 0 ? 'var(--amber)' : 'var(--sage)' }}>
                  {r.localGap}
                </strong>
              </td>
              <td className="mm-num mono">
                {r.overdue} / {r.dueSoon}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function NeedRadarView({ w, busy, act, onNavigate }: Props) {
  useLocale();
  const radar = w.radar;
  const [zone, setZone] = useState('all');
  const [category, setCategory] = useState('all');
  const [onlyGap, setOnlyGap] = useState(false);

  const rows = useMemo(
    () =>
      radar?.zones.filter(
        (r) =>
          (zone === 'all' || zone === r.zone) &&
          (category === 'all' || category === r.category) &&
          (!onlyGap || r.localGap > 0) &&
          (r.activeRequests > 0 ||
            r.freshAvailable > 0 ||
            r.unconfirmedAvailable > 0 || (r.blockedAvailable??0)>0 || (r.blockedCommitmentQty??0)>0 ||
            r.unconfirmedListings > 0),
      ) || [],
    [radar, zone, category, onlyGap],
  );

  if (!radar) {
    return (
      <Card
        title={t("Need Radar unavailable")}
        subtitle={t("Your role is not authorized to view cross-network aggregate data.")}
      >
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-muted)' }}>{t("Choose an authorized workspace.")+" "}</p>
      </Card>
    );
  }

  const s = radar.summary;
  const admin = w.member.role === 'admin';
  const categoryRows = radar.categories.filter((r) => category === 'all' || r.category === category);

  return (
    <div className="mm-stack">
      <div className="mm-role-banner">
        <div>
          <div className="mm-role-banner-kicker">
            <Activity size={14} aria-hidden="true" />
            <span>{t("Resource Intelligence · Live Records")}</span>
          </div>
          <h2>{t("See the gap. Mobilize verified stock.")}</h2>
          <p>{t("Calculated at")+" "}{formatDate(radar.asOf)}{t(". Stock counts stay fresh for")+" "}{radar.freshnessHours}{t("hours; deadline warnings appear within")+" "}{radar.deadlineSoonHours}{t("hours. Human coordinators make every decision.")+" "}</p>
        </div>
        <a href={`${base}/${w.id}/report`} className="mm-btn mm-btn--light">
          <ArrowDownToLine size={16} aria-hidden="true" />{t("Export CSV")+" "}</a>
      </div>

      <div className="mm-stat-strip mm-stat-strip--5">
        <StatTile label={t("Open requests")} value={s.openRequests} note={t("Not delivered or cancelled")} />
        <StatTile
          label={t("Unmatched")}
          value={s.unmatchedRequests}
          note={t("Partially or fully unallocated")}
          alert={s.unmatchedRequests > 0}
        />
        <StatTile
          label={t("Overdue")}
          value={s.overdueRequests}
          note={t("Requested deadline passed")}
          alert={s.overdueRequests > 0}
        />
        <StatTile
          label={tm("Due within {0}h",[radar.deadlineSoonHours])}
          value={s.dueSoonRequests}
          note={t("Upcoming coordination deadline")}
          alert={s.dueSoonRequests > 0}
        />
        <StatTile
          label={t("Stock safety checks")}
          value={s.unconfirmedListings}
          note={t("Unsafe or unconfirmed listings")}
          alert={s.unconfirmedListings > 0}
        />
      </div>

      <Card
        kicker={t("Minimum gap analysis")}
        title={t("Network shortage by item")}
        subtitle={t("Lower-bound gap = unallocated demand minus fresh, unreserved stock across all zones. Declines and transport limits can widen real gaps.")}
      >
        <div className="mm-radar-grid">
          {categoryRows.map((c) => {
            const gap = c.networkGap;
            const cover = c.unmatched ? Math.min(100, Math.round((c.freshAvailable / c.unmatched) * 100)) : 0;
            return (
              <article className={`mm-radar-cat ${gap > 0 ? 'mm-radar-cat--gap' : ''}`} key={c.category}>
                <div className="mm-radar-cat-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Box size={16} color={gap > 0 ? 'var(--amber)' : 'var(--teal)'} aria-hidden="true" />
                    <strong>{formatTitle(c.category)}</strong>
                  </span>
                  <StatusBadge
                    value={gap > 0 ? 'open' : 'fresh'}
                    tone={gap > 0 ? 'warn' : 'good'}
                    label={gap > 0 ? t("Shortage gap") : t("No min gap")}
                  />
                </div>
                <div className="mm-radar-cat-num">
                  <strong>{gap.toLocaleString()}</strong>
                  <span>{t("minimum shortage units")}</span>
                </div>
                <ProgressBar
                  value={c.unmatched ? cover : 0}
                  max={100}
                  tone={gap > 0 ? 'amber' : 'sage'}
                  label={
                    c.unmatched
                      ? tm("{0}% of unallocated demand covered by fresh free stock",[cover])
                      : t("No unallocated demand")
                  }
                />
                <dl>
                  <div>
                    <dt>{t("Unallocated")}</dt>
                    <dd className="mono">{c.unmatched}</dd>
                  </div>
                  <div>
                    <dt>{t("Fresh free")}</dt>
                    <dd className="mono">{c.freshAvailable}</dd>
                  </div>
                  <div>
                    <dt>{t("Unconfirmed free")}</dt>
                    <dd className="mono">{c.unconfirmedAvailable}</dd>
                  </div>
                  <div>
                    <dt>{t("Awaiting delivery")}</dt>
                    <dd className="mono">{c.outstanding}</dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
        <p className="mm-field-hint">{t("A zero minimum gap does not guarantee fulfillment. Fresh free stock is not a reservation. Unlike item units are never added together.")+" "}</p>
      </Card>

      <Card
        title={t("Neighborhood coverage")}
        subtitle={t("Local gap compares unmet allocation with fresh free stock within that single neighborhood. Do not sum local gaps as a citywide shortage.")}
      >
        <div className="mm-filter-bar">
          <Field label={t("Neighborhood")}>
            <select className="mm-select" value={zone} onChange={(e) => setZone(e.target.value)}>
              <option value="all">{t("All neighborhoods")}</option>
              {w.zones.map((z) => (
                <option value={z} key={z}>
                  {z}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("Essential item")}>
            <select className="mm-select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">{t("All categories")}</option>
              {w.categories.map((c) => (
                <option value={c} key={c}>
                  {formatTitle(c)}
                </option>
              ))}
            </select>
          </Field>
          <label className="mm-check-row" style={{ flex: '0 0 auto' }}>
            <input type="checkbox" checked={onlyGap} onChange={(e) => setOnlyGap(e.target.checked)} />
            <span>{t("Local gaps only")}</span>
          </label>
        </div>

        {rows.length ? (
          <RadarTable rows={rows} />
        ) : (
          <EmptyState icon={<MapPin size={26} aria-hidden="true" />}>{t("No recorded demand or reported stock matches these filters.")+" "}</EmptyState>
        )}
      </Card>

      {admin && (
        <>
          <Card
            title={t("Priority action queue")}
            subtitle={t("Deterministic rules-based ordering: overdue first, then due soon, then scheduled. No automated eligibility or medical triage.")}
          >
            {radar.actions.length === 0 ? (
              <EmptyState icon={<PackageCheck size={26} aria-hidden="true" />}>{t("No open coordination tasks.")+" "}</EmptyState>
            ) : (
              <div>
                {radar.actions.map((a) => {
                  const next = nextActionMap[a.nextAction] || nextActionMap.review;
                  return (
                    <article className="mm-record" key={a.requestId}>
                      <div className="mm-record-main">
                        <div className="mm-actions" style={{ gap: '0.5rem' }}>
                          <strong>
                            {a.quantity} {a.category} · {a.zone}
                          </strong>
                          <StatusBadge value={a.deadlineStatus} />
                        </div>
                        <p className="mm-record-meta">
                          {a.unmatched}{t("unallocated ·")+" "}{a.outstanding}{t("awaiting delivery ·")+" "}{a.blockedCommitmentQty??0}{t("blocked commitments · Deadline:")}{' '}
                          {a.neededBy ? formatDate(a.neededBy) : t("Not set")}
                        </p>
                        <span className="mm-field-hint" style={{ color: 'var(--teal)' }}>{t("Next:")+" "}{t(next.label)}
                        </span>
                      </div>
                      <div className="mm-actions">
                        {a.nextAction === 'match-supply' && (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => void act('request.match', { requestId: a.requestId })}
                          >{t("Match fresh stock")+" "}</Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => onNavigate(next.nav)}>{t("Open panel")+" "}<ArrowRight size={14} aria-hidden="true" />
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </Card>

          <Card
            title={t("Stock safety and reconfirmation queue")}
            subtitle={t("Stock older than 24 hours or without a timestamp is excluded from new matching. Providers must physically recount and resubmit.")}
          >
            {radar.stockAlerts.length === 0 ? (
              <EmptyState icon={<ShieldCheck size={26} aria-hidden="true" />}>{t("No stock safety or freshness alerts.")+" "}</EmptyState>
            ) : (
              <div>
                {radar.stockAlerts.map((a) => (
                  <article className="mm-record" key={`${a.providerId}|${a.category}`}>
                    <div className="mm-record-main">
                      <strong>
                        {a.providerName} · {formatTitle(a.category)}
                      </strong>
                      <p className="mm-record-meta">
                        {a.zone} · {a.reportedOnHand}{t("on hand ·")+" "}{a.reportedAvailable}{t("reported free ·")+" "}{a.freshUsable??0}{t("safe allocatable ·")+" "}{a.blockedAvailable??0}{t("blocked free ·")+" "}{a.blockedCommitmentQty??0}{t("blocked commitments · Last confirmed:")+" "}{formatDate(a.lastConfirmedAt)}{a.reason? " · "+formatTitle(a.reason):""}
                      </p>
                    </div>
                    <div className="mm-actions">
                      <StatusBadge value={a.status} />
                      <Button size="sm" variant="secondary" onClick={() => onNavigate('inventory')}>
                        <RefreshCw size={14} aria-hidden="true" />{t("Review stock")+" "}</Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Card>
        </>
      )}

      {!admin && (
        <Banner tone="info" title={t("Aggregate-only privacy boundary")}>{t("This reporting role shows neighborhood and category totals only—never individual requests, contact details, or rider locations.")+" "}</Banner>
      )}

      <Banner tone="warn" title={t("Operational disclaimer")}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <Clock3 size={14} aria-hidden="true" />{t("Deadline warnings are coordination cues, not evidence of medical vulnerability.")+" "}{s.withoutDeadline}{' '}{t("open request(s) have no deadline. Counts are participant-reported and not independently audited.")+" "}</span>
      </Banner>
    </div>
  );
}
