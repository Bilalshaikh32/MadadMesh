import {t,useLocale,tm} from "./i18n/index";
import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Truck,
  Warehouse,
} from 'lucide-react';
import type { Workspace } from './api';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  SearchField,
  StatusBadge,
  formatDate,
  formatTitle,
} from './components/ui';

type Destination = 'requests' | 'allocations' | 'missions' | 'tracking' | 'radar' | 'inventory';

export default function CoordinationCenter({
  w,
  onNavigate,
}: {
  w: Workspace;
  onNavigate: (view: Destination) => void;
}) {
  useLocale();
  const [filter, setFilter] = useState('active');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return w.requests.filter((r) => {
      const matchCat = category === 'all' || r.category === category;
      const matchStatus =
        filter === 'all' ||
        (filter === 'active'
          ? !['delivered', 'cancelled'].includes(r.status)
          : r.status === filter);
      const matchQuery =
        !q ||
        r.category.toLowerCase().includes(q) ||
        r.zone.toLowerCase().includes(q) ||
        r.publicHub.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q);
      return matchCat && matchStatus && matchQuery;
    });
  }, [w.requests, filter, category, query]);

  const request = rows.find((r) => r.id === selected) || rows[0];
  const alloc = request ? w.allocations.filter((a) => a.requestId === request.id) : [];
  const missions = request ? w.missions.filter((m) => m.requestId === request.id) : [];
  const mission =
    missions.find((m) => !['cancelled', 'delivered', 'partially-delivered'].includes(m.status)) ||
    missions.at(-1);
  const tracking = (
    w as Workspace & {
      tracking?: {
        missions?: {
          id: string;
          confirmedHandoffs: number;
          totalHandoffs: number;
          incident?: { status: string } | null;
          pickedUpAt?: string | null;
          deliveredAt?: string | null;
        }[];
      };
    }
  ).tracking?.missions?.find((m) => m.id === mission?.id);
  const shortage = request ? w.radar?.actions?.find((x) => x.requestId === request.id) : undefined;
  const accepted = alloc
    .filter((a) => ['accepted', 'picked-up', 'delivered'].includes(a.status))
    .reduce((n, a) => n + a.qty, 0);
  const rejected = alloc.filter((a) => a.status === 'declined');
  const history = request
    ? w.events
        .filter(
          (e) =>
            e.reference === request.id ||
            alloc.some((a) => a.id === e.reference) ||
            missions.some((m) => m.id === e.reference),
        )
        .slice(0, 8)
    : [];

  return (
    <Card
      kicker={t("Coordination center")}
      title={t("Live request lifecycle")}
      icon={<Activity size={19} aria-hidden="true" />}
      subtitle={t("Inspect any workspace request end-to-end across demand, provider reservations, rider handoff, and verified receipt.")}
      action={
        <Button size="sm" variant="secondary" onClick={() => onNavigate('radar')}>{t("Open Need Radar")+" "}</Button>
      }
    >
      <div className="mm-filter-bar">
        <Field label={t("Search requests")}>
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t("Item, zone, hub, or ID…")}
            label={t("Search requests in coordination center")}
          />
        </Field>
        <Field label={t("Status")}>
          <select className="mm-select" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="active">{t("Active requests")}</option>
            <option value="all">{t("All records")}</option>
            <option value="delivered">{t("Delivered")}</option>
            <option value="cancelled">{t("Cancelled")}</option>
          </select>
        </Field>
        <Field label={t("Essential item")}>
          <select className="mm-select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">{t("All categories")}</option>
            {w.categories.map((c) => (
              <option key={c} value={c}>
                {formatTitle(c)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {!request ? (
        <EmptyState
          icon={<ClipboardList size={28} aria-hidden="true" />}
          title={t("No requests in this view")}
          action={
            <Button size="sm" variant="secondary" onClick={() => onNavigate('requests')}>{t("Open aid requests")+" "}</Button>
          }
        >{t("When a real aid request matches these filters, its full coordination stages appear here.")+" "}</EmptyState>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(220px, 265px) minmax(0, 1fr)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius-sm)',
            overflow: 'hidden',
          }}
          className="cc-responsive-grid"
        >
          <nav
            aria-label={t("Workspace aid requests")}
            style={{
              background: 'var(--bg-subtle)',
              borderInlineEnd: '1px solid var(--line)',
              padding: '0.65rem',
              display: 'grid',
              gap: '0.4rem',
              alignContent: 'start',
              maxHeight: 520,
              overflowY: 'auto',
            }}
          >
            {rows.map((r) => {
              const active = r.id === request.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelected(r.id)}
                  style={{
                    display: 'grid',
                    gap: '0.2rem',
                    textAlign: 'start',
                    padding: '0.7rem 0.75rem',
                    borderRadius: 'var(--radius-xs)',
                    border: `1px solid ${active ? 'var(--teal)' : 'var(--line)'}`,
                    background: active ? 'var(--teal-soft)' : 'var(--bg-surface)',
                    boxShadow: active ? 'inset 3px 0 0 var(--teal)' : 'none',
                  }}
                >
                  <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--ink)' }}>
                    {r.quantity} {r.category}
                  </strong>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)' }}>
                    {r.zone} · {formatTitle(r.status)}
                  </span>
                  <small className="mono" style={{ fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                    {r.allocated}{t("alloc /")+" "}{r.delivered}{t("deliv")+" "}</small>
                </button>
              );
            })}
          </nav>

          <div style={{ padding: '1.25rem', display: 'grid', gap: '1.15rem', background: 'var(--bg-surface)', minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
              <div>
                <p className="mm-card-kicker mono" style={{ marginBottom: '0.25rem' }}>{t("REQUEST ·")+" "}{request.id.slice(0, 8)}
                </p>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.5rem', fontWeight: 500 }}>
                  {request.quantity} {request.category} · {request.zone}
                </h3>
                <p className="mm-field-hint" style={{ marginTop: '0.2rem' }}>
                  {request.publicHub}{t("· Needed by")+" "}{formatDate(request.neededBy)}
                </p>
              </div>
              <StatusBadge value={request.status} />
            </div>

            {shortage?.hubBlocked&&<Banner tone="warn">{t("Handoff hub is closed or unsafe. Resolve before further physical transfers.")}</Banner>}
            {shortage?.guestReferenceBlocked&&<Banner tone="warn">{t("Recipient reference needs independent recovery before a new handoff.")}</Banner>}
            {!!shortage?.blockedCommitmentQty&&<Banner tone="warn">{shortage.blockedCommitmentQty}{t("reserved unit(s) blocked. Review stock and custody before releasing them.")}</Banner>}
            {shortage?.unmatched ? (
              <Banner tone="warn">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <AlertTriangle size={15} aria-hidden="true" />
                  {shortage.unmatched}{t("unit(s) still unallocated. No fulfillment is assumed.")+" "}</span>
              </Banner>
            ) : null}

            <div className="mm-timeline">
              <div className="mm-timeline-step mm-timeline-step--done">
                <ClipboardList size={17} className="mm-timeline-step-icon" aria-hidden="true" />
                <div>
                  <strong>{t("1. Community need")}</strong>
                  <small>{request.quantity}{t("units ·")+" "}{request.allocated}{t("allocated")}</small>
                  <div style={{ marginTop: '0.45rem' }}>
                    <Button size="sm" variant="secondary" onClick={() => onNavigate('requests')}>{t("Open request")+" "}</Button>
                  </div>
                </div>
              </div>

              <div className={`mm-timeline-step ${accepted >= request.quantity ? 'mm-timeline-step--done' : ''}`}>
                <Warehouse size={17} className="mm-timeline-step-icon" aria-hidden="true" />
                <div style={{ minWidth: 0 }}>
                  <strong>{t("2. Reservations")}</strong>
                  <small>
                    {accepted}{t("of")+" "}{request.quantity}{t("accepted (")}{rejected.length}{t("declined)")+" "}</small>
                  <div style={{ marginTop: '0.45rem', display: 'grid', gap: '0.25rem' }}>
                    {alloc.map((a) => (
                      <span key={a.id} className="mm-field-hint" style={{ fontSize: '0.7rem' }}>
                        {w.providers.find((p) => p.id === a.providerId)?.name || t("Provider")}: {a.qty} ({formatTitle(a.status)})
                      </span>
                    ))}
                    <Button size="sm" variant="secondary" onClick={() => onNavigate('allocations')}>{t("View reservations")+" "}</Button>
                  </div>
                </div>
              </div>

              <div className={`mm-timeline-step ${mission?.status === 'picked-up' || mission?.status === 'delivered' ? 'mm-timeline-step--done' : ''}`}>
                <Truck size={17} className="mm-timeline-step-icon" aria-hidden="true" />
                <div>
                  <strong>{t("3. Rider handoff")}</strong>
                  <small>
                    {mission ? formatTitle(mission.status) : t("Awaiting dispatch")}{mission?.quantity!=null? tm(" · {0} actual mission units",[mission.quantity]):''}
                    {tracking ? tm(" · {0}/{1} attested",[tracking.confirmedHandoffs,tracking.totalHandoffs]) : ''}
                  </small>
                  <div style={{ marginTop: '0.45rem' }}>
                    <Button size="sm" variant="secondary" onClick={() => onNavigate('tracking')}>{t("Open tracking")+" "}</Button>
                  </div>
                </div>
              </div>

              <div className={`mm-timeline-step ${request.delivered >= request.quantity ? 'mm-timeline-step--done' : ''}`}>
                <CheckCircle2 size={17} className="mm-timeline-step-icon" aria-hidden="true" />
                <div>
                  <strong>{t("4. Verification")}</strong>
                  <small>
                    {request.delivered}{t("delivered ·")}{' '}
                    {mission?.status === 'delivered'
                      ? t("Receipt verified")
                      : request.delivered > 0
                        ? t("Partial receipt")
                        : t("Pending code")}
                  </small>
                  {tracking?.deliveredAt && <small>{formatDate(tracking.deliveredAt)}</small>}
                </div>
              </div>
            </div>

            <div className="mm-item-divider">
              <p className="mm-card-kicker" style={{ marginBottom: '0.5rem' }}>{t("Scoped activity trail")+" "}</p>
              {history.length ? (
                <div>
                  {history.map((e) => (
                    <div className="mm-record" key={e.id} style={{ paddingBlock: '0.5rem' }}>
                      <strong style={{ fontSize: 'var(--text-sm)' }}>{formatTitle(e.action)}</strong>
                      <span className="mm-field-hint">
                        {formatTitle(e.actorRole)} · {formatDate(e.time)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mm-field-hint">{t("No recorded events for this request yet.")}</p>
              )}
            </div>
          </div>
        </div>
      )}
      <style>{`@media (max-width: 820px) { .cc-responsive-grid { grid-template-columns: 1fr !important; } }`}</style>
    </Card>
  );
}
