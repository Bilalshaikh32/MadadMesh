# Start MadadMesh locally

**Candidate v0.9.2, Phases 1–5.** Private local evaluation only. Do not enter real email, beneficiary data, GPS or passwords used elsewhere. The public site has not been updated to this candidate.

## One-click Windows ZIP (prebuilt)

1. Install Node.js 22.13 or newer.
2. Extract the entire ZIP to a writable folder.
3. Double-click START-MADADMESH.cmd. Leave the terminal open. Once it starts, open http://localhost:6287 if the browser does not open automatically.
4. Open http://localhost:6287/login to register a **synthetic** local email (e.g. citizen@example.test), sign in, and check http://localhost:6287/__local/inbox for the captured verification message. Open its link, verify, and sign in again.
5. For coordinator operations use http://localhost:6287/admin, verified local account, authenticator MFA and the private **local** setup code printed in the terminal. Review each role/application through the real workflow. Do not treat the local records as actual deliveries or proof of field work.

No npm install is needed for a prepared ZIP. From Linux/macOS use `node run-local.mjs` in the extracted folder. Ctrl+C stops the local server.

## From Git source (or source checkout with dependencies)

```sh
npm ci
npm ci --prefix ui
npm run dev
```
The dev command builds React and Worker, then serves the actual application. `npm start` runs the prepared build. Run `npm run build` to rebuild. Optional Vite UI hot reload: `npm --prefix ui run dev` in second terminal at http://localhost:5174 while Worker runs on 6287. Use **localhost**, not a public IP. Default local data lives in .local-run; preserve the database and matching local configuration together, keep them private, and take backups before any local migration. Never copy production secrets or database to this launcher. Set MADADMESH_LOCAL_PORT for another local port and MADADMESH_LOCAL_DATA for an explicitly isolated directory; for Vite set MADADMESH_VITE_BACKEND_PORT to the matching port.

## Limits

Actual app logic, SQLite persisted locally, normalized mode for new local workspaces. The adapter is not the hosted D1 service. Email is captured in memory; external requests and payments are not enabled. A local QR encodes localhost and is not reachable from a separate phone without an authorized isolated test origin. Do not expose this local server. Production rollout, real provider verification, physical delivery, payments, and field validation are separate gates.
