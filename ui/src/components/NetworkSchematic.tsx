import type {Workspace} from '../api';

const ZONE_COORDS: Record<string, [number, number]> = {
  Orangi: [86, 86],
  'North Nazimabad': [256, 74],
  Gulshan: [436, 98],
  Lyari: [132, 204],
  Saddar: [262, 208],
  Korangi: [498, 250]
};

const normalizeZone = (z: string) =>
  Object.keys(ZONE_COORDS).find((k) => k.toLowerCase() === z.trim().toLowerCase()) || null;

export default function NetworkSchematic({workspace: w}: {workspace: Workspace}) {
  const zoneProviders = new Map<string, number>();
  const zoneRequests = new Map<string, number>();

  for (const p of w.providers) {
    const key = normalizeZone(p.zone);
    if (key) zoneProviders.set(key, (zoneProviders.get(key) || 0) + 1);
  }
  for (const r of w.requests) {
    if (r.status === 'cancelled') continue;
    const key = normalizeZone(r.zone);
    if (key) zoneRequests.set(key, (zoneRequests.get(key) || 0) + 1);
  }

  // Draw live links only from actual allocations in this workspace
  const links = w.allocations
    .map((a, idx) => {
      const prov = w.providers.find((p) => p.id === a.providerId);
      const req = w.requests.find((r) => r.id === a.requestId);
      if (!prov || !req) return null;
      const srcKey = normalizeZone(prov.zone);
      const dstKey = normalizeZone(req.zone);
      if (!srcKey || !dstKey) return null;
      const src = ZONE_COORDS[srcKey];
      const dst = ZONE_COORDS[dstKey];
      const sameZone = srcKey === dstKey;
      const cx = (src[0] + dst[0]) / 2 + (idx % 2 === 0 ? 18 : -20);
      const cy = (src[1] + dst[1]) / 2 - 26;
      const d = sameZone
        ? `M${src[0] - 12},${src[1] - 10} C${src[0] - 58},${src[1] - 32} ${src[0] - 72},${src[1] + 22} ${dst[0] - 28},${dst[1] + 26}`
        : `M${src[0]},${src[1]} Q${cx},${cy} ${dst[0] - 22},${dst[1] + 22}`;
      return {id: a.id, d, status: a.status};
    })
    .filter((x): x is {id: string; d: string; status: string} => !!x);

  const hasActivity = zoneProviders.size > 0 || zoneRequests.size > 0;

  return (
    <div className="network-map">
      <svg
        viewBox="0 0 600 340"
        role="img"
        aria-label="Illustrative Karachi neighborhood schematic showing authorized workspace providers, requests, and allocation links"
      >
        <defs>
          <pattern id="mmLiveGrid" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M28 0H0V28" fill="none" stroke="#dde1d8" strokeWidth="0.7" />
          </pattern>
          <filter id="mmLiveShadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#0f1f2e" floodOpacity="0.14" />
          </filter>
        </defs>

        <rect width="600" height="340" fill="#f1efe8" />
        <rect width="600" height="340" fill="url(#mmLiveGrid)" />

        <path d="M0 55 Q120 35 230 60 T470 42 T600 72" fill="none" stroke="#e2dfd5" strokeWidth="1" />
        <path d="M0 155 Q140 132 290 162 T540 138 T600 165" fill="none" stroke="#e2dfd5" strokeWidth="1" />

        <path
          d="M0 278 Q88 258 142 276 T272 284 Q340 302 415 294 T600 296 V340 H0 Z"
          fill="#d3e3e4"
        />
        <path
          d="M0 278 Q88 258 142 276 T272 284 Q340 302 415 294 T600 296"
          fill="none"
          stroke="#8fb3b6"
          strokeWidth="1.5"
        />

        <g fill="none" stroke="#ffffff" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0 116 L96 154 L228 140 L336 168 L482 152 L600 192" />
          <path d="M36 0 L86 86 L96 154 L132 204 L236 244 L378 220 L498 250" />
          <path d="M214 0 L256 74 L268 152 L262 208 L302 286" />
          <path d="M396 0 L436 98 L458 172 L498 250" />
          <path d="M0 218 L72 214 L132 204 L262 208 L398 222 L600 228" />
        </g>
        <g fill="none" stroke="#d5d9d2" strokeWidth="1.1">
          <path d="M0 116 L96 154 L228 140 L336 168 L482 152 L600 192" />
          <path d="M36 0 L86 86 L96 154 L132 204 L236 244 L378 220 L498 250" />
          <path d="M214 0 L256 74 L268 152 L262 208 L302 286" />
          <path d="M396 0 L436 98 L458 172 L498 250" />
        </g>

        {links.map((link) => {
          const stroke =
            link.status === 'delivered'
              ? '#166540'
              : link.status === 'declined'
                ? '#b55656'
                : link.status === 'reserved'
                  ? '#d98212'
                  : '#0b6e74';
          const dash =
            link.status === 'delivered' || link.status === 'accepted' || link.status === 'picked-up'
              ? undefined
              : link.status === 'declined'
                ? '4 4'
                : '7 5';
          return (
            <path
              key={link.id}
              d={link.d}
              stroke={stroke}
              strokeWidth={link.status === 'declined' ? 2 : 2.8}
              strokeDasharray={dash}
              strokeOpacity={link.status === 'declined' ? 0.72 : 0.92}
              fill="none"
              strokeLinecap="round"
            />
          );
        })}

        {Object.entries(ZONE_COORDS).map(([zone, [x, y]]) => {
          const pCount = zoneProviders.get(zone) || 0;
          const rCount = zoneRequests.get(zone) || 0;
          const ox = zone === 'Korangi' ? -52 : zone === 'Gulshan' ? -50 : 18;
          const oy = zone === 'Korangi' ? -20 : -16;
          return (
            <g key={zone}>
              <circle cx={x} cy={y} r={pCount || rCount ? 4 : 3.2} fill={pCount || rCount ? '#0f1f2e' : '#85939f'} />
              <text
                x={x + ox}
                y={y + oy}
                fontSize="10.5"
                fontFamily="system-ui, sans-serif"
                fontWeight="600"
                fill="#2c3e4d"
              >
                {zone}
              </text>
              {pCount > 0 && (
                <g filter="url(#mmLiveShadow)">
                  <rect
                    x={x - 14}
                    y={y - 14}
                    width="28"
                    height="28"
                    rx="7"
                    fill="#ffffff"
                    stroke="#0b6e74"
                    strokeWidth="2"
                  />
                  <text
                    x={x}
                    y={y + 4}
                    fontSize="11"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                    fill="#074c50"
                  >
                    {pCount}
                  </text>
                </g>
              )}
              {rCount > 0 && (
                <g filter="url(#mmLiveShadow)">
                  <circle
                    cx={x - 24}
                    cy={y + 24}
                    r="13"
                    fill="#d98212"
                    stroke="#ffffff"
                    strokeWidth="2.4"
                  />
                  <text
                    x={x - 24}
                    y={y + 28}
                    fontSize="10"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                    fill="#1f1202"
                  >
                    {rCount}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        <g transform="translate(556,36)" opacity="0.72">
          <circle cx="0" cy="0" r="14" fill="#ffffff" stroke="#c8c2b3" strokeWidth="1" />
          <path d="M0 -9L3 0H-3L0 -9Z" fill="#0f1f2e" />
          <path d="M0 9L3 0H-3L0 9Z" fill="#b4bcc2" />
          <text
            x="0"
            y="-16"
            fontSize="8"
            fontFamily="ui-monospace, monospace"
            fontWeight="700"
            textAnchor="middle"
            fill="#0f1f2e"
          >
            N
          </text>
        </g>

        <text
          x="20"
          y="322"
          fontSize="10"
          fontFamily="ui-monospace, monospace"
          fontWeight="600"
          fill="#2d5558"
        >
          ARABIAN SEA · SCHEMATIC KARACHI LAYOUT
        </text>
      </svg>

      <div className="map-chip">
        <i /> {hasActivity ? 'LIVE WORKSPACE COUNTS' : 'NO ACTIVE NODES YET'}
      </div>

      <div className="map-legend">
        <div className="legend-items">
          <span className="legend-item">
            <i className="legend-swatch supply" /> Providers
          </span>
          <span className="legend-item">
            <i className="legend-swatch need" /> Requests
          </span>
          <span className="legend-item">
            <i className="legend-swatch reserved-route" /> Reserved
          </span>
          <span className="legend-item">
            <i className="legend-swatch active-route" /> Confirmed
          </span>
          <span className="legend-item">
            <i className="legend-swatch declined-route" /> Declined
          </span>
        </div>
        <span className="map-disclaimer">Illustrative layout · Not GPS</span>
      </div>
    </div>
  );
}
