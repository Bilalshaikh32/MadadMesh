# MadadMesh Phase 5 — cleanup audit and implementation proposal

**Base:** reviewed Phase 4 commit `bbbed98d3ac69142a4f59cd887dfb84b0719e25b` ([PR #16](https://github.com/Bilalshaikh32/MadadMesh/pull/16), [successful CI](https://github.com/Bilalshaikh32/MadadMesh/actions/runs/52153841284)). Local analysis branch `audit/phase5-cleanup`, stacked on Phase 4. No production deployment, data, real emails, payments or external AI. No application code changed. All existing automated tests retained.

## Actual reproduction

I ran the documented source entry points from a disposable copy of the committed Phase 4 tree, with a prebuilt React/Worker artifact, sanitized environment, isolated ports and no production credentials. Thus missing dependencies or missing build do not explain the reproduced failures.

| Acceptance check | Observed | Result |
|---|---|---|
| `npm run dev` and `npm start` GET / | HTTP 200, legacy app.js rather than React | Fail (2) |
| Direct /login on both root commands | HTTP 404 | Fail (2) |
| /api/release on both commands | HTTP 404, no Worker build identity | Fail (2) |
| /api/auth/register on both commands, synthetic account | HTTP 404 (expected verified signup 202) | Fail (2) |
| /app.js on both commands | HTTP 200, legacy script served | Fail (2) |
| Documented two-terminal Vite login HTML | HTTP 200, React shell | Pass |
| Vite API proxy /api/release and /api/auth/session | HTTP 404, no release and no ready account service | Fail (2) |
| Legal multiline import in disposable copy | Source module imports, packaging exits 0, output throws SyntaxError | Fail |
| Root/UI manifests, UI lock, README candidate, changelog | 0.9.2 throughout | Pass |
| Public and private UI footer versions | v0.9.1; candidate v0.9.2 | Fail (2) |

**15 failed checks, 2 passed.** Several are manifestations of the same underlying launcher defect, not 15 independent bugs. Reproduce with `python tests/phase5-cleanup.red.py` after building; the copy uses Git-tracked HEAD, so it cannot touch actual local app data. Existing suite independently rerun: **180 passed, 0 failed, 0 skipped**. Baseline output saved with this report.

### Positive control: existing Phase 4 Windows ZIP

Extracted the delivered Phase 4 archive into a temporary directory and ran its actual `run-local.mjs` on loopback using a new SQLite database. Five checks passed:
- Direct /login returns packaged React HTML (not a browser rendering claim).
- /api/release equals the packaged `dist/release.json`.
- Real Worker synthetic register (202), password login, local-only message capture, verify, fresh verified login and authenticated session.
- Exactly one synthetic account in the isolated SQLite database.
- Legacy /app.js, /live-app.js, /engine.js and /intake-number-words.js return 404.

This confirms the distinction: the delivered prebuilt ZIP works at HTTP/API level, but normal source launch is broken. The Phase 4 browser CI used a separate HTTPS test fixture; it did not certify npm start. Windows CMD execution, native phone QR and actual printing were not performed in this audit.

## Finding 12 — normal local source launch does not run the verified application

**Severity:** P1 for development and pilot evaluation; no evidence of a new production bug.

Evidence: [package.json](https://github.com/Bilalshaikh32/MadadMesh/blob/bbbed98/package.json#L6-L11) assigns both scripts to legacy `server.js`. [server.js](https://github.com/Bilalshaikh32/MadadMesh/blob/bbbed98/server.js) has a static allowlist for the sandbox and a narrow Node API, but no auth or release routing, and an explicitly local identity simulation under MADADMESH_DEV_LIVE. [ui/vite.config.ts](https://github.com/Bilalshaikh32/MadadMesh/blob/bbbed98/ui/vite.config.ts) proxies to that server. [tests/run-browser-regression.sh](https://github.com/Bilalshaikh32/MadadMesh/blob/bbbed98/tests/run-browser-regression.sh) starts a different compiled-Worker fixture. The published Worker already serves React and handles auth.

**Correction:** adopt the verified ZIP launcher concept as one tracked, maintained local-only entry point for both source and prebuilt archive. Use isolated persistent SQLite D1-compatible bindings (or local workerd/D1 where appropriate), apply only additive migrations once, enable verified email and normalized storage for new local workspaces, and use local random secrets plus local captured mail. No default demo identities, inherited live credentials, real outbound calls, public bind, or production database. Preserve existing local runner data/config if explicitly used; never silently import old JSON records or change account IDs. Set clear localhost/port, explicit local-only label and startup instructions. Use `npm run dev` for a source build and real Worker, `npm start` for a prepared build (or documented build-on-missing), and optional Vite development with only the real API proxy and working same-origin semantics. Vite HMR is useful but not a substitute for verifying the packaged Worker. Distinguish local SQLite adapter from actual Cloudflare D1; retain workerd emulator tests.

**Tests:** clean install/build and both normal launch commands; root React, direct/reload /login browser UI, /api/release exact fingerprint, verified-email signup/login via local mailbox (and persisted account after restart), authorized workspace operations, missing/foreign-origin rejection, no legacy scripts, loopback/host validation, no external calls, Vite proxy login, clean Windows-ready archive. Add normal-launch smoke to CI (not a fixture-only substitute). Verify on the local platform; Windows double-click should be tested on Windows before claiming it.

## Finding 13 — legacy frontend retirement must preserve test and domain dependencies

**Severity:** P1 local wrong entry point; P2 maintenance / confusion. Hosted Worker already denies legacy script routes and redirects old page aliases. Do not claim a public security breach from local fixtures.

Dependency map from git-tracked references:
- `index.html` includes `app.js` and `styles.css`. `app.js` imports `engine.js` and `intake.js`, seeds fictional data in browser localStorage. Root `server.js` explicitly exposes those paths.
- `live.html` includes `live-app.js` and `live.css`; the old Live UI uses the legacy API. It is also reachable through root server's allowlist. Neither set is in React UI's import graph. Vite still proxies old routes. `WorkspaceApp.tsx` has an obsolete local-development sandbox link; corresponding i18n text and UI README references must be handled. React's own `ui/index.html` is essential and must NOT be removed.
- `network-engine.js`, `onboarding.js`, and `pilot-safeguards.js` import `ZONES` and/or `distance` from `engine.js`. Extract the existing values, coordinate table, and distance function unchanged to a small domain geography module; adapt imports, verify exact old output, no category/zone expansion or invented road-routing accuracy.
- **Do not delete `engine.js` without preservation:** `tests/core.test.js` (7 tests) and `tests/report.test.js` (2 tests) still exercise its pure simulation behavior. Keep the historical module clearly test-only, or relocate to a test fixture with unchanged assertions. Remove it from the Worker graph after geography extraction; no synthetic seed in production bundle.
- `server.js:createHandler` has tests in `tests/api.test.js` and a historical Phase 3 RED probe. Preserve the old handler as an explicitly test-only compatibility fixture if necessary, retain its assertions for intake/allowlist, and update import targets transparently. Its legacy static tests prove safety of the retired handler, not the actual launch path. Add current Worker launch security tests. `network-store-node.js` is still imported by approval, donation, network, onboarding and pagination tests; **retain** it as historical test support.
- `intake.js`, `intake-number-words.js`, `intake-service.js` are live backend logic. They must not be removed merely because the old scripts used them. `worker-runtime.js` intentionally blocks direct script URLs; keep those deny/redirect tests.

**Correction order:** extract geography, preserve test module/handler, make Worker local launcher pass new tests, update Vite and links/docs, then remove only the six proven retired browser files (`app.js`, root `index.html`, `styles.css`, `live-app.js`, `live.html`, `live.css`) after a second dependency search and tests. Keep historic changelog entries truthful. Preserve redirects /sandbox → / and /live → /login from Worker; delete no migrations or other features. No deletion has been performed during audit.

## Finding 14 — manual regex bundling is not a safe module build

**Severity:** P2 build correctness; current artifact works; normal valid code changes can break it.

Evidence: [build-worker.mjs](https://github.com/Bilalshaikh32/MadadMesh/blob/bbbed98/build-worker.mjs#L14-L20) hardcodes module order, strips only single-line imports, and strips export declarations with regex. This isn't JS module resolution. To reproduce, changed *only the formatting of an existing valid import* in a disposable source copy to span multiple lines. Node imported the original source successfully (exit 0); packager also reported success (exit 0), but importing its output failed (exit 1): **SyntaxError: Identifier 'MAX_INTAKE_BYTES' has already been declared**. No tracked application code was modified. New imports, aliasing, namespace collisions, and dependency initialization order must be dealt with using real module semantics, not manual module list edits.

**Correction:** add explicit pinned esbuild dev dependency (0.28.2 already present in UI dependency tree at baseline; pin and lock direct root dev dependency), root lockfile, and real ESM Worker entry. Use esbuild's dependency graph and scope isolation, browser/Worker-compatible output, no Node-only dependencies or dynamic unresolved imports. Preserve the single self-contained `dist/server/index.js`, existing React-only build precondition, asset allowlist/symlink checks, 2 MB raw asset limit, asset MIME mapping, CSP and blocked legacy routes, `dist/release.json` (same version/buildId schema; deterministic content fingerprint, change after actual code/assets change), and ordered copies of all existing drizzle SQL files. Make build fail atomically for invalid module/artifact; do not deploy a partial or stale build. Verify ESM cycles initialize with real module semantics. Keep standalone migrations operator-controlled; never auto-migrate production.

**Tests:** baseline multiline import passes after replacement, add alias/new dependency and duplicate module-scope names on synthetic fixture; import and execute actual artifact, exact release endpoint and deterministic rebuild fingerprint, changed source/asset changes hash, missing React fails closed, size cap + symlink/security behavior, migration file bytes preserved, no legacy source in bundle. Run current tests plus actual Chromium v1/v2 and normalized D1 emulator.

## Finding 15 — version metadata is consistent, rendered footer is not

**Severity:** P2 release clarity. README development candidate, root/UI manifests, lockfile and latest changelog label **already agree at 0.9.2**. Do not “fix” correct labels or claim that the last verified public version v0.9.1 is a mismatch. Actual visible hardcoded footers are different in [PublicSite.tsx](https://github.com/Bilalshaikh32/MadadMesh/blob/bbbed98/ui/src/public/PublicSite.tsx#L879), [WorkspaceApp.tsx](https://github.com/Bilalshaikh32/MadadMesh/blob/bbbed98/ui/src/WorkspaceApp.tsx#L872), and associated Urdu entries. Both present v0.9.1 even in candidate 0.9.2.

**Correction:** one candidate version source (root manifest, UI manifest/lock and build-time consistency check); inject at build time into both English/Urdu footer templates and Worker release metadata. Keep candidate at 0.9.2 unless owner explicitly requests a new version number. Update README/CHANGELOG with truthful Phase 1–5 development candidate scope, and update stale UI README, preserving separate last verified public v0.9.1. No publishing claim. Historical entries remain historical.

**Tests:** version consistency including both lockfiles, actual React footer English/Urdu in browser equals /api/release version and build metadata, docs candidate versus historical public release distinct.

## Proposed implementation sequence after approval

1. Local-only launcher and local runtime adapter; documented single-command and ZIP workflow; red-to-green launch probes including synthetic verified login, CI ordinary launch smoke.
2. Shared geography extraction, legacy handler/simulation preserved for existing tests, trace references again; retire six obsolete root browser assets and old Vite routes safely.
3. Real esbuild graph packaging (pin dependency and lockfile, preserve fingerprint/asset/migrations, robust packaging regressions).
4. Single source version/Urdu interpolation, documentation and changelog cleanup.
5. Run full 180 existing tests (plus new regressions), source launch and fresh ZIP smoke, React/TS and Worker builds, actual legacy/normalized Chromium workflows and D1 emulator. Report exact outputs and limitations. Create updated runnable ZIP with source+compiled artifacts, no credentials/data/node_modules. Stop for review; PR/CI only with separate approval.

No production deployment or data changes, no rewriting domain logic, no new roles/categories/payments or extra integrations. Physical printer, phone-reachable test origin, native Urdu language review, real cellular tests, provider verification, real pilot, production mail operations and migration rollout remain separate. A successful CI or launch is not a production-readiness certification.

## Reproduction files

- `tests/phase5-cleanup.red.py`: standalone intentionally failing probes; baseline output `MadadMesh-Phase5-Red-Output.txt`.
- `tests/phase5-zip-smoke.py`: tested fresh Phase 4 archive HTTP/API flow; `MadadMesh-Phase5-ZIP-Smoke.txt`.
- `MadadMesh-Phase5-Baseline-Tests.txt`: existing 180-test output.

No production application source changed in this analysis.
