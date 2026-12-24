import {
  seed,
  ZONES,
  addRequest,
  allocate,
  decide,
  dispatch,
  missionStep,
  stats,
  available,
  matched,
  delivered,
  canDispatch
} from './engine.js';
import {parseLocalIntake, validateIntake} from './intake.js';

const $ = (s) => document.querySelector(s);
const escape = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])
  );

const STORAGE = 'madadmesh-v1';
let state;
try {
  state = JSON.parse(localStorage.getItem(STORAGE)) || seed();
} catch {
  state = seed();
}

let view = location.hash.slice(1) || 'dashboard';
let selectedMapRequestId = null;

const save = () => {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(state));
  } catch {}
};

const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);

const ICONS = {
  dashboard: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><rect x="2.5" y="2.5" width="6.5" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="11" y="2.5" width="6.5" height="4.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="11" y="9" width="6.5" height="8.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="2.5" y="11" width="6.5" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/></svg>`,
  citizen: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="M10 3.5v13M3.5 10h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="2.5" y="2.5" width="15" height="15" rx="3" stroke="currentColor" stroke-width="1.5" opacity=".45"/></svg>`,
  provider: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><path d="M3 7.5L10 3.5l7 4v9l-7 4-7-4v-9z" transform="scale(.92) translate(.8 -1.2)" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3.5 6.3L10 9.8l6.5-3.5M10 9.8v7.6" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  rider: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true"><circle cx="5" cy="14" r="2.4" stroke="currentColor" stroke-width="1.6"/><circle cx="15" cy="14" r="2.4" stroke="currentColor" stroke-width="1.6"/><path d="M7.4 14h5.2M6 12l2.6-5h3.5l1.9 4.5M11 7h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  info: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v4.5M10 6.2h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  check: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-7.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  shield: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true"><path d="M10 2.5l6.5 2.5v4.8c0 4-2.8 6.8-6.5 7.9-3.7-1.1-6.5-3.9-6.5-7.9V5L10 2.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.4 10.1l1.8 1.8 3.6-3.7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  arrow: `<svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true"><path d="M4 10h11M11 6l4 4-4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  inbox: `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" aria-hidden="true"><path d="M4 13l2.5-7h11L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M4 13h5l1.5 2.5h3L15 13h5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  alert: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true"><path d="M10 3.2l7.2 12.6H2.8L10 3.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 8v3.6M10 13.8h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
};

const views = {
  dashboard: {
    label: 'Coordination dashboard',
    shortLabel: 'Dashboard',
    subtitle: 'Transaction-driven view of community aid requests, multi-provider matching, and verified delivery.'
  },
  citizen: {
    label: 'Request aid',
    shortLabel: 'Request aid',
    subtitle: 'Accessible multilingual intake with transparent field extraction and human review before submission.'
  },
  provider: {
    label: 'Provider inventory',
    shortLabel: 'Providers',
    subtitle: 'Manage simulated stock levels, approve reservations, or decline to trigger automatic fallback.'
  },
  rider: {
    label: 'Rider missions',
    shortLabel: 'Riders',
    subtitle: 'Accept sponsor-funded deliveries, confirm pickups, and record verification codes safely.'
  }
};

const pill = (s) => {
  const cls = ['accepted', 'delivered', 'picked-up'].includes(s)
    ? 'good'
    : s === 'declined'
      ? 'bad'
      : s === 'dispatched'
        ? 'teal'
        : 'warn';
  return `<span class="pill ${cls}">${escape(s.replaceAll('-', ' '))}</span>`;
};

const button = (label, action, id = '', cls = '') =>
  `<button type="button" class="btn ${cls}" data-action="${action}" data-id="${escape(id)}">${label}</button>`;

function toast(message, isError = false) {
  const t = $('#toast');
  t.textContent = message;
  t.className = isError ? 'show error' : 'show';
  clearTimeout(window.toastTimeout);
  window.toastTimeout = setTimeout(() => {
    t.className = '';
  }, 4200);
}

function go(nextView) {
  if (!views[nextView]) return;
  view = nextView;
  location.hash = nextView;
  render();
  $('#content')?.focus({preventScroll: true});
}

function getTargetRequest() {
  if (selectedMapRequestId) {
    const found = state.requests.find((r) => r.id === selectedMapRequestId);
    if (found) return found;
  }
  return state.requests.find((r) => r.status !== 'delivered') || state.requests[0] || null;
}

function getNavBadge(v) {
  if (v === 'dashboard') {
    const openNeed = state.requests.filter((r) => r.status === 'open' && matched(state, r.id) < r.quantity).length;
    return openNeed ? `<span class="nav-count alert">${openNeed}</span>` : '';
  }
  if (v === 'provider') {
    const pending = state.allocations.filter((a) => a.status === 'reserved').length;
    return pending ? `<span class="nav-count alert">${pending}</span>` : '';
  }
  if (v === 'rider') {
    const active = state.missions.filter((m) => m.status !== 'delivered').length;
    return active ? `<span class="nav-count active-teal">${active}</span>` : '';
  }
  return '';
}

function getRequestSegments(r) {
  const allocs = state.allocations.filter((a) => a.requestId === r.id);
  const deliv = allocs.filter((a) => a.status === 'delivered').reduce((n, a) => n + a.qty, 0);
  const acc = allocs.filter((a) => ['accepted', 'picked-up'].includes(a.status)).reduce((n, a) => n + a.qty, 0);
  const res = allocs.filter((a) => a.status === 'reserved').reduce((n, a) => n + a.qty, 0);
  return {deliv, acc, res, allocs};
}

function requestRow(r) {
  const m = matched(state, r.id);
  const d = delivered(state, r.id);
  const {deliv, acc, res, allocs} = getRequestSegments(r);
  const pendingHere = res > 0;
  const dispatchReady = canDispatch(state, r.id);

  return `
    <article class="req-row">
      <div class="req-main">
        <div class="req-top">
          <span class="mono-id">${escape(r.id)}</span>
          <span class="req-zone">${escape(r.zone)}</span>
          ${pill(r.status)}
          ${r.deadline ? `<span class="req-deadline">by ${escape(r.deadline)}</span>` : ''}
        </div>
        <p class="req-desc">${escape(r.description || r.category)} · <strong>${r.quantity}</strong> packs requested</p>
        <div class="progress" role="progressbar" aria-valuenow="${m}" aria-valuemin="0" aria-valuemax="${r.quantity}" aria-label="${escape(r.id)} allocation progress">
          <i class="seg-delivered" style="width:${pct(deliv, r.quantity)}%"></i>
          <i class="seg-accepted" style="width:${pct(acc, r.quantity)}%"></i>
          <i class="seg-reserved" style="width:${pct(res, r.quantity)}%"></i>
        </div>
        <div class="req-stats">
          <span><strong>${m}</strong>/${r.quantity} allocated</span>
          <span><strong>${d}</strong> delivered</span>
          ${res ? `<span><strong>${res}</strong> awaiting approval</span>` : ''}
          ${m < r.quantity ? `<span><strong>${r.quantity - m}</strong> unmatched</span>` : ''}
        </div>
        ${
          allocs.length
            ? `<div class="alloc-chips">
                ${allocs
                  .map((a) => {
                    const p = state.providers.find((p) => p.id === a.providerId);
                    return `<span class="alloc-chip ${escape(a.status)}">${a.qty} · ${escape(p?.name || a.providerId)} (${escape(a.status.replaceAll('-', ' '))})</span>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
      </div>
      <div class="req-actions">
        ${r.status === 'open' && m < r.quantity ? button(`Match supply ${ICONS.arrow}`, 'match', r.id, 'sm') : ''}
        ${pendingHere && r.status === 'open' ? button('Review approvals', 'view', 'provider', 'sm amber') : ''}
        ${dispatchReady ? button('Dispatch rider', 'dispatch', r.id, 'sm') : ''}
        ${r.status === 'dispatched' ? button('Track mission', 'view', 'rider', 'sm secondary') : ''}
        ${r.status === 'delivered' ? `<span class="pill good no-dot">Verified</span>` : ''}
      </div>
    </article>
  `;
}

function getNextPriority() {
  const s = stats(state);
  const pendingCount = state.allocations.filter((a) => a.status === 'reserved').length;
  const readyReq = state.requests.find((r) => canDispatch(state, r.id));
  const activeMission = state.missions.find((m) => m.status !== 'delivered');
  const openUnmatched = state.requests.find((r) => r.status === 'open' && matched(state, r.id) < r.quantity);

  if (openUnmatched) {
    return {
      tone: 'warn',
      kicker: 'Action required · Step 1',
      title: `${s.unmatched} pack${s.unmatched === 1 ? '' : 's'} still unmatched`,
      body: `Reserve nearby eligible supply for ${openUnmatched.id} (${openUnmatched.zone}) to begin coordinated fulfillment.`,
      cta: button(`Match ${escape(openUnmatched.id)} ${ICONS.arrow}`, 'match', openUnmatched.id, 'sm amber')
    };
  }
  if (pendingCount > 0) {
    return {
      tone: 'warn',
      kicker: 'Action required · Provider decision',
      title: `${pendingCount} reservation${pendingCount === 1 ? '' : 's'} waiting for approval`,
      body: 'Approve stock in Provider inventory, or decline any reservation to test automatic fallback rerouting.',
      cta: button(`Open provider queue ${ICONS.arrow}`, 'view', 'provider', 'sm amber')
    };
  }
  if (readyReq) {
    return {
      tone: 'ready',
      kicker: 'Ready to dispatch',
      title: `${readyReq.id} is fully confirmed`,
      body: `All ${readyReq.quantity} packs are accepted across providers. Offer the sponsor-funded mission to the nearest available rider.`,
      cta: button(`Dispatch rider ${ICONS.arrow}`, 'dispatch', readyReq.id, 'sm')
    };
  }
  if (activeMission) {
    const labelMap = {
      offered: 'Accept mission offer',
      accepted: 'Confirm supply pickup',
      'picked-up': 'Verify recipient code (4821)'
    };
    return {
      tone: 'ready',
      kicker: 'Delivery in progress',
      title: `${activeMission.requestId} · ${labelMap[activeMission.status] || 'Active mission'}`,
      body: `Rider mission status is "${activeMission.status.replaceAll('-', ' ')}". Complete verification to update impact totals.`,
      cta: button(`Open rider mission ${ICONS.arrow}`, 'view', 'rider', 'sm')
    };
  }
  if (s.requested > 0 && s.delivered === s.requested) {
    return {
      tone: 'done',
      kicker: 'All requests fulfilled',
      title: `${s.delivered} packs delivered & verified`,
      body: 'Every requested pack in this session has confirmed delivery and recorded sponsor-funded fees.',
      cta: button('Create another request', 'view', 'citizen', 'sm secondary')
    };
  }
  return {
    tone: 'ready',
    kicker: 'Standby',
    title: 'Network ready for intake',
    body: 'Create a community request to watch multi-provider allocation and delivery verification.',
    cta: button('Create aid request', 'view', 'citizen', 'sm')
  };
}

function heroIllustration() {
  return `
    <svg viewBox="0 0 380 212" fill="none" role="img" aria-label="Aid flow from request to multi-provider supply, sponsored rider, and verified delivery">
      <!-- Connecting paths -->
      <path d="M58 64 C 110 64, 118 103, 166 103" stroke="#5bc3c8" stroke-width="2" stroke-dasharray="5 4"/>
      <path d="M58 144 C 110 144, 118 103, 166 103" stroke="#d98212" stroke-width="2" stroke-dasharray="5 4" opacity=".9"/>
      <path d="M214 103 L 266 103" stroke="#7bd0d4" stroke-width="2.2"/>
      <path d="M306 103 L 330 103" stroke="#45b07c" stroke-width="2.2"/>

      <!-- Pantry nodes -->
      <g>
        <rect x="14" y="38" width="90" height="52" rx="8" fill="#172d40" stroke="#3c5e78" stroke-width="1.4"/>
        <text x="26" y="57" fill="#8ed1d5" font-size="8.5" font-family="ui-monospace, monospace" font-weight="700">SUPPLY A</text>
        <text x="26" y="74" fill="#f2f5f7" font-size="11.5" font-weight="700">Lyari Pantry</text>
      </g>
      <g>
        <rect x="14" y="118" width="90" height="52" rx="8" fill="#172d40" stroke="#b86a08" stroke-width="1.4"/>
        <text x="26" y="137" fill="#f5bd6e" font-size="8.5" font-family="ui-monospace, monospace" font-weight="700">FALLBACK B</text>
        <text x="26" y="154" fill="#f2f5f7" font-size="11.5" font-weight="700">Saddar / North</text>
      </g>

      <!-- Mesh Coordinator Core -->
      <g>
        <circle cx="190" cy="103" r="32" fill="#0b6e74" stroke="#7bd0d4" stroke-width="1.8"/>
        <circle cx="190" cy="103" r="42" stroke="#7bd0d4" stroke-opacity=".28" stroke-dasharray="3 4"/>
        <path d="M180 103h20M190 93v20" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="190" cy="103" r="3.5" fill="#fff"/>
        <text x="190" y="164" text-anchor="middle" fill="#a8bdc9" font-size="8.5" font-family="ui-monospace, monospace" letter-spacing="0.08em">MESH ROUTER</text>
      </g>

      <!-- Rider -->
      <g>
        <rect x="266" y="74" width="44" height="58" rx="8" fill="#172d40" stroke="#5bc3c8" stroke-width="1.5"/>
        <circle cx="280" cy="108" r="4.5" stroke="#fff" stroke-width="1.6"/>
        <circle cx="296" cy="108" r="4.5" stroke="#fff" stroke-width="1.6"/>
        <path d="M282 104l4.5-8h6l3.5 7.5" stroke="#8ed1d5" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="288" y="148" text-anchor="middle" fill="#a8bdc9" font-size="8" font-family="ui-monospace, monospace">RIDER</text>
      </g>

      <!-- Verified stamp -->
      <g>
        <circle cx="348" cy="103" r="22" fill="#166540" stroke="#8edbb5" stroke-width="1.8"/>
        <path d="M339 103.5l6 6 12-12" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <text x="348" y="142" text-anchor="middle" fill="#9fe0be" font-size="8" font-family="ui-monospace, monospace" font-weight="700">CODE 4821</text>
      </g>
    </svg>
  `;
}

function networkMap() {
  const positions = {
    Orangi: [86, 86],
    'North Nazimabad': [256, 74],
    Gulshan: [436, 98],
    Lyari: [132, 204],
    Saddar: [262, 208],
    Korangi: [498, 250]
  };
  const target = getTargetRequest();
  const dst = positions[target?.zone] || [132, 204];
  const reqAllocs = target ? state.allocations.filter((a) => a.requestId === target.id) : [];

  const routePaths = reqAllocs
    .map((a, idx) => {
      const p = state.providers.find((x) => x.id === a.providerId);
      const src = positions[p?.zone];
      if (!src || !dst) return '';
      const dx = dst[0] - src[0];
      const dy = dst[1] - src[1];
      const sameZone = Math.hypot(dx, dy) < 1;
      const cx = (src[0] + dst[0]) / 2 + (idx % 2 === 0 ? 18 : -20);
      const cy = (src[1] + dst[1]) / 2 - 26;
      const pathD = sameZone
        ? `M${src[0] - 12},${src[1] - 10} C${src[0] - 58},${src[1] - 32} ${src[0] - 72},${src[1] + 22} ${dst[0] - 42},${dst[1] + 28}`
        : `M${src[0]},${src[1]} Q${cx},${cy} ${dst[0] - 32},${dst[1] + 30}`;

      const stroke =
        a.status === 'delivered'
          ? '#166540'
          : a.status === 'declined'
            ? '#b55656'
            : a.status === 'reserved'
              ? '#d98212'
              : '#0b6e74';
      const dash = a.status === 'delivered' || a.status === 'accepted' || a.status === 'picked-up' ? '' : a.status === 'declined' ? '4 4' : '7 5';
      const width = a.status === 'declined' ? 2.2 : 3;
      const opacity = a.status === 'declined' ? 0.78 : 0.95;

      return `<path d="${pathD}" stroke="${stroke}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-opacity="${opacity}" fill="none" stroke-linecap="round"/>`;
    })
    .join('');

  return `
    <div class="network-map">
      <svg viewBox="0 0 600 340" role="img" aria-label="Illustrative schematic map of Karachi aid coordination nodes; not a real GPS route map">
        <defs>
          <pattern id="mmGrid" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M28 0H0V28" fill="none" stroke="#dde1d8" stroke-width="0.7"/>
          </pattern>
          <filter id="mmShadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#0f1f2e" flood-opacity="0.14"/>
          </filter>
        </defs>

        <!-- Land base -->
        <rect width="600" height="340" fill="#f1efe8"/>
        <rect width="600" height="340" fill="url(#mmGrid)"/>

        <!-- Subtle contour lines -->
        <path d="M0 55 Q120 35 230 60 T470 42 T600 72" fill="none" stroke="#e2dfd5" stroke-width="1"/>
        <path d="M0 155 Q140 132 290 162 T540 138 T600 165" fill="none" stroke="#e2dfd5" stroke-width="1"/>

        <!-- Arabian Sea coastline -->
        <path d="M0 278 Q88 258 142 276 T272 284 Q340 302 415 294 T600 296 V340 H0 Z" fill="#d3e3e4"/>
        <path d="M0 278 Q88 258 142 276 T272 284 Q340 302 415 294 T600 296" fill="none" stroke="#8fb3b6" stroke-width="1.5"/>

        <!-- Schematic arterial roads -->
        <g fill="none" stroke="#ffffff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M0 116 L96 154 L228 140 L336 168 L482 152 L600 192"/>
          <path d="M36 0 L86 86 L96 154 L132 204 L236 244 L378 220 L498 250"/>
          <path d="M214 0 L256 74 L268 152 L262 208 L302 286"/>
          <path d="M396 0 L436 98 L458 172 L498 250"/>
          <path d="M0 218 L72 214 L132 204 L262 208 L398 222 L600 228"/>
        </g>
        <g fill="none" stroke="#d5d9d2" stroke-width="1.1">
          <path d="M0 116 L96 154 L228 140 L336 168 L482 152 L600 192"/>
          <path d="M36 0 L86 86 L96 154 L132 204 L236 244 L378 220 L498 250"/>
          <path d="M214 0 L256 74 L268 152 L262 208 L302 286"/>
          <path d="M396 0 L436 98 L458 172 L498 250"/>
        </g>

        <!-- Dynamic Allocation Routes -->
        ${routePaths}

        <!-- Neighborhood Labels -->
        ${Object.entries(positions)
          .map(([zone, [x, y]]) => {
            const labelOffsetX = zone === 'Korangi' ? -52 : zone === 'Gulshan' ? -50 : 19;
            const labelOffsetY = zone === 'Korangi' ? -22 : -18;
            return `
              <circle cx="${x}" cy="${y}" r="3.5" fill="#7d8d99"/>
              <text x="${x + labelOffsetX}" y="${y + labelOffsetY}" font-size="10.5" font-family="system-ui, sans-serif" font-weight="600" fill="#2c3e4d">${escape(zone)}</text>
            `;
          })
          .join('')}

        <!-- Provider Stock Nodes -->
        ${state.providers
          .map((p) => {
            const [x, y] = positions[p.zone] || [200, 150];
            const avail = available(state, p.id);
            const border = avail > 0 ? '#0b6e74' : '#9aa5af';
            return `
              <g filter="url(#mmShadow)">
                <rect x="${x - 16}" y="${y - 16}" width="32" height="32" rx="7" fill="#ffffff" stroke="${border}" stroke-width="2"/>
                <text x="${x}" y="${y + 4.5}" font-size="12" font-family="ui-monospace, monospace" font-weight="700" text-anchor="middle" fill="${avail > 0 ? '#074c50' : '#6c7a86'}">${avail}</text>
              </g>
            `;
          })
          .join('')}

        <!-- Target Request Pin -->
        ${
          target
            ? `<g filter="url(#mmShadow)">
                <circle cx="${dst[0] - 32}" cy="${dst[1] + 30}" r="15" fill="#d98212" stroke="#ffffff" stroke-width="2.5"/>
                <text x="${dst[0] - 32}" y="${dst[1] + 34}" font-size="10.5" font-family="ui-monospace, monospace" font-weight="700" text-anchor="middle" fill="#1f1202">${target.quantity}</text>
              </g>`
            : ''
        }

        <!-- Compass Rose -->
        <g transform="translate(556,36)" opacity="0.72">
          <circle cx="0" cy="0" r="14" fill="#ffffff" stroke="#c8c2b3" stroke-width="1"/>
          <path d="M0 -9L3 0H-3L0 -9Z" fill="#0f1f2e"/>
          <path d="M0 9L3 0H-3L0 9Z" fill="#b4bcc2"/>
          <text x="0" y="-16" font-size="8" font-family="ui-monospace, monospace" font-weight="700" text-anchor="middle" fill="#0f1f2e">N</text>
        </g>

        <!-- Coastline caption -->
        <text x="20" y="322" font-size="10.5" font-family="ui-monospace, monospace" font-weight="600" fill="#2d5558">ARABIAN SEA · SCHEMATIC KARACHI CORRIDORS</text>
      </svg>

      <div class="map-chip"><i></i> ILLUSTRATIVE NETWORK</div>

      <div class="map-legend">
        <div class="legend-items">
          <span class="legend-item"><i class="legend-swatch supply"></i> Supply (packs)</span>
          <span class="legend-item"><i class="legend-swatch need"></i> Request</span>
          <span class="legend-item"><i class="legend-swatch reserved-route"></i> Reserved</span>
          <span class="legend-item"><i class="legend-swatch active-route"></i> Confirmed</span>
          <span class="legend-item"><i class="legend-swatch declined-route"></i> Declined</span>
        </div>
        <span class="map-disclaimer">Not real GPS routing</span>
      </div>
    </div>
  `;
}

function dashboard() {
  const s = stats(state);
  const totalAllocated = state.requests.reduce((n, r) => n + matched(state, r.id), 0);
  const priority = getNextPriority();
  const target = getTargetRequest();

  const hasMatched = state.allocations.length > 0;
  const hasDeclined = state.allocations.some((a) => a.status === 'declined');
  const hasAcceptedAll = state.requests.some((r) => canDispatch(state, r.id) || r.status === 'dispatched' || r.status === 'delivered');
  const hasDispatched = state.missions.length > 0;
  const hasDelivered = state.missions.some((m) => m.status === 'delivered');

  const journey = [
    {
      title: '01 · Request',
      desc: `${s.requests} open/active need${s.requests === 1 ? '' : 's'}`,
      state: s.requests > 0 ? 'done' : 'current'
    },
    {
      title: '02 · Supply Match',
      desc: hasAcceptedAll ? 'Confirmed across providers' : hasMatched ? 'Awaiting provider decision' : 'Split across nearest stock',
      state: hasAcceptedAll ? 'done' : s.requests > 0 ? 'current' : ''
    },
    {
      title: '03 · Rider Dispatch',
      desc: hasDispatched ? 'Sponsored fee offered upfront' : 'Assign available rider',
      state: hasDelivered ? 'done' : hasAcceptedAll ? 'current' : ''
    },
    {
      title: '04 · Verified Proof',
      desc: hasDelivered ? `${s.delivered} packs confirmed` : 'Demo code 4821',
      state: hasDelivered ? 'done' : hasDispatched ? 'current' : ''
    }
  ];

  const walkSteps = [
    {label: 'Match the 30-pack request', done: hasMatched},
    {label: 'Decline first provider reservation (triggers fallback)', done: hasDeclined},
    {label: 'Accept remaining & fallback allocations', done: hasAcceptedAll},
    {label: 'Dispatch a sponsor-funded rider', done: hasDispatched},
    {label: 'Accept, pick up & confirm delivery (4821)', done: hasDelivered}
  ];
  const firstPendingIdx = walkSteps.findIndex((x) => !x.done);

  return `
    <section class="hero-brief">
      <svg class="hero-topo" viewBox="0 0 900 240" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 190 Q180 120 360 175 T720 130 T900 170" fill="none" stroke="#8ad3d7" stroke-width="1"/>
        <path d="M0 150 Q210 80 420 135 T780 95 T900 120" fill="none" stroke="#8ad3d7" stroke-width="1"/>
        <path d="M0 100 Q190 30 390 85 T760 40 T900 75" fill="none" stroke="#8ad3d7" stroke-width="0.9"/>
        <path d="M0 55 Q230 10 470 50 T900 25" fill="none" stroke="#d98212" stroke-width="0.8"/>
      </svg>
      <div class="hero-copy">
        <span class="hero-eyebrow">KARACHI FIELD OPERATIONS · PROTOTYPE</span>
        <h2>One request. Right supply.<br><em>Proof it arrived.</em></h2>
        <p>MadadMesh coordinates community ration requests across multiple local providers, automatically reroutes declined reservations, funds riders transparently, and logs verified delivery.</p>
        <div class="hero-actions">
          ${button(`Create aid request ${ICONS.arrow}`, 'view', 'citizen', 'light')}
          ${button('Review provider queue', 'view', 'provider', 'outline-light')}
        </div>
      </div>
      <div class="hero-visual">
        ${heroIllustration()}
      </div>
    </section>

    <section class="journey-strip" aria-label="Fulfillment journey">
      ${journey
        .map(
          (step, idx) => `
          <div class="journey-step ${step.state}">
            <span class="journey-num" aria-hidden="true">${step.state === 'done' ? ICONS.check : idx + 1}</span>
            <div>
              <strong>${escape(step.title)}</strong>
              <span>${escape(step.desc)}</span>
            </div>
          </div>`
        )
        .join('')}
    </section>

    <section class="kpi-band" aria-label="Transaction-driven metrics">
      <div class="kpi-cell ${s.requested > 0 && s.delivered === s.requested ? 'good' : ''}">
        <span class="kpi-label">Packs delivered <span>FULFILLMENT</span></span>
        <strong class="kpi-value">${s.delivered}<span class="denom"> / ${s.requested}</span></strong>
        <span class="kpi-meta">${pct(s.delivered, s.requested)}% of requested quantity</span>
        <div class="kpi-bar ${s.delivered === s.requested && s.requested > 0 ? 'done' : ''}"><i style="width:${pct(s.delivered, s.requested)}%"></i></div>
      </div>
      <div class="kpi-cell">
        <span class="kpi-label">Available supply <span>INVENTORY</span></span>
        <strong class="kpi-value">${s.stock}</strong>
        <span class="kpi-meta">Unreserved across ${state.providers.length} demo providers</span>
      </div>
      <div class="kpi-cell ${s.unmatched > 0 ? 'attention' : ''}">
        <span class="kpi-label">Unmatched gap <span>PRIORITY</span></span>
        <strong class="kpi-value">${s.unmatched}</strong>
        <span class="kpi-meta">${s.unmatched > 0 ? 'Requires provider allocation' : 'Zero open pack gap'}</span>
      </div>
      <div class="kpi-cell">
        <span class="kpi-label">Rider fees <span>SPONSORED</span></span>
        <strong class="kpi-value">Rs ${s.earnings}</strong>
        <span class="kpi-meta">${s.missions} verified mission${s.missions === 1 ? '' : 's'} (illustrative)</span>
      </div>
    </section>

    <div class="ops-grid">
      <section class="panel">
        <div class="panel-head">
          <div>
            <span class="panel-kicker">01 · SCHEMATIC COVERAGE</span>
            <h2>Karachi neighborhood network</h2>
            <p class="sub">Supply numbers update live as stock is reserved, declined, or delivered.</p>
          </div>
          ${
            state.requests.length > 1
              ? `<label class="sr-only" for="mapTargetSelect" style="position:absolute;left:-9999px">Focus request on map</label>
                 <select id="mapTargetSelect" class="map-target-select" aria-label="Focus request on network map">
                   ${state.requests.map((r) => `<option value="${escape(r.id)}" ${target?.id === r.id ? 'selected' : ''}>Focus: ${escape(r.id)} (${escape(r.zone)})</option>`).join('')}
                 </select>`
              : `<span class="pill teal no-dot">${target ? escape(target.id) : 'Idle'}</span>`
          }
        </div>
        ${networkMap()}
      </section>

      <div class="ops-right">
        <section class="panel" style="flex:1">
          <div class="panel-head">
            <div>
              <span class="panel-kicker">02 · ACTION &amp; PIPELINE</span>
              <h2>Fulfillment pipeline</h2>
              <p class="sub">Real counts derived from ledger transactions.</p>
            </div>
          </div>

          <div class="priority-box ${priority.tone} ${priority.cta ? '' : 'no-btn'}">
            <div class="priority-kicker">${escape(priority.kicker)}</div>
            <strong>${escape(priority.title)}</strong>
            <p>${escape(priority.body)}</p>
            ${priority.cta || ''}
          </div>

          <div class="pipeline">
            ${[
              ['Requested', s.requested, 's0', 'seg-requested'],
              ['Allocated', totalAllocated, 's1', 'seg-accepted'],
              ['Delivered', s.delivered, 's2', 'seg-delivered']
            ]
              .map(
                ([name, count, dotCls, segCls]) => `
                <div class="pipeline-row">
                  <div class="split">
                    <span class="pipeline-label"><i class="pipeline-dot ${dotCls}"></i>${name}</span>
                    <strong>${count} packs</strong>
                  </div>
                  <div class="progress"><i class="${segCls}" style="width:${pct(count, s.requested)}%"></i></div>
                  <span class="pipeline-pct">${pct(count, s.requested)}% of total demand</span>
                </div>`
              )
              .join('')}
          </div>
        </section>
      </div>
    </div>

    <div class="board-grid">
      <section class="panel">
        <div class="panel-head">
          <div>
            <span class="panel-kicker">03 · COORDINATION LEDGER</span>
            <h2>Active &amp; recent requests</h2>
            <p class="sub">Match supply, inspect provider splits, and dispatch verified riders.</p>
          </div>
          <span class="pill no-dot">${state.requests.length} total</span>
        </div>
        ${
          state.requests.length
            ? `<div class="req-list">${state.requests.map(requestRow).join('')}</div>`
            : `<div class="empty-state">${ICONS.inbox}<strong>No requests recorded</strong><p>Create your first community ration request to test matching and delivery.</p>${button('Create aid request', 'view', 'citizen', 'sm')}</div>`
        }
      </section>

      <div class="stack">
        <section class="panel">
          <div class="panel-head">
            <div>
              <span class="panel-kicker">04 · DEMO CHECKLIST</span>
              <h2>Guided workflow</h2>
              <p class="sub">Steps mark themselves complete automatically as you act.</p>
            </div>
          </div>
          <div class="walkthrough">
            ${walkSteps
              .map(
                (st, i) => `
                <div class="walk-step ${st.done ? 'done' : i === firstPendingIdx ? 'current' : ''}">
                  <span class="walk-badge" aria-hidden="true">${st.done ? ICONS.check : i + 1}</span>
                  <span>${escape(st.label)}</span>
                </div>`
              )
              .join('')}
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <span class="panel-kicker">05 · AUDIT TRAIL</span>
              <h2>Activity ledger</h2>
              <p class="sub">Every allocation, decline, dispatch, and verification event.</p>
            </div>
          </div>
          ${
            state.events.length
              ? `<div class="timeline">
                  ${state.events
                    .slice(0, 8)
                    .map((e) => {
                      const lower = e.text.toLowerCase();
                      const tone = lower.includes('declined')
                        ? 'bad'
                        : lower.includes('delivered') || lower.includes('accepted')
                          ? 'good'
                          : lower.includes('reserved') || lower.includes('offered')
                            ? 'warn'
                            : '';
                      return `
                        <div class="event">
                          <div class="event-rail"><span class="event-dot ${tone}"></span></div>
                          <div>
                            ${escape(e.text)}
                            <time datetime="${escape(e.time)}">${new Date(e.time).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</time>
                          </div>
                        </div>`;
                    })
                    .join('')}
                </div>`
              : `<div class="empty-state">${ICONS.inbox}<strong>No ledger entries yet</strong><p>Match supply on a request above to generate your first audit event.</p></div>`
          }
        </section>
      </div>
    </div>
  `;
}

function citizen() {
  return `
    <div class="notice neutral">
      ${ICONS.shield}
      <div><strong>Dignified, privacy-first intake:</strong> Do not enter personal names, phone numbers, CNIC, or home addresses. This prototype operates on aggregate neighborhood requests only.</div>
    </div>

    <div class="two-col">
      <section class="panel">
        <div class="panel-head">
          <div>
            <span class="panel-kicker">COMMUNITY INTAKE</span>
            <h2>Create an aid request</h2>
            <p class="sub">Start with natural text below, or fill the reviewed request form directly.</p>
          </div>
        </div>

        <div class="intake-card">
          <div class="intake-head">
            <div>
              <span class="intake-kicker">SMART INTAKE · ASSISTED EXTRACTION</span>
              <h3>Describe the need in plain language</h3>
            </div>
            <span class="pill warn no-dot" id="intakeMode">Local rules · Ready</span>
          </div>
          <p>Write in Urdu, Roman Urdu, or English. Missing or ambiguous values are never guessed — review every field below before submitting.</p>
          <div class="lang-tags" aria-label="Supported languages">
            <span class="lang-tag">اردو</span>
            <span class="lang-tag">Roman Urdu</span>
            <span class="lang-tag">English</span>
          </div>
          <textarea id="intakeText" aria-label="Describe aid request in Urdu, Roman Urdu, or English" maxlength="400" placeholder="Example: Lyari mein 30 ration packs chahiye 04:30 tak"></textarea>
          <div class="intake-meta-row">
            <span class="field-hint">Max 400 characters · No personal info</span>
            <span class="char-count" id="intakeCount">0 / 400</span>
          </div>
          <div class="intake-actions">
            <button type="button" class="btn" data-action="parse-intake" data-id="">Autofill request</button>
            <button type="button" class="btn secondary" data-action="example-intake" data-id="">Try Roman Urdu example</button>
          </div>
          <div class="sample-chips" aria-label="Additional example inputs">
            <button type="button" class="sample-chip" data-action="sample-intake" data-sample="لیاری میں ۳۰ راشن پیک 04:30 تک">Urdu script sample</button>
            <button type="button" class="sample-chip" data-action="sample-intake" data-sample="Gulshan at 4:30 pm need 20 ration packs">English sample</button>
            <button type="button" class="sample-chip" data-action="sample-intake" data-sample="We need ration in Saddar">Incomplete sample (tests guard)</button>
          </div>
          <div id="intakeResult" role="status" aria-live="polite"></div>
        </div>

        <form class="form" id="requestForm">
          <div class="form-section-title">
            Reviewed request fields
            <span>Required fields marked *</span>
          </div>

          <label>
            <span class="label-row"><span>What is needed?</span><span class="field-hint">Optional context</span></span>
            <textarea name="description" placeholder="e.g. 15 sealed ration packs for a community distribution point" maxlength="300"></textarea>
          </label>

          <div class="pair">
            <label>
              <span>Category <span class="req-star" aria-hidden="true">*</span></span>
              <select name="category" required>
                <option value="" selected>Choose category</option>
                <option>Ration packs</option>
              </select>
            </label>
            <label>
              <span>Quantity (packs) <span class="req-star" aria-hidden="true">*</span></span>
              <input name="quantity" type="number" min="1" max="1000" placeholder="30" required>
            </label>
          </div>

          <div class="pair">
            <label>
              <span>Neighborhood <span class="req-star" aria-hidden="true">*</span></span>
              <select name="zone" required>
                <option value="" selected>Choose neighborhood</option>
                ${ZONES.map((z) => `<option>${escape(z)}</option>`).join('')}
              </select>
            </label>
            <label>
              <span>Needed by (local time) <span class="req-star" aria-hidden="true">*</span></span>
              <input name="deadline" type="time" required>
            </label>
          </div>

          <button class="btn" type="submit">Create aid request ${ICONS.arrow}</button>
        </form>
      </section>

      <div class="stack">
        <section class="panel">
          <div class="panel-head">
            <div>
              <span class="panel-kicker">RECENT SUBMISSIONS</span>
              <h2>Active requests</h2>
              <p class="sub">Track allocation progress and provider sources.</p>
            </div>
            <span class="pill no-dot">${state.requests.length}</span>
          </div>
          ${
            state.requests.length
              ? `<div class="req-list">${state.requests.map(requestRow).join('')}</div>`
              : `<div class="empty-state">${ICONS.inbox}<strong>No requests yet</strong><p>Submit the form to create a tracked aid request.</p></div>`
          }
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <span class="panel-kicker">TRANSPARENCY</span>
              <h2>How Smart Intake works</h2>
            </div>
          </div>
          <div class="how-list">
            <div class="how-item"><span class="how-bullet">1</span><div><strong>Server adapter or local rules:</strong> Calls <code>/api/intake</code> when hosted; cleanly falls back to deterministic local parsing if unavailable.</div></div>
            <div class="how-item"><span class="how-bullet">2</span><div><strong>Never invents missing data:</strong> Ambiguous zones or omitted quantities stay blank and are flagged in amber for human confirmation.</div></div>
            <div class="how-item"><span class="how-bullet">3</span><div><strong>Human-in-the-loop submit:</strong> Nothing is saved to the ledger until you review every field and press Create aid request.</div></div>
          </div>
        </section>
      </div>
    </div>
  `;
}

function provider() {
  const pendingAllocs = state.allocations.filter((a) => a.status === 'reserved');
  const settledAllocs = state.allocations.filter((a) => a.status !== 'reserved');
  const totalStock = state.providers.reduce((n, p) => n + p.stock, 0);
  const availStock = state.providers.reduce((n, p) => n + available(state, p.id), 0);
  const activeReserved = state.allocations.filter((a) => a.status === 'reserved').reduce((n, a) => n + a.qty, 0);
  const declinedCount = state.allocations.filter((a) => a.status === 'declined').length;

  const renderAllocCard = (a) => {
    const prov = state.providers.find((p) => p.id === a.providerId);
    const req = state.requests.find((r) => r.id === a.requestId);
    return `
      <article class="alloc-card ${a.status === 'reserved' ? 'pending' : a.status === 'declined' ? 'declined' : ''}">
        <div class="split">
          <div>
            <strong style="font-size:15px;color:var(--navy)">${a.qty} packs · ${escape(prov?.name || a.providerId)}</strong>
            <div class="alloc-meta">
              <span class="mono-id">${escape(a.requestId)}</span>
              <span>${escape(req?.zone || '')}</span>
              <span>approx. ${escape(a.distance)} km</span>
            </div>
          </div>
          ${pill(a.status)}
        </div>
        ${
          a.status === 'reserved'
            ? `<div class="alloc-actions">
                ${button(`${ICONS.check} Accept allocation`, 'accept', a.id, 'sm')}
                ${button('Decline (trigger fallback)', 'decline', a.id, 'sm danger')}
              </div>`
            : ''
        }
      </article>
    `;
  };

  return `
    <div class="notice warning">
      ${ICONS.alert}
      <div><strong>Simulated partner directory:</strong> All providers are fictional and marked “Demo verified” for hackathon simulation. Real deployments require onboarding, food-safety handling, and live inventory checks.</div>
    </div>

    <section class="summary-strip" aria-label="Inventory summary">
      <div class="summary-tile">
        <span>Available stock</span>
        <strong>${availStock}</strong>
      </div>
      <div class="summary-tile">
        <span>Total stock capacity</span>
        <strong>${totalStock}</strong>
      </div>
      <div class="summary-tile ${activeReserved > 0 ? 'alert' : ''}">
        <span>Pending decisions</span>
        <strong>${pendingAllocs.length}</strong>
      </div>
      <div class="summary-tile">
        <span>Declined (rerouted)</span>
        <strong>${declinedCount}</strong>
      </div>
    </section>

    <div class="two-col">
      <section class="panel">
        <div class="panel-head">
          <div>
            <span class="panel-kicker">DECISION QUEUE</span>
            <h2>Allocation approvals</h2>
            <p class="sub">Approving locks stock for dispatch. Declining releases it immediately and triggers fallback matching.</p>
          </div>
          <span class="pill ${pendingAllocs.length ? 'warn' : 'no-dot'}">${pendingAllocs.length} pending</span>
        </div>
        ${
          state.allocations.length
            ? `
              ${pendingAllocs.length ? `<div class="alloc-group-label">Awaiting approval (${pendingAllocs.length})</div>${pendingAllocs.map(renderAllocCard).join('')}` : ''}
              ${settledAllocs.length ? `<div class="alloc-group-label">Decision history (${settledAllocs.length})</div>${settledAllocs.map(renderAllocCard).join('')}` : ''}
            `
            : `<div class="empty-state">${ICONS.inbox}<strong>No reservations yet</strong><p>Match a request from the coordination dashboard to reserve supply across eligible providers.</p>${button('Go to dashboard', 'view', 'dashboard', 'sm secondary')}</div>`
        }
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <span class="panel-kicker">STOCK LEDGER</span>
            <h2>Provider inventory</h2>
            <p class="sub">Available counts deduct all active reservations and deliveries.</p>
          </div>
        </div>
        ${state.providers
          .map((p) => {
            const avail = available(state, p.id);
            const reserved = state.allocations
              .filter((a) => a.providerId === p.id && a.status === 'reserved')
              .reduce((n, a) => n + a.qty, 0);
            const committed = Math.max(0, p.stock - avail - reserved);
            return `
              <div class="provider-item">
                <div class="provider-head">
                  <div class="provider-title">
                    <strong>${escape(p.name)}</strong>
                    <small>${escape(p.zone)} · ${escape(p.category)}</small>
                  </div>
                  <span class="pill good">Demo verified</span>
                </div>
                <div class="progress" aria-label="${escape(p.name)} stock breakdown">
                  <i class="seg-accepted" style="width:${pct(avail, p.stock)}%" title="Available"></i>
                  <i class="seg-reserved" style="width:${pct(reserved, p.stock)}%" title="Reserved"></i>
                  <i class="seg-delivered" style="width:${pct(committed, p.stock)}%" title="Committed/Delivered"></i>
                </div>
                <div class="provider-nums">
                  <span><strong>${avail}</strong> available / ${p.stock} total</span>
                  <span>${reserved ? `${reserved} reserved` : committed ? `${committed} committed` : 'No active holds'}</span>
                </div>
              </div>`;
          })
          .join('')}

        <div class="restock-box">
          <div class="form-section-title">
            Add incoming stock
            <span>Updates live ledger</span>
          </div>
          <form class="form" id="stockForm">
            <div class="restock-inline">
              <label>
                Provider
                <select name="id">${state.providers.map((p) => `<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('')}</select>
              </label>
              <label>
                Quantity
                <input name="qty" type="number" min="1" max="1000" value="10" required>
              </label>
              <button class="btn" type="submit">Add stock</button>
            </div>
          </form>
        </div>
      </section>
    </div>
  `;
}

function rider() {
  const stepOrder = ['offered', 'accepted', 'picked-up', 'delivered'];
  const stepLabels = ['Offered', 'Accepted', 'Picked up', 'Verified'];

  return `
    <div class="notice">
      ${ICONS.shield}
      <div><strong>Sponsor-funded transparency:</strong> Illustrative delivery fees are displayed upfront before acceptance. Recipient names, phone numbers, and exact home addresses are never exposed.</div>
    </div>

    <div class="two-col">
      <section class="panel">
        <div class="panel-head">
          <div>
            <span class="panel-kicker">LAST-MILE DISPATCH</span>
            <h2>Sponsored delivery missions</h2>
            <p class="sub">Complete offer acceptance, pickup confirmation, and recipient code verification.</p>
          </div>
          <span class="pill no-dot">${state.missions.length} mission${state.missions.length === 1 ? '' : 's'}</span>
        </div>

        ${
          state.missions.length
            ? state.missions
                .map((m) => {
                  const r = state.requests.find((x) => x.id === m.requestId);
                  const riderObj = state.riders.find((x) => x.id === m.riderId);
                  const currentIdx = stepOrder.indexOf(m.status);
                  const pickups = m.allocationIds
                    .map((id) => state.allocations.find((a) => a.id === id))
                    .filter(Boolean);

                  return `
                    <article class="mission-card status-${escape(m.status)}">
                      <div class="mission-top">
                        <div>
                          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                            <span class="mono-id">${escape(m.requestId)}</span>
                            ${pill(m.status)}
                          </div>
                          <h3>${r?.quantity ?? 0} ration packs to ${escape(r?.zone || '—')}</h3>
                          <small class="muted">Assigned to <strong>${escape(riderObj?.name || m.riderId)}</strong> · Base zone: ${escape(riderObj?.zone || '—')}</small>
                        </div>
                        <div class="fee-callout">
                          <span>Illustrative fee</span>
                          <strong>Rs ${m.fee}</strong>
                        </div>
                      </div>

                      <div class="mission-rail" aria-label="Mission progress">
                        ${stepLabels
                          .map((lbl, i) => {
                            const cls = m.status === 'delivered' || i < currentIdx ? 'done' : i === currentIdx ? 'current' : '';
                            return `<div class="m-step ${cls}">${lbl}</div>`;
                          })
                          .join('')}
                      </div>

                      <div class="pickup-list">
                        <span class="pickup-list-title">Confirmed pickups (${pickups.length})</span>
                        ${pickups
                          .map((a) => {
                            const p = state.providers.find((x) => x.id === a.providerId);
                            return `<div class="pickup-item"><span>${escape(p?.name || a.providerId)} <small class="muted">(${escape(p?.zone || '')})</small></span><strong class="num">${a.qty} packs</strong></div>`;
                          })
                          .join('')}
                      </div>

                      ${
                        m.status === 'offered'
                          ? `<div class="alloc-actions">${button(`Accept mission · Rs ${m.fee} ${ICONS.arrow}`, 'mission-accept', m.id)}</div>`
                          : m.status === 'accepted'
                            ? `<div class="alloc-actions">${button(`${ICONS.check} Confirm supply pickup`, 'pickup', m.id)}</div>`
                            : m.status === 'picked-up'
                              ? `<div class="verify-box">
                                  <label for="code-${escape(m.id)}">
                                    Recipient confirmation code
                                    <input class="code-input" id="code-${escape(m.id)}" maxlength="4" inputmode="numeric" placeholder="4821" autocomplete="one-time-code" aria-label="Recipient confirmation code">
                                  </label>
                                  ${button(`${ICONS.check} Verify delivery`, 'deliver', m.id)}
                                  <span class="verify-hint">Demo confirmation code for this prototype is <code>4821</code>. Delivery is recorded exactly once.</span>
                                </div>`
                              : `<div class="notice success" style="margin-bottom:0">${ICONS.check}<div><strong>Delivery verified &amp; fee recorded.</strong> Rs ${m.fee} credited to ${escape(riderObj?.name || m.riderId)} · Zero recipient PII exposed.</div></div>`
                      }
                    </article>`;
                })
                .join('')
            : `<div class="empty-state">${ICONS.inbox}<strong>No missions dispatched yet</strong><p>Confirm all provider allocations for a request, then dispatch a rider from the dashboard.</p>${button('Go to dashboard', 'view', 'dashboard', 'sm secondary')}</div>`
        }
      </section>

      <div class="stack">
        <section class="panel">
          <div class="panel-head">
            <div>
              <span class="panel-kicker">ROSTER</span>
              <h2>Simulated riders</h2>
              <p class="sub">Availability updates automatically on dispatch and verification.</p>
            </div>
          </div>
          ${state.riders
            .map((r) => {
              const completed = state.missions.filter((m) => m.riderId === r.id && m.status === 'delivered');
              const earned = completed.reduce((n, m) => n + m.fee, 0);
              return `
                <div class="rider-row">
                  <div class="rider-info">
                    <span class="rider-avatar" aria-hidden="true">${escape(r.name.slice(-1))}</span>
                    <div>
                      <strong>${escape(r.name)}</strong>
                      <small>${escape(r.zone)} · ${completed.length} verified · <span class="rider-earned">Rs ${earned} earned</span></small>
                    </div>
                  </div>
                  <span class="pill ${r.available ? 'good' : 'warn'}">${r.available ? 'Available' : 'On mission'}</span>
                </div>`;
            })
            .join('')}
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <span class="panel-kicker">FEE MODEL</span>
              <h2>Sponsor-funded livelihood</h2>
            </div>
          </div>
          <p class="sub" style="margin:0 0 10px">In this prototype, every verified mission credits a fixed illustrative fee of <strong class="num">Rs 180</strong>. Citizens never pay for aid delivery.</p>
          <div class="how-list">
            <div class="how-item"><span class="how-bullet">1</span><div>Nearest available rider is offered the mission automatically.</div></div>
            <div class="how-item"><span class="how-bullet">2</span><div>Incorrect confirmation codes are rejected with zero state mutation.</div></div>
            <div class="how-item"><span class="how-bullet">3</span><div>Rider returns to available status immediately upon verified delivery.</div></div>
          </div>
        </section>
      </div>
    </div>
  `;
}

function render() {
  if (!views[view]) view = 'dashboard';
  $('#nav').innerHTML = Object.entries(views)
    .map(([v, meta]) => {
      const isActive = view === v;
      return `<button type="button" data-view="${v}" class="nav-btn ${isActive ? 'active' : ''}" ${isActive ? 'aria-current="page"' : ''}>
        <span class="nav-ico">${ICONS[v]}</span>
        <span class="nav-label nav-label-full">${escape(meta.label)}</span>
        <span class="nav-label nav-label-short">${escape(meta.shortLabel)}</span>
        ${getNavBadge(v)}
      </button>`;
    })
    .join('');
  $('#title').textContent = views[view].label;
  const subEl = $('#subtitle');
  if (subEl) subEl.textContent = views[view].subtitle;
  $('#content').innerHTML = {dashboard, citizen, provider, rider}[view]();
  save();
}

function updateIntakeCount() {
  const input = $('#intakeText');
  const count = $('#intakeCount');
  if (input && count) count.textContent = `${input.value.length} / 400`;
}

async function smartAutofill(btn) {
  const text = $('#intakeText')?.value.trim();
  if (!text) return toast('Describe the request first.', true);
  const status = $('#intakeResult');
  btn.disabled = true;
  btn.textContent = 'Extracting…';
  if (status) {
    status.className = 'notice neutral';
    status.textContent = 'Checking extraction rules…';
  }
  let result;
  try {
    if (location.protocol !== 'file:') {
      const response = await fetch('/api/intake', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({text}),
        signal: AbortSignal.timeout(28000)
      });
      if (response.ok) {
        const data = await response.json();
        result = validateIntake(data, data.source === 'gemini' ? 'gemini' : 'local');
      }
    }
  } catch {}
  if (!result) result = parseLocalIntake(text);
  if (view !== 'citizen' || !$('#requestForm')) return;

  const form = $('#requestForm');
  for (const field of ['category', 'quantity', 'zone', 'deadline', 'description']) {
    const v = result[field];
    const el = form.elements[field];
    el.value = v === null ? '' : v;
    if (result.missingFields.includes(field)) el.classList.add('field-missing');
    else el.classList.remove('field-missing');
  }
  const mode = $('#intakeMode');
  mode.textContent = result.source === 'gemini' ? 'Gemini extraction' : 'Local rules · no AI';
  mode.className = 'pill no-dot ' + (result.source === 'gemini' ? 'good' : 'warn');
  status.textContent = result.needsClarification
    ? 'Missing fields left blank — please fill manually: ' + result.missingFields.join(', ') + '. Review all values before creating a request.'
    : 'All fields extracted. Please review and confirm before creating the request.';
  status.className = 'notice ' + (result.needsClarification ? 'warning' : 'success');
  btn.disabled = false;
  btn.textContent = 'Autofill request';
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.view) return go(b.dataset.view);
  if (b.id === 'reset') {
    if (window.confirm('Reset all demo changes?')) {
      state = seed();
      selectedMapRequestId = null;
      go('dashboard');
      toast('Demo state reset.');
    }
    return;
  }
  const {action, id} = b.dataset;
  if (!action) return;
  try {
    if (action === 'view') return go(id);
    if (action === 'reset-demo') {
      if (window.confirm('Reset all demo changes?')) {
        state = seed();
        selectedMapRequestId = null;
        go('dashboard');
        toast('Demo state reset.');
      }
      return;
    }
    if (action === 'parse-intake') return smartAutofill(b);
    if (action === 'example-intake') {
      const input = $('#intakeText');
      if (input) {
        input.value = 'Lyari mein 30 ration packs chahiye 04:30 tak';
        updateIntakeCount();
        input.focus();
      }
      return;
    }
    if (action === 'sample-intake') {
      const input = $('#intakeText');
      if (input) {
        input.value = b.dataset.sample || '';
        updateIntakeCount();
        input.focus();
      }
      return;
    }
    if (action === 'match') {
      const made = allocate(state, id);
      toast(made.length ? `Reserved ${made.reduce((n, a) => n + a.qty, 0)} packs. Open Provider inventory to approve.` : 'No additional matching supply available.');
    }
    if (action === 'accept') {
      decide(state, id, true);
      toast('Provider allocation accepted.');
    }
    if (action === 'decline') {
      decide(state, id, false);
      toast('Reservation released; fallback matching executed.');
    }
    if (action === 'dispatch') {
      dispatch(state, id);
      go('rider');
      toast('Sponsor-funded delivery mission offered.');
      return;
    }
    if (action === 'mission-accept') {
      missionStep(state, id, 'accept');
      toast('Mission accepted. Confirm supply pickup next.');
    }
    if (action === 'pickup') {
      missionStep(state, id, 'pickup');
      toast('Pickup recorded. Enter code 4821 to verify delivery.');
    }
    if (action === 'deliver') {
      missionStep(state, id, 'deliver', $('#code-' + id)?.value || '');
      toast('Delivery verified. Dashboard metrics updated.');
    }
    render();
  } catch (err) {
    toast(err.message, true);
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'intakeText') updateIntakeCount();
  if (e.target.classList?.contains('field-missing') && e.target.value) {
    e.target.classList.remove('field-missing');
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'mapTargetSelect') {
    selectedMapRequestId = e.target.value;
    render();
  }
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  try {
    if (e.target.id === 'requestForm') {
      const r = addRequest(state, d);
      selectedMapRequestId = r.id;
      go('dashboard');
      toast(`${r.id} created. Match supply from the dashboard.`);
    }
    if (e.target.id === 'stockForm') {
      const p = state.providers.find((x) => x.id === d.id);
      const q = Number(d.qty);
      if (!p || !Number.isInteger(q) || q < 1 || q > 1000) throw new Error('Invalid stock quantity (1–1000).');
      p.stock += q;
      toast(`Added ${q} packs to ${p.name}.`);
      render();
    }
  } catch (err) {
    toast(err.message, true);
  }
});

window.addEventListener('hashchange', () => {
  view = location.hash.slice(1) || 'dashboard';
  render();
});

render();
