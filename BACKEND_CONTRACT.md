# MadadMesh v0.4 — API and frontend integration

## Branch workflow
- `main`: competition-ready integration branch; do not force-push.
- `ui/antigravity-redesign`: visual design and presentation (`index.html`, `styles.css`, `app.js`, `assets/`).
- `feat/backend-stability`: API, engine, tests, worker build, and reporting. Does not replace the current UI.
- Merge one reviewed PR at a time, run `npm test` and `npm run build:worker` against the combined result, then redeploy and run the full browser demo. Do not overwrite or discard the other branch.

## Stable intake contract

`POST /api/intake` with `Content-Type: application/json` and `{ "text": "Lyari mein 30 ration packs chahiye 04:30 tak" }`.

The response shape remains:

```json
{
  "category": "Ration packs",
  "quantity": 30,
  "zone": "Lyari",
  "deadline": "04:30",
  "description": "Lyari mein 30 ration packs chahiye 04:30 tak",
  "needsClarification": false,
  "missingFields": [],
  "source": "gemini"
}
```

`source` is `gemini` only for a successful provider response; otherwise it is `local`. Missing or ambiguous fields may be `null`. If a provider fails, `notice` may explain fallback. The frontend must keep human review and never represent local rules as AI.

`GET /api/intake/status` returns `geminiConfigured`, `model`, `mode`, and `apiVersion`, not credentials. Anonymous hosted visitors get local fallback by design; signed-in authorized visitors may use Gemini. Free-tier processing is for **fictional demo requests only**. Common email, mobile, and ID patterns are redacted before third-party processing; this is not a complete privacy filter.

## Impact reporting and download

The new browser-safe exports from `engine.js` use existing simulation state:

```js
import { impactReport, impactCSV } from './engine.js';
const report = impactReport(state);
// report.totals, report.zones, report.providers
const csv = impactCSV(state);
const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
const link = document.createElement('a');
link.href = url;
link.download = 'madadmesh-impact.csv';
link.click();
URL.revokeObjectURL(url);
```

A CSV suitable for a simulated NGO, CSR, or coordination demo contains aggregate zone/provider stock and fulfilled quantities, mission count and illustrative rider earnings. It expressly excludes request descriptions, recipient codes, names of beneficiaries, and actual payments. All totals come from the engine; don't invent metrics. `impactReport(state)` and `impactCSV(state)` are backward-compatible additions; report controls may be connected in the UI branch after merge. The prototype is still browser-local, not a production multi-user system.

## Build and validation

- `npm test`: automated tests for engine, HTTP API, Gemini mock, privacy, asset serving, and reports.
- `npm run test:live`: opt-in actual Google API test. Configure a private `GEMINI_API_KEY` first; never embed it in UI or GitHub.
- `npm run build:worker`: creates a standalone worker in `dist/server/index.js` from the current merged frontend and backend. `dist/` is ignored. No secrets are bundled.
- Static images/icons/fonts go under `assets/`, with safe filenames and supported image/font extensions (SVG/PNG/JPEG/WebP/AVIF/GIF/ICO/WOFF/WOFF2); optimize assets to keep the combined raw total under 2 MB. The local server and Worker serve these assets without exposing backend code.

Hosted Gemini re-check before the redesign merge: **December 25 01:55 PKT**, HTTP 200, `source=gemini`, model `gemini-3.8-flash`, 30 packs, Lyari, 04:30. This was the private hosted v0.3.2 smoke endpoint, not yet the v0.4 branch. v0.4 must be deployed and tested after UI merge.
