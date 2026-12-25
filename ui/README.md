# MadadMesh React Live UI

React, TypeScript and Vite frontend. Design tokens are based on the Antigravity editorial navy/teal redesign (retained in the local developer `/sandbox`), with Tailwind CSS, Radix dialogs/tabs, Lucide, Motion, lazy-loaded Recharts, and Sonner.

## Run locally

Install: `npm ci --prefix ui`. Run the backend from the repository root (use a temporary local pepper and isolated records only):

```sh
MADADMESH_DEV_LIVE=1 NETWORK_CODE_PEPPER=local-development-only-not-production npm run dev
```

In a second terminal, `npm --prefix ui run dev` and open the Vite URL (port 5174). It proxies `/api` to Node port 5173. In Windows PowerShell, set the two environment variables with `$env:MADADMESH_DEV_LIVE="1"` and `$env:NETWORK_CODE_PEPPER="local-development-only-not-production"` before running Node. Local identity is explicitly marked isolated development. Never copy `.data/` into a production deployment.

`npm --prefix ui run build` runs the TypeScript check and produces `ui/dist`. `npm test` verifies core/backend and `npm run build:worker` packages the React build with the original server and D1 migration. Hosted `/` is the public guest website; `/login` opens participant authentication, `/portal` requires a participant account and `/admin` is a separate coordinator entrance. Hosted `/live` and `/sandbox` redirect to the guest root. v0.9.0 is deployed with mandatory verified-email mode. Synthetic browser-only data are available only in local Node development.

## Integration guarantees

The frontend uses only server-authorized membership and state, with revision checks and a unique command ID per write. It never stores live transactions or receipt codes in localStorage. Requests, providers, reservations, missions, actual stock counts, invitations and pledges are real participant records when deployed to the authenticated workspace. Reports use server-calculated amounts. Incoming data remains empty until genuine participants populate it. Pledges are not payments. Coordinator approval is not regulatory verification. See `LIVE_NETWORK_API.md`.

## Need Radar

Admin, observer and sponsor see the live server-calculated coverage dashboard. Only admins see operational request and provider-stock alert details. A real stock count must be updated by the provider or admin at least every 24 hours to be eligible for new matching; the UI flags stale/unknown counts instead of guessing. The CSV contains aggregate data, never private beneficiary details.

## v0.9.0 release

The Worker supports email verification and password reset, scoped pending applications, approval notification outbox, assisted intake and coordination center. Verify end-to-end with isolated D1 data and mock mail first. The production verification gate is enabled with a verified transactional sender. The actual provider test was delivered. Initial verified coordinator workspace setup and actual approval-mail workflow verification remain. Local Node simulated identity is not proof of authentication.
