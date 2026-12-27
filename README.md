# MadadMesh — Help, connected.

**Last verified public build:** v0.9.1 (CodeStorm demo, PR #11; GitHub merge commit `6bd28863de51`, hosting version 15) at [MadadMesh](https://madadmesh-codestorm.distinctferret64.chatgpt.site). The release is a controlled-pilot prototype, not a production certification. No real partners, aid delivery, paid donations or certified provider claims are implied.

**Development candidate:** v0.9.2. A merge or manifest label alone does not verify deployment. Compare the candidate build fingerprint in `dist/release.json` with `GET /api/release` after an authorized deployment. See [operational SLA and retention runbook](docs/operational-sla.md), [security rollout](docs/security-rollout.md), and [controlled field pilot](docs/controlled-field-pilot.md).

CodeStorm Karachi 2026 · Khidmat Track. MadadMesh coordinates essential aid across multiple providers, available inventory, community need, delivery capacity and recipient confirmation. It is not a listing-only donation platform.

[Project idea](PROJECT_IDEA.md) · [Development log](CHANGELOG.md) · [Live API](LIVE_NETWORK_API.md) · [Proposal PDF](docs/proposal.pdf)

## Existing core
- React + TypeScript + Vite public website, participant and separate coordinator portals.
- Six server-authorized roles: administrator, citizen, provider, rider, sponsor, observer.
- Deterministic multi-provider matching, reservation accounting and automatic fallback on provider decline. 24-hour stock confirmation and D1 compare-and-swap protecting concurrent transactions.
- Coordinator-controlled participant applications, hashed one-time invitations, email/password sessions, guest contribution intentions and unpaid sponsor commitments.
- Rider mission progress, recipient OTP, role-scoped device GPS and aggregate Need Radar. GPS is device-reported, not physical proof.
- Local-first Urdu/Roman Urdu/English intake, including reviewed number words; optional restricted Gemini only for eligible adult professional coordinators with verified MFA, explicit minimized-preview consent and operator privacy gates. AI never decides aid eligibility or allocation.

## v0.9.0 release (25 December 2026)
Implemented, tested locally and deployed publicly. 78/78 automated tests and React/Worker builds passed. A dedicated restricted transactional email credential was securely configured; the real provider test was recorded as Delivered. New administrator registration and actual application approval delivery still require owner workflow verification.
- Verified-email and password-recovery links with hashed single-use tokens, atomic consumption and session revocation. Mandatory verified-email mode is enabled on the public release; new coordinator setup is required. Existing native-account IDs are preserved. Admin setup can be claimed by one verified identity; legacy sign-in is not proof of email possession.
- Application pending status page and committed-decision mail outbox. Only verified recipient accounts receive a decision notification; provider acceptance is not proof of inbox delivery. A verified transactional sender is configured; the actual test email was delivered.
- Opt-in strict pilot mode for existing workspaces; newly created workspaces in verified rollout use strict mode. Registered approved public facilities, coordinator-reviewed provider identity evidence (not external certification), private contact/reference fields, one active stock batch per provider/category with declared expiry/condition/source and actual safe quantity. No fabricated approval or multi-lot genealogy.
- Assisted intake with a private printed bearer reference. A recipient may activate, track and confirm receipt without an email account using a community-centre/shared device. Reference possession is not independent identity certification; actual staff hand it over privately.
- Newly dispatched missions require every allocated provider's real handoff confirmation. Before-handoff rescheduling, cancellation safeguards, incidents, exact returned/lost reconciliation with provider confirmation and physical recount (no automatic restoration), partial quantity-bound receipts; residual remains outstanding until reconciled, then only outstanding units rematch.
- Capture-time GPS visibility expiry and next-write pruning, narrower provider visibility; protected bounded maintenance endpoint purges dormant expired points when invoked. Production maintenance scheduling and backup retention still require configuration.
- Admin coordination center shows real request, allocation/provider, rider and receipt stages, audit and live shortages. GitHub CI is configured for pull requests and main pushes.

## v0.9.1 pilot integrity and redesigned interface (published CodeStorm demo)
- Record actual provider custody and deduct the per-allocation stock exactly once; aggregate rider pickup does not repeat the debit. Actual post-handoff counts and unsafe transfer discrepancies are retained for incident review.
- Record truthful shortages, release blocked uncollected commitments with explicit no-handoff confirmation, allow immediate hub suspension, and reassign pre-custody requests without erasing the original record. Coordinator alone oversees active mission reassignment/release.
- Preserve verified partial deliveries after cancelling outstanding demand; separate effective requested, original requested, cancelled outstanding, reported free and fresh safe allocatable units. Display actual residual mission quantities. Historical partial pledge amounts require review, not payment.
- Recovery for accountless recipients requires a separately authorized independent in-person attestation and coordinator-confirmed bearer renewal; revoke old reference and outstanding code. This remains participant attestation, not independently certified identity.
- Retire old provider/rider entities on member revocation; never transfer prior operational history or approval to replacement representative. Expanded token-gated bounded retention endpoint removes expired GPS and contribution-intent/contact records from dormant workspaces; deployment scheduler and backup policy still required.
- Improved assisted form, pending state, member-revocation decision and location stop behavior. Addressed Sprint A and priority Sprint B controls; no production data changed during development.

- Durable decision notifications with uncertain outcomes and explicit safe retries; application expiry/capacity; atomic coordinator claim quota and setup throttles.
- Idempotent contribution intentions (not payments); evidence-only AI intake with quota and approved role membership; rider availability, pre-custody decline/reassignment and enforced pickup schedules.
- Antigravity public and role UX redesign integrated with safety contracts, optimized illustrative imagery, CSP and private browser-origin controls. See CHANGELOG for verification and remaining real-world readiness gates.

## Architecture
- network-engine.js, pilot-safeguards.js, mission-safety.js, partial-delivery.js, tracking.js: domain rules.
- network-api.js, network-store-d1.js, network-store-node.js: authenticated API, workspace JSON CAS, persistence.
- app-auth.js, mail-service.js, approval-outbox.js, onboarding.js, donations.js: account lifecycle, notification transport/outbox, enrollment and unpaid intentions.
- ui/src/: role-specific operations, public experience, authentication, safeguards, pending page, coordination center and tracking.
- worker-runtime.js, build-worker.mjs, drizzle/: real esbuild Worker module graph, React assets and ordered additive migrations. geography.js is shared domain geography. Historical simulation engine and Node handler are regression-only. server.js/run-local.mjs launch the packaged Worker with private local SQLite and captured email. Hosted /sandbox redirects to guest site. No production role switching or prefabricated impact.

## Run and verify
Use Node.js **22.13+** (a supported current LTS is recommended).
```sh
npm ci
npm ci --prefix ui
npm run dev
```
Open **http://localhost:6287**. This builds React and the actual Worker, then launches an isolated local database. For a prepared build, `npm start` or `node run-local.mjs` starts without rebuilding; the prepared ZIP contains all required compiled files. See [local setup](START-HERE.md) and [UI development](ui/README.md).

Local signup uses real Worker account and verification rules but captures email at `http://localhost:6287/__local/inbox`. No external service, production records, keys or fabricated data. The coordinator setup code is printed only in the local terminal. Use synthetic accounts only. Keep `.local-run/` private and preserve the matching configuration with the database; do not copy into production. Optional Vite HMR proxies only API requests to the local Worker.

Verification: `npm test`, `npm run build`, `node --check dist/server/index.js`, `python tests/phase5-cleanup.red.py` (requires Git checkout), and `python tests/phase5-local-browser.py` (requires Playwright Chromium). Existing isolated browser/D1 tests remain in CI.

The hosted build uses existing Sites/Cloudflare D1 binding DB. Apply ordered migrations; never edit applied migrations. Publish only after tests and explicit owner authorization. Existing records are preserved; no automatic legacy identity linking.

### Runtime configuration (server-only, never in source)
- APP_AUTH_PEPPER: random auth secret; changing it invalidates password compatibility.
- NETWORK_ADMIN_SETUP: private coordinator enrollment code, not participant password. Verified-mode setup claim is single-account.
- NETWORK_CODE_PEPPER: random OTP hashing secret.
- APP_AUTH_PUBLIC_ORIGIN: exact HTTPS public site origin.
- BREVO_API_KEY / BREVO_FROM_EMAIL / optional BREVO_FROM_NAME: verified transactional sender; use a verified sender and validate delivery.
- APP_AUTH_REQUIRE_VERIFIED=1: enabled on the hosted release; use verified account setup and do not lock out existing operators during future migrations. Never infer legacy identity from email equality.
- NETWORK_MAINTENANCE_TOKEN: private maintenance authorization; schedule bounded purge, verify backups/retention.
- Local extraction is default. Optional server-only restricted Gemini requires separately verified paid-project and permitted adult professional-use/terms attestations, exact allowlisted coordinator IDs, current verified MFA, and preview consent. Keep gates off until reviewed; do not send sensitive beneficiary details. See .env.example.

## Real-world limitations
**Status:** publicly deployed software prototype toward a controlled field pilot, not production-certified. Actual adoption needs reviewed partner network and physical inventory, approved hub agreements, data minimization/retention review, end-to-end real approval-mail workflow checks, field GPS and accessibility checks, exception/recovery drills, and security review. The batch model deliberately permits one active lot per item/provider; multi-lot allocation and food-quality certification remain future work. Distance is neighborhood approximation, not road routing or traffic ETA. No background GPS. Receipt OTP proves participant confirmation, not external physical audit. No funds processed, and pledges/quotes are not earnings. Payment/payout integration only after registered organization and compliance preparation.

## Research and AI disclosure
- WFP/FAO [Pakistan food insecurity report](https://www.wfp.org/news/food-insecurity-remains-major-concern-pakistan-fao-and-wfp-warn) (rural national estimate, not a Karachi statistic).
- [Rizq Bachao](https://rizq.org/our-work/food-access-and-nutrition/rizq-bachao/), [Saylani Mobile Dastarkhwan](https://saylaniwelfare.com/services/food/mobile-dastarkhwan) examples of existing work, not claimed partnerships.
- AI assisted ideation, research, copy, concept illustration and coding during the event; disclose in judging materials.
