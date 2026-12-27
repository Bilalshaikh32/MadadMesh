# MadadMesh React Live UI

React, TypeScript and Vite frontend. Design tokens are based on the Antigravity editorial navy/teal redesign, with Tailwind CSS, Radix dialogs/tabs, Lucide, Motion, lazy-loaded Recharts, and Sonner.

## Run locally

From root, use Node 22.13+, `npm ci`, `npm ci --prefix ui`, then `npm run dev`. Open http://localhost:6287. This runs the real packaged Worker plus the React app with isolated SQLite and synthetic local email capture. `npm start` serves an already built Worker. See [local launch instructions](../START-HERE.md).

Optional frontend hot reload: leave that Worker running and in a second terminal run `npm --prefix ui run dev`. Open **http://localhost:5174**. The proxy targets local port 6287 by default; set `MADADMESH_VITE_BACKEND_PORT` if the private Worker uses a different port. It translates only a valid same-origin local frontend Origin and leaves absent/foreign Origin for Worker rejection. Use the same hostname localhost for auth cookies and open the backend's local inbox separately. For full packaged validation use the main Worker URL. Do not expose either local server publicly.

`npm run build` checks TypeScript, builds React, and packages the Worker plus migrations. Hosted /live redirects to /login, /sandbox to /. Legacy browser scripts are retired. Candidate 0.9.2 is not a publication; last verified public build remains 0.9.1.

## Integration guarantees

The frontend uses only server-authorized membership and state, with revision checks and a unique command ID per write. It never stores live transactions or receipt codes in localStorage. Requests, providers, reservations, missions, actual stock counts, invitations and pledges are real participant records when deployed to the authenticated workspace. Reports use server-calculated amounts. Incoming data remains empty until genuine participants populate it. Pledges are not payments. Coordinator approval is not regulatory verification. See `LIVE_NETWORK_API.md`.

## Need Radar

Admin, observer and sponsor see the live server-calculated coverage dashboard. Only admins see operational request and provider-stock alert details. A real stock count must be updated by the provider or admin at least every 24 hours to be eligible for new matching; the UI flags stale/unknown counts instead of guessing. The CSV contains aggregate data, never private beneficiary details.

## v0.9.0 release

The Worker supports email verification and password reset, scoped pending applications, approval notification outbox, assisted intake and coordination center. Verify end-to-end with isolated D1 data and mock mail first. The production verification gate is enabled with a verified transactional sender. The actual provider test was delivered. Initial verified coordinator workspace setup and actual approval-mail workflow verification remain. Local evaluation uses actual account verification logic with captured synthetic mail, not production identity or verified delivery.
