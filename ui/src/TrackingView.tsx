import { trackingCommand } from './api';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  StopCircle,
  Truck,
} from 'lucide-react';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  StatTile,
  StatusBadge,
  formatTitle,
} from './components/ui';

type Fix = {
  lat: number;
  lon: number;
  accuracyM: number;
  capturedAt: string;
  receivedAt: string;
  expiresAt: string;
};
type Handoff = {
  allocationId: string;
  quantity: number;
  category: string;
  providerName: string;
  confirmedAt: string | null;
  canConfirm: boolean;
  canConfirmUnsafe?: boolean;
  custodyRecorded?: boolean;
};
type IncidentAllocation = {
  allocationId: string;
  quantity: number;
  category: string;
  providerName: string;
  collected: boolean;
  returnConfirmed: number;
  canConfirmReturn: boolean;
  outcome: { allocationId: string; returned: number; lost: number; collected: number } | null;
};
type Incident = {
  status: 'open' | 'resolved';
  reportedAt: string;
  resolvedAt: string | null;
  reason?: string;
  canReconcile: boolean;
  allocations: IncidentAllocation[];
};
type RiderChoice = { id: string; name: string; current: boolean };
type MissionTrack = {
  assignedRider?: { id: string; name: string };
  riderChoices?: RiderChoice[];
  assignmentChanged?: boolean;
  scheduledPickupAt?: string | null;
  pickupScheduleEnforced?: boolean;
  canIssueReceipt?: boolean;
  receiptVerifiedQty?: number;
  receiptVerifiedAt?: string | null;
  partialResolvedAt?: string | null;
  incident?: Incident | null;
  canReportIncident?: boolean;
  handoffRequired?: boolean;
  locationAuthorized?: boolean;
  id: string;
  status: string;
  zone: string | null;
  category: string | null;
  quantity: number | null;
  publicHub?: string;
  createdAt?: string;
  acceptedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  location: Fix | null;
  sharing?: boolean;
  canShare: boolean;
  handoffs: Handoff[];
  confirmedHandoffs: number;
  totalHandoffs: number;
};
type Tracking = {
  missions: MissionTrack[];
  access: 'aggregate' | 'progress' | 'mission';
  aggregate: {
    activeMissions: number;
    currentlySharing: number;
    pickedUp: number;
    verifiedDelivered: number;
  } | null;
};
type Act = (action: string, payload: Record<string, unknown>) => Promise<boolean>;
type Props = {
  w: { id: string; apiVersion?: number; member: { role: string }; tracking?: Tracking };
  act: Act;
  busy: boolean;
  refresh?: () => Promise<unknown>;
};

const fmt = (v?: string | null) => (v ? new Date(v).toLocaleString() : 'Awaiting event');
const pointURL = (fix: Fix) =>
  `https://www.openstreetmap.org/?mlat=${encodeURIComponent(fix.lat)}&mlon=${encodeURIComponent(fix.lon)}#map=16/${fix.lat}/${fix.lon}`;
const embedURL = (fix: Fix) => {
  const d = 0.018;
  const bbox = [
    Math.max(-180, fix.lon - d),
    Math.max(-85, fix.lat - d),
    Math.min(180, fix.lon + d),
    Math.min(85, fix.lat + d),
  ].join(',');
  return (
    'https://www.openstreetmap.org/export/embed.html?' +
    new URLSearchParams({ bbox, layer: 'mapnik', marker: `${fix.lat},${fix.lon}` })
  );
};

function LocationCard({ fix, now }: { fix: Fix | null; now: number }) {
  const [mapSnapshot, setMapSnapshot] = useState<Fix | null>(null);
  const fresh = fix && Date.parse(fix.expiresAt) > now;
  const current = fresh ? fix : null;
  const recentMap = mapSnapshot && Date.parse(mapSnapshot.expiresAt) > now ? mapSnapshot : null;

  useEffect(() => {
    if (!current || (mapSnapshot && Date.parse(mapSnapshot.expiresAt) <= now)) {
      setMapSnapshot(null);
    }
  }, [current, mapSnapshot, now]);

  if (!current) {
    return (
      <EmptyState icon={<LocateFixed size={22} aria-hidden="true" />} title="No active rider GPS fix">
        Waiting for the assigned rider to explicitly share a recent device location. Expired points are hidden.
      </EmptyState>
    );
  }

  return (
    <div className="mm-item-panel" style={{ background: 'var(--teal-soft)', borderColor: 'var(--teal-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <StatusBadge value="fresh" label="Rider GPS available" />
        <span className="mono" style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)' }}>
          ±{Math.ceil(current.accuracyM)} m accuracy
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
        <MapPin size={22} color="var(--teal)" aria-hidden="true" />
        <div>
          <strong className="mono" style={{ fontSize: '1.05rem', color: 'var(--ink)' }}>
            {current.lat.toFixed(5)}°, {current.lon.toFixed(5)}°
          </strong>
          <p className="mm-field-hint" style={{ margin: 0 }}>
            Captured {fmt(current.capturedAt)} · Received {fmt(current.receivedAt)}
          </p>
        </div>
      </div>
      <p className="mm-field-hint" style={{ margin: 0 }}>
        Device-reported point only, not independently verified presence. Visible exclusively to authorized
        mission participants.
      </p>
      <div className="mm-actions">
        <Button size="sm" variant="secondary" onClick={() => setMapSnapshot(current)}>
          <MapPin size={14} /> {recentMap ? 'Refresh map snapshot' : 'Show street map'}
        </Button>
        <a className="mm-btn mm-btn--secondary mm-btn--sm" target="_blank" rel="noreferrer noopener" href={pointURL(current)}>
          <ExternalLink size={14} /> OpenStreetMap
        </a>
        {recentMap && (
          <Button size="sm" variant="secondary" onClick={() => setMapSnapshot(null)}>
            Close map
          </Button>
        )}
      </div>
      <p className="mm-field-hint" style={{ margin: 0 }}>
        Opening the map sends this coordinate to OpenStreetMap only when you choose.
      </p>
      {recentMap && (
        <>
          <iframe
            style={{ width: '100%', height: 290, border: '1px solid var(--teal-border)', borderRadius: 'var(--radius-sm)' }}
            title="Rider GPS point on OpenStreetMap"
            src={embedURL(recentMap)}
            referrerPolicy="no-referrer"
            loading="lazy"
          />
          <p className="mm-field-hint" style={{ margin: 0 }}>
            Map snapshot from {fmt(recentMap.capturedAt)}. © OpenStreetMap contributors.
          </p>
        </>
      )}
    </div>
  );
}

function RiderControls({
  mission,
  act,
  busy,
  workspaceId,
  refresh,
  normalized=false,
}: {
  mission: MissionTrack;
  act: Act;
  busy: boolean;
  workspaceId: string;
  normalized?: boolean;
  refresh?: () => Promise<unknown>;
}) {
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState('');
  const [inFlight, setInFlight] = useState(false);
  const [consent, setConsent] = useState(false);
  const current = useRef({ mission, act, busy, refresh, workspaceId });
  current.current = { mission, act, busy, refresh, workspaceId };
  const active = useRef(false);
  const generation = useRef(0);
  const timer = useRef<number | null>(null);
  const sending = useRef(false);
  const shareId = useRef<string|null>(null);

  const clear = () => {
    active.current = false;
    generation.current++;
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => {const id=shareId.current;clear();shareId.current=null;if(normalized&&id)void trackingCommand(workspaceId,'tracking.stop',{missionId:mission.id,shareId:id}).catch(()=>{});}, [workspaceId, mission.id,normalized]);
  useEffect(() => {
    if (!mission.canShare && active.current) {
      clear();
      setSharing(false);
      setConsent(false);
    }
  }, [mission.canShare]);

  async function sample() {
    if (!active.current || sending.current || (!normalized&&current.current.busy) || document.hidden || !current.current.mission.canShare) {
      return;
    }
    const token = generation.current;
    sending.current = true;
    setInFlight(true);
    try {
      if (!navigator.geolocation) throw new Error('Geolocation is not available in this browser.');
      const position = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 15000,
        }),
      );
      if (!active.current || token !== generation.current || !current.current.mission.canShare || document.hidden) {
        return;
      }
      const { latitude, longitude, accuracy } = position.coords;
      if (!Number.isFinite(accuracy) || accuracy > 2000) {
        setMessage('GPS accuracy is too low. Move to an open area and try again.');
        return;
      }
      const locationPayload = {
        missionId: current.current.mission.id,
        consent: true,
        lat: latitude,
        lon: longitude,
        accuracyM: accuracy,
        capturedAt: new Date(position.timestamp).toISOString(),
      };
      let ok=false;
      if(normalized&&shareId.current){
        try{await trackingCommand(workspaceId,'tracking.location',{...locationPayload,shareId:shareId.current});ok=true;void refresh?.();}catch{ok=false;}
      }else if(!normalized)ok=await current.current.act('tracking.location',locationPayload);
      if (active.current && token === generation.current) {
        setMessage(
          ok
            ? 'Location saved. Next update will be attempted in 30 seconds while this panel stays open.'
            : 'Location was not saved. Next cycle will retry.',
        );
      }
    } catch (e) {
      if (active.current && token === generation.current) {
        const code = typeof e === 'object' && e !== null && 'code' in e ? Number((e as { code: unknown }).code) : 0;
        setMessage(
          code === 1
            ? 'Browser permission denied. Enable location access and start again.'
            : code === 2
              ? 'GPS signal unavailable. Try again in an open area.'
              : code === 3
                ? 'GPS fix timed out; next cycle will retry.'
                : e instanceof Error
                  ? e.message
                  : 'GPS unavailable.',
        );
        if (code === 1) {
          clear();
          setSharing(false);
          setConsent(false);
        }
      }
    } finally {
      sending.current = false;
      if (token === generation.current) setInFlight(false);
    }
  }

  async function start() {
    if (!consent || !mission.canShare || active.current) return;
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage('Open MadadMesh in a secure HTTPS browser tab with location support.');
      return;
    }
    active.current = true;
    generation.current++;
    setSharing(true);
    setMessage('Requesting your current location…');
    if(normalized){
      const id=crypto.randomUUID();shareId.current=id;
      try{await trackingCommand(workspaceId,'tracking.start',{missionId:mission.id,shareId:id,consent:true});if(!active.current||shareId.current!==id){void trackingCommand(workspaceId,'tracking.stop',{missionId:mission.id,shareId:id}).catch(()=>{});return;}}catch{clear();setSharing(false);shareId.current=null;setMessage('Unable to start consent session. Try again.');return;}
    }
    void sample();
    timer.current = window.setInterval(() => void sample(), 30000);
  }

  async function stop() {
    clear();
    setSharing(false);
    setConsent(false);
    setInFlight(false);
    setMessage('GPS sampling stopped.');
    if(normalized){
      const id=shareId.current;shareId.current=null;
      try{await trackingCommand(workspaceId,'tracking.stop',{missionId:mission.id,...(id?{shareId:id}:{clearSaved:true})});setMessage('Location sharing stopped and the saved point cleared.');void refresh?.();}catch{setMessage('GPS sampling stopped; the last point expires within 90 seconds.');}
    }else if (!current.current.busy) {
      const ok = await current.current.act('tracking.stop', { missionId: current.current.mission.id });
      setMessage(
        ok
          ? 'Location sharing stopped and the saved point cleared.'
          : 'GPS sampling stopped; any last saved point expires within 90 seconds of capture.',
      );
    } else {
      setMessage('GPS sampling stopped; any last saved point is hidden within 90 seconds of capture.');
    }
  }

  return (
    <div className="mm-item-panel">
      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: 'var(--text-sm)' }}>
        <Navigation size={16} color="var(--teal)" aria-hidden="true" />
        Optional rider location sharing
      </strong>
      <p className="mm-field-hint" style={{ margin: 0 }}>
        Shares current device GPS only while carrying out this mission—never route history or background
        tracking. Updates pause when the tab is hidden, stop on panel exit, and expire from views 90 seconds after capture. Expired points are pruned by saved actions and authorized maintenance.
      </p>

      {!sharing && (
        <label className="mm-check-row">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            I consent to sharing my current device GPS with this mission’s coordinator, recipient, and allocated
            provider(s) until their handoff is confirmed.
          </span>
        </label>
      )}

      <div className="mm-actions">
        {sharing ? (
          <Button variant="danger" size="lg" onClick={() => void stop()}>
            <StopCircle size={17} /> Stop & clear GPS
          </Button>
        ) : (
          <Button variant="primary" size="lg" onClick={start} disabled={busy || !consent}>
            <LocateFixed size={17} /> Start GPS sharing
          </Button>
        )}
        {!sharing && mission.sharing && (
          <Button variant="secondary" disabled={busy} onClick={() => void stop()}>
            Clear saved location
          </Button>
        )}
        {sharing && (
          <Button variant="secondary" disabled={busy || inFlight} onClick={() => void sample()}>
            <RefreshCw size={15} /> Update point
          </Button>
        )}
      </div>

      {(message || inFlight) && (
        <p role="status" className="mm-field-hint" style={{ margin: 0, color: 'var(--teal)' }}>
          {inFlight ? 'Requesting a fresh GPS fix…' : message}
        </p>
      )}
    </div>
  );
}

function MissionTimeline({ m }: { m: MissionTrack }) {
  const steps = [
    { label: 'Dispatched', time: m.createdAt },
    { label: 'Rider accepted', time: m.acceptedAt },
    { label: 'Pickup recorded', time: m.pickedUpAt },
    {
      label:
        m.status === 'cancelled'
          ? 'Cancelled'
          : m.receiptVerifiedQty && m.receiptVerifiedQty > 0 && m.status !== 'delivered'
            ? 'Partial receipt'
            : 'Receipt verified',
      time: m.cancelledAt || m.deliveredAt || m.receiptVerifiedAt,
    },
  ];
  return (
    <div className="mm-timeline">
      {steps.map((x) => (
        <div key={x.label} className={`mm-timeline-step ${x.time ? 'mm-timeline-step--done' : ''}`}>
          <span className="mm-timeline-step-icon">
            {x.time ? <CheckCircle2 size={16} aria-hidden="true" /> : <Clock size={16} aria-hidden="true" />}
          </span>
          <div>
            <strong>{x.label}</strong>
            <small>{fmt(x.time)}</small>
          </div>
        </div>
      ))}
    </div>
  );
}

const incidentReasons = [
  ['partial-receipt', 'Partial receipt; residual goods unresolved'],
  ['recipient-unavailable', 'Recipient unavailable'],
  ['rider-unavailable', 'Rider unavailable'],
  ['unsafe-handoff', 'Unsafe handoff'],
  ['goods-damaged-or-lost', 'Goods damaged or lost'],
  ['handoff-dispute', 'Handoff dispute'],
  ['other', 'Other operational issue'],
];

function IncidentPanel({ m, act, busy }: { m: MissionTrack; act: Act; busy: boolean }) {
  const [reason, setReason] = useState('recipient-unavailable');
  const [returnQty, setReturnQty] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const incident = m.incident;

  if (!incident && !m.canReportIncident) return null;

  if (!incident) {
    return (
      <div className="mm-item-panel mm-item-panel--warn">
        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: 'var(--text-sm)', color: 'var(--amber)' }}>
          <AlertCircle size={16} aria-hidden="true" />
          Delivery exception
        </strong>
        <p className="mm-field-hint" style={{ margin: 0 }}>
          If delivery cannot safely proceed, report an incident. Normal pickup and receipt verification pause
          until reconciled.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 200px' }}>
            <Field label="Reason">
              <select className="mm-select" value={reason} onChange={(e) => setReason(e.target.value)}>
                {incidentReasons
                  .filter(([value]) => value !== 'partial-receipt')
                  .map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Report this incident and pause normal mission operations?')) {
                void act('mission.incident', { missionId: m.id, reason });
              }
            }}
          >
            Report incident
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mm-item-panel mm-item-panel--warn">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: 'var(--text-sm)', color: 'var(--amber)' }}>
          <AlertCircle size={16} aria-hidden="true" />
          {incident.status === 'open' ? 'Incident review open' : 'Incident reconciled'}
        </strong>
        <StatusBadge
          value={incident.status}
          label={fmt(incident.status === 'resolved' ? incident.resolvedAt : incident.reportedAt)}
        />
      </div>

      {incident.reason && (
        <p className="mm-field-hint" style={{ margin: 0 }}>
          Reason: {incidentReasons.find(([value]) => value === incident.reason)?.[1] || formatTitle(incident.reason)}
        </p>
      )}

      {incident.status === 'open' ? (
        <>
          <p className="mm-field-hint" style={{ margin: 0 }}>
            Pickup and receipt verification are paused. Physical returns require original-provider confirmation;
            stock is never automatically restored.
          </p>
          {incident.allocations.map((a) => (
            <div className="mm-record" key={a.allocationId}>
              <div className="mm-record-main">
                <strong>
                  {a.quantity} {a.category} · {a.providerName}
                </strong>
                <p className="mm-record-meta">
                  {a.collected ? 'Collection recorded' : 'Not collected'} · {a.returnConfirmed} returned / confirmed
                </p>
              </div>
              {a.canConfirmReturn && (
                <div className="mm-actions">
                  <Input
                    type="number"
                    min={1}
                    max={a.quantity}
                    style={{ width: 96 }}
                    aria-label={`Actually returned units for ${a.providerName}`}
                    placeholder="Qty"
                    value={returnQty[a.allocationId] ?? ''}
                    onChange={(e) => setReturnQty((v) => ({ ...v, [a.allocationId]: e.target.value }))}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={
                      busy ||
                      !Number.isInteger(Number(returnQty[a.allocationId])) ||
                      Number(returnQty[a.allocationId]) < 1 ||
                      Number(returnQty[a.allocationId]) > a.quantity
                    }
                    onClick={() => {
                      if (window.confirm('Confirm this quantity was physically returned to your care?')) {
                        void act('mission.confirmReturn', {
                          missionId: m.id,
                          allocationId: a.allocationId,
                          quantity: Number(returnQty[a.allocationId]),
                          confirmed: true,
                        });
                      }
                    }}
                  >
                    Confirm return
                  </Button>
                </div>
              )}
            </div>
          ))}

          {incident.canReconcile && (
            <div className="mm-item-divider mm-stack" style={{ gap: '0.6rem' }}>
              <strong style={{ fontSize: 'var(--text-sm)' }}>Coordinator reconciliation</strong>
              <p className="mm-field-hint" style={{ margin: 0 }}>
                Outstanding collected units are recorded as lost/unreturned—never as delivered. Previously verified receipts stay recorded; remaining demand reopens for fresh matching. Provider stock must be physically recounted.
              </p>
              {incident.allocations.map((a) => (
                <p key={a.allocationId} className="mm-field-hint" style={{ margin: 0 }}>
                  <strong>
                    {a.providerName} · {a.category}:
                  </strong>{' '}
                  {a.collected ? a.quantity : 0} collected, {a.returnConfirmed} returned,{' '}
                  {a.collected ? a.quantity - a.returnConfirmed : 0} lost/unreturned.
                </p>
              ))}
              <label className="mm-check-row">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                <span>
                  I reviewed actual returned and lost quantities and authorize incident resolution without
                  claiming delivery.
                </span>
              </label>
              <div>
                <Button
                  variant="danger"
                  disabled={busy || !confirmed}
                  onClick={() =>
                    void act('mission.reconcile', {
                      missionId: m.id,
                      confirmed: true,
                      outcomes: incident.allocations.map((a) => ({
                        allocationId: a.allocationId,
                        returned: a.returnConfirmed,
                        lost: a.collected ? a.quantity - a.returnConfirmed : 0,
                      })),
                    })
                  }
                >
                  Reconcile recorded outcomes
                </Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="mm-field-hint" style={{ margin: 0 }}>
            Incident resolved without claiming unverified goods delivered. Inventory requires a fresh physical
            recount before rematching.
          </p>
          {incident.allocations.map(
            (a) =>
              a.outcome && (
                <p key={a.allocationId} className="mm-field-hint" style={{ margin: 0 }}>
                  {a.providerName}: {a.outcome.returned} returned, {a.outcome.lost} lost/unreturned.
                </p>
              ),
          )}
        </>
      )}
    </div>
  );
}

function QuantityReceiptPanel({ m, act, busy }: { m: MissionTrack; act: Act; busy: boolean }) {
  const [received, setReceived] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);

  if (!m.canIssueReceipt || !m.handoffs.length) return null;

  const quantities = m.handoffs.map((h) => ({
    allocationId: h.allocationId,
    quantity: Number(received[h.allocationId]),
  }));
  const total = quantities.reduce((n, x) => n + x.quantity, 0);
  const valid =
    quantities.every(
      (x, i) =>
        received[x.allocationId]?.trim() &&
        Number.isInteger(x.quantity) &&
        x.quantity >= 0 &&
        x.quantity <= m.handoffs[i].quantity,
    ) && total > 0;

  return (
    <div className="mm-item-panel" style={{ background: 'var(--sage-soft)', borderColor: 'var(--sage-border)' }}>
      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: 'var(--text-sm)', color: 'var(--sage)' }}>
        <ShieldCheck size={16} aria-hidden="true" />
        Confirm actual received quantities
      </strong>
      <p className="mm-field-hint" style={{ margin: 0 }}>
        Enter exact units physically received from each identifiable allocation. Enter zero if not received.
        Your expiring receipt code binds strictly to these quantities.
      </p>
      {m.handoffs.map((h) => (
        <div className="mm-record" key={h.allocationId}>
          <div className="mm-record-main">
            <strong>
              {h.providerName} · {h.category}
            </strong>
            <p className="mm-record-meta">{h.quantity} units collected by rider</p>
          </div>
          <Input
            type="number"
            required
            min={0}
            max={h.quantity}
            style={{ width: 108 }}
            aria-label={`Received units from ${h.providerName}`}
            placeholder="0"
            value={received[h.allocationId] ?? ''}
            onChange={(e) => setReceived((v) => ({ ...v, [h.allocationId]: e.target.value }))}
          />
        </div>
      ))}
      <p style={{ margin: 0, fontSize: 'var(--text-sm)', fontWeight: 650 }}>
        {Number.isFinite(total) ? total : 0} units selected for receipt verification.
      </p>
      <label className="mm-check-row">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>I physically received these exact quantities.</span>
      </label>
      <div>
        <Button
          disabled={busy || !confirmed || !valid}
          onClick={() => void act('delivery.issueCode', { missionId: m.id, receiptQuantities: quantities })}
        >
          Issue quantity-bound receipt code
        </Button>
      </div>
    </div>
  );
}

function HandoffActions({ mission, h, act, busy }: { mission: MissionTrack; h: Handoff; act: Act; busy: boolean }) {
  const [actualTime, setActualTime] = useState('');
  const [counted, setCounted] = useState(false);
  const [actualRider, setActualRider] = useState(mission.assignedRider?.id || '');
  const payload = () => ({
    missionId: mission.id, allocationId: h.allocationId, confirmed: true,
    ...(actualRider ? { actualRiderId: actualRider } : {}),
    ...(actualTime ? { physicalHandoffAt: new Date(actualTime).toISOString() } : {}),
    ...(counted ? { inventoryAlreadyCounted: true } : {}),
  });
  const validTime = !actualTime || Number.isFinite(Date.parse(actualTime));
  const canSubmit = !busy && validTime && (!counted || !!actualTime) &&
    (!mission.assignmentChanged || !!actualRider) &&
    (!actualRider || actualRider === mission.assignedRider?.id || !!actualTime);
  return (
    <div className="mm-stack" style={{ flex: '1 1 240px', minWidth: 0, gap: '0.5rem' }}>
      {h.canConfirm && (
        <div className="mm-actions">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => {
            if (window.confirm('Confirm these exact units physically changed custody now. The stock deduction is recorded once. If you already recounted after transfer, use the correction option.')) {
              void act('tracking.providerConfirm', { missionId: mission.id, allocationId: h.allocationId, confirmed: true, ...(mission.assignedRider ? { actualRiderId: mission.assignedRider.id } : {}) });
            }
          }}>Confirm actual handoff</Button>
        </div>
      )}
      {(h.canConfirm || h.canConfirmUnsafe) && (
        <details className="mm-item-panel" style={{ padding: '0.65rem', gap: '0.5rem' }}>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--text-sm)', fontWeight: 600 }}>Earlier handoff or stock recount correction</summary>
          <p className="mm-field-hint">Use only if a physical handoff actually occurred. Enter its real time; only mark already counted if stock was physically counted after transfer. Never guess.</p>
          {!!mission.riderChoices?.length && <Field label="Rider who physically received goods">
            <select className="mm-select" value={actualRider} onChange={e => setActualRider(e.target.value)}>
              <option value="">Select actual rider</option>
              {mission.riderChoices.map(r => <option key={r.id} value={r.id}>{r.name} ({r.current ? 'current assignment' : 'prior assignment'})</option>)}
            </select>
          </Field>}
          <Field label="Actual handoff time (optional for current transfer)"><Input type="datetime-local" value={actualTime} onChange={e => setActualTime(e.target.value)} /></Field>
          <label className="mm-check-row"><input type="checkbox" checked={counted} onChange={e => setCounted(e.target.checked)} /><span>I already recorded the truthful physical count after this transfer.</span></label>
          <div className="mm-actions">
            {h.canConfirm && <Button size="sm" variant="secondary" disabled={!canSubmit || !actualTime || (!!actualRider && actualRider !== mission.assignedRider?.id)} onClick={() => {
              if(window.confirm('Confirm the real handoff and accounting declaration.')) void act('tracking.providerConfirm',payload());
            }}>Record earlier actual handoff</Button>}
            {h.canConfirmUnsafe && <Button size="sm" variant="danger" disabled={!canSubmit} onClick={() => {
              if(window.confirm('Only continue if goods REALLY changed custody despite a safety, reference, scheduling, hub, prior rider, or accounting problem. This records an incident and invalidates normal verification. Never use this to transfer unsafe goods.')) void act('tracking.providerUnsafeHandoff',{ ...payload(), unsafeAcknowledged: true });
            }}>Record unsafe handoff incident</Button>}
          </div>
        </details>
      )}
    </div>
  );
}

export default function TrackingView({ w, act, busy, refresh }: Props) {
  const tracking = w.tracking;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  if (!tracking) return null;

  if (tracking.access === 'aggregate') {
    const a = tracking.aggregate;
    return (
      <Card
        title="Delivery oversight"
        subtitle="Observer access is aggregate only: no personal records, exact coordinates, or tracking links."
      >
        {a && (
          <div className="mm-stat-strip">
            <StatTile label="Active missions" value={a.activeMissions} />
            <StatTile label="Current GPS sharing" value={a.currentlySharing} />
            <StatTile label="Picked up" value={a.pickedUp} />
            <StatTile label="Receipt verified" value={a.verifiedDelivered} />
          </div>
        )}
      </Card>
    );
  }

  return (
    <Card
      title="Mission tracking & handoff verification"
      icon={<Navigation size={19} aria-hidden="true" />}
      subtitle={
        tracking.access === 'progress'
          ? 'Your funded mission progress only. Precise rider location and participant details remain private.'
          : 'Current mission records only. GPS is optional and never substitutes physical handoff or recipient verification.'
      }
      action={
        refresh && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void refresh()}>
            <RefreshCw size={14} /> Refresh
          </Button>
        )
      }
    >
      {tracking.missions.length === 0 ? (
        <EmptyState icon={<Truck size={26} aria-hidden="true" />} title="No authorized missions yet">
          Dispatch and join a real mission to track status here. No sample routes or invented coordinates.
        </EmptyState>
      ) : (
        <div className="mm-stack">
          {tracking.missions.map((m) => (
            <article className="mm-item-panel" key={m.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--ink)' }}>
                    {m.quantity ?? ''} {m.category ?? 'Essential delivery'}
                  </strong>
                  <p className="mm-record-meta" style={{ marginTop: '0.2rem' }}>
                    <MapPin size={14} aria-hidden="true" />
                    {m.zone || 'Assigned zone'}
                    {m.publicHub ? ` · ${m.publicHub}` : ''}
                  </p>
                </div>
                <StatusBadge value={m.status} />
              </div>

              <MissionTimeline m={m} />
              {m.assignedRider && <p className="mm-field-hint">Assigned rider: <strong>{m.assignedRider.name}</strong>. Verify the actual person before transferring goods.</p>}
              {m.scheduledPickupAt && <Banner tone={m.pickupScheduleEnforced ? 'warn' : 'info'}>{m.pickupScheduleEnforced ? 'Pickup not before' : 'Legacy advisory pickup time'}: {fmt(m.scheduledPickupAt)}</Banner>}

              {m.canShare && (
                <RiderControls
                  key={`${w.id}/${m.id}`}
                  workspaceId={w.id}
                  normalized={w.apiVersion===2}
                  mission={m}
                  act={act}
                  busy={busy}
                  refresh={refresh}
                />
              )}

              {tracking.access !== 'progress' &&
                m.locationAuthorized !== false &&
                m.incident?.status !== 'open' &&
                ['accepted', 'picked-up'].includes(m.status) && <LocationCard fix={m.location} now={now} />}

              {m.locationAuthorized === false &&
                tracking.access !== 'progress' &&
                m.incident?.status !== 'open' &&
                ['accepted', 'picked-up'].includes(m.status) && (
                  <p className="mm-field-hint" style={{ margin: 0 }}>
                    Precise rider location is no longer authorized after your provider handoff.
                  </p>
                )}

              <div className="mm-item-divider">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: 'var(--text-sm)' }}>
                    <ShieldCheck size={16} color="var(--teal)" aria-hidden="true" />
                    Provider handoff attestations
                  </strong>
                  <span className="mono" style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--teal)' }}>
                    {m.confirmedHandoffs}/{m.totalHandoffs}
                  </span>
                </div>
                <p className="mm-field-hint" style={{ marginBottom: '0.4rem' }}>
                  {m.handoffRequired
                    ? 'Every allocated provider records actual physical custody and stock once at handoff. Rider then confirms aggregate pickup.'
                    : 'Legacy mission: handoff attestations may be absent; no confirmation is inferred.'}
                </p>
                {m.handoffs.map((h) => (
                  <div className="mm-record" key={h.allocationId}>
                    <div className="mm-record-main">
                      <strong>
                        {h.quantity} {h.category} · {h.providerName}
                      </strong>
                      <p className="mm-record-meta">
                        {h.confirmedAt ? `Confirmed ${fmt(h.confirmedAt)}` : 'Confirmation not recorded yet'}
                      </p>
                    </div>
                    {(h.canConfirm || h.canConfirmUnsafe) && (
                      <HandoffActions key={m.id+'/'+h.allocationId+'/'+(m.assignedRider?.id||'none')} mission={m} h={h} act={act} busy={busy} />
                    )}
                  </div>
                ))}
              </div>

              <QuantityReceiptPanel key={`${w.id}/${m.id}/receipt`} m={m} act={act} busy={busy} />
              <IncidentPanel key={`${w.id}/${m.id}`} m={m} act={act} busy={busy} />

              {(m.receiptVerifiedQty || 0) > 0 && m.status !== 'delivered' && (
                <Banner tone="good">
                  {m.receiptVerifiedQty} units verified by recipient. Remaining goods are not marked delivered.
                </Banner>
              )}
              {m.status === 'partially-delivered' && (
                <Banner tone="warn">
                  Partial receipt retained; residual incident reconciled. GPS is no longer shared.
                </Banner>
              )}
              {m.status === 'delivered' && (
                <Banner tone="good">Recipient verification recorded. GPS is no longer shared.</Banner>
              )}
              {m.status === 'cancelled' && (
                <Banner tone="warn">
                  {m.incident?.status === 'resolved'
                    ? 'Incident reconciled; this is not a verified delivery.'
                    : 'Mission cancelled.'}{' '}
                  GPS is no longer shared.
                </Banner>
              )}
            </article>
          ))}
        </div>
      )}
    </Card>
  );
}
