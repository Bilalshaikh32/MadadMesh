# MadadMesh Phase 5 — final cleanup implementation

**Candidate:** v0.9.2; branch `audit/phase5-cleanup`, based on Phase 4 PR #16 / `bbbed98`. This is a local review candidate for Phases 1–5, not an online deployment. No production records, account IDs, secrets, external AI requests, emails, payments or hosted resources changed. No existing regression was deleted or weakened.

## What changed and why

### Real local application

- `npm ci`, `npm ci --prefix ui`, `npm run dev` now build optimized React then the actual Worker and launch it on **http://localhost:6287**. `npm start` uses prepared artifacts; clear error if they are missing. The same `run-local.mjs` is used by the prebuilt ZIP and normal source launcher (`server.js`).
- Local adapter in `local/sqlite-binding.mjs` provides isolated SQLite persistence with additive ordered SQL migrations, atomic batches and new normalized workspaces. Existing local configuration/SQLite data are reused; refuse to generate new secrets over an existing DB whose configuration is missing. Never migrate the legacy JSON sandbox silently. No remote D1 binding or production configuration is read. Actual production D1 remains separate and tested in workerd.
- Verified email signup/login, coordinator MFA and per-role authorization are the real Worker rules. Mail is captured in a private local-only inbox and synthetic provider response; no Brevo network request. Account IDs persist across restarts. Host/loopback and strict same-origin rules enforced; legacy identity headers removed from local transport. Windows launcher opens only after server listens (Windows execution remains unverified here).
- Optional Vite HMR only proxies /api to real local Worker. Only exact same-origin local requests map Origin to backend; missing and foreign origins still fail 403. Legacy route proxy removed. Vite file deny rules protect standard local state files.
- Additional issue found during verified source launch: inherited NODE_ENV=development caused Vite's build to embed debug React (entry ~438 KB and Worker >2 MB static limit). `ui/scripts/build.mjs` forces optimized production build cross-platform even from development shells. Reproduced, then verified green with NODE_ENV=development. No weakening of the size cap.

### Legacy browser assets retired, tests and domain retained

- Removed exactly six obsolete browser files after detaching imports and identifying their consumers: root `app.js`, `index.html`, `styles.css`, `live-app.js`, `live.html`, `live.css`. **Kept** `ui/index.html`, local/real code, all SQL migrations, prior tests, and historical commit history. Worker preserves existing /sandbox → / and /live → /login redirects and blocks script URLs.
- `geography.js` contains unchanged ZONES, coordinates and distance; live network, onboarding and pilot safeguards import this shared domain module without the historical simulation. `engine.js` remains a regression-only module, reexporting unchanged geography; tests/core and tests/report still run. `network-store-node.js` remains for existing tests. The previous Node handler is now `tests/fixtures/legacy-node-handler.js`, not a launchable server; test imports changed only to retain their exact assertions. Removed obsolete workspace sandbox link. No synthetic seed in the Worker bundle.

### Real bundler and release metadata

- `build-worker.mjs` uses directly pinned esbuild 0.28.2, root lockfile, true ESM resolution and isolated module scopes, no regex import stripping or manual module order. Legal multiline import, aliases, new dependency modules and same-named private values pass. The Worker remains a standalone ESM artifact.
- Preserved React-only build prerequisite, same asset types/routes and CSP protections, sorted paths, raw 2,000,000-byte cap, symlink skipping, exact existing ordered migration bytes, release endpoint format. Content fingerprint includes deterministic emitted code/assets and ordered migrations. Stage replacement publishes only a complete build; prior complete artifact preserved on failure.
- Root/UI manifests and both lockfiles agree at 0.9.2. Public and private English/Urdu footer use the actual manifest version (verified against Worker endpoint). README and CHANGELOG accurately label development candidate and last verified published v0.9.1, not a claim of deployment.

## Actual test evidence

| Check | Observed |
|---|---|
| Root suite | **182/182 passed; 0 failed, 0 skipped, 0 cancelled** (all previous 180 + 2 geography/bundler regressions) |
| Previous Phase 5 red checks | **20/20 pass, 0 failures** (15 reproduced failures + 2 previous passes + 3 extra proxy checks) |
| Build from development shell | optimized React / Worker build succeeds, artifact under cap |
| Separate clean npm ci + UI npm ci and build | success; exact identical fingerprint to normal build |
| TypeScript / Vite, Worker bundling, Node syntax | pass; 26 static files, 1,807,194 raw bytes |
| Normal source launcher, actual Chromium | direct/reloaded login, public EN/Urdu version, actual synthetic signup/sign-in/verification UI, session, denied unsafe Host/Origin/legacy paths, original account ID on restart all passed |
| Existing actual Chromium workflow v1/v2 | passed signup/MFA, stock, approval, reservation, rider handoff, recipient verification, donation retry; normalized mocked restricted Gemini review verified |
| Phase 4 actual Chromium v1/v2 | zero failures, QR independent decode, no duplicate after lost response, Urdu/RTL six roles in normalized, private footer EN/Urdu matches release |
| Mobile guest budget | initial entry 228,517 bytes; initial guest total 280,435 bytes across five chunks, 3D not loaded initially |
| Actual local workerd D1 | additive schema applied; 20/20 independent writes, atomic abort and migration staging/cutover/pre-write rollback passed |
| Fresh extracted prebuilt ZIP (no npm installation) | 5/5 HTTP/API checks pass, then independent actual Chromium signup/verification/sign-in and account persistence on restart pass |
| Version/fingerprint | 0.9.2 / `ffc4bf1b15205e6fd75298a75ca8ac57fa0c91d2a7acd8072ea10b7cd92b849a` |

The original baseline 15 failures were captured before implementing. New tests `phase5-bundler.test.js`, `phase5-local-browser.py`, source-launch and ZIP-smoke scripts exercise the actual packaged artifact, not just a fixture. Existing CI adds root npm ci, ordinary-launch probes and actual local Chromium to existing steps. GitHub CI has not yet run for Phase 5; no push or PR authorization yet. Actual SQLite adapter is not proof of hosted D1 performance; emulator tests separate. Real Windows CMD execution and real phone/printer, editorial Urdu and cellular testing remain unverified.

## Release and real-world readiness

The requested five engineering audit phases are implemented locally. This is not “production certified”: PRs #13–#16 are approved/open, not merged or deployed; Phase 5 is local until separate approval. Before any release: review stacked PRs, CI on Phase 5, independently plan schema activation and rollback, backup validation and maintenance schedule, supervised field pilot and training, actual provider/partner verification and physical stock/delivery controls, real email operations, privacy/retention and incident process, realistic device/connectivity checks. Unknown retry outcomes remain conservative and require coordinator-assisted review. Pledges are not received money and GPS/receipt confirmation is not independent physical verification.
