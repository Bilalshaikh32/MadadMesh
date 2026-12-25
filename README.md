# MadadMesh — Help, connected.

**Current public release:** v0.8.1 at [MadadMesh](https://madadmesh-codestorm.distinctferret64.chatgpt.site). **v0.9.0 is a pilot-readiness candidate, not deployed.** No real partners, aid delivery, paid donations or certified provider claims are implied.

CodeStorm Karachi 2026 · Khidmat Track. MadadMesh coordinates essential aid across multiple providers, available inventory, community need, delivery capacity and recipient confirmation. It is not a listing-only donation platform.

[Project idea](PROJECT_IDEA.md) · [Development log](CHANGELOG.md) · [Live API](LIVE_NETWORK_API.md) · [Proposal PDF](docs/proposal.pdf)

## Existing core
- React + TypeScript + Vite public website, participant and separate coordinator portals.
- Six server-authorized roles: administrator, citizen, provider, rider, sponsor, observer.
- Deterministic multi-provider matching, reservation accounting and automatic fallback on provider decline. 24-hour stock confirmation and D1 compare-and-swap protecting concurrent transactions.
- Coordinator-controlled participant applications, hashed one-time invitations, email/password sessions, guest contribution intentions and unpaid sponsor commitments.
- Rider mission progress, recipient OTP, role-scoped device GPS and aggregate Need Radar. GPS is device-reported, not physical proof.
- Gemini or labeled local rule extraction of reviewed Urdu/Roman Urdu/English input; AI does not decide aid eligibility or allocation.

## Local v0.9.0 candidate
Implemented and locally tested; production rollout requires verified email configuration:
- Verified-email and password-recovery links with hashed single-use tokens, atomic consumption and session revocation. Mandatory verification is rollout-gated: production requires a verified transactional sender and a verified coordinator account transition. Admin setup can be claimed by one verified identity; legacy sign-in is not proof of email possession.
- Application pending status page and committed-decision mail outbox. Only verified recipient accounts receive a decision notification; provider acceptance is not proof of inbox delivery. No real mail provider is configured yet.
- Opt-in strict pilot mode for existing workspaces; newly created workspaces in verified rollout use strict mode. Registered approved public facilities, coordinator-reviewed provider identity evidence (not external certification), private contact/reference fields, one active stock batch per provider/category with declared expiry/condition/source and actual safe quantity. No fabricated approval or multi-lot genealogy.
- Assisted intake with a private printed bearer reference. A recipient may activate, track and confirm receipt without an email account using a community-centre/shared device. Reference possession is not independent identity certification; actual staff hand it over privately.
- Newly dispatched missions require every allocated provider's real handoff confirmation. Before-handoff rescheduling, cancellation safeguards, incidents, exact returned/lost reconciliation with provider confirmation and physical recount (no automatic restoration), partial quantity-bound receipts; residual remains outstanding until reconciled, then only outstanding units rematch.
- Capture-time GPS visibility expiry and next-write pruning, narrower provider visibility; protected bounded maintenance endpoint purges dormant expired points when invoked. Production maintenance scheduling and backup retention still require configuration.
- Admin coordination center shows real request, allocation/provider, rider and receipt stages, audit and live shortages. CI prepared, not yet run on GitHub.

## Architecture
- network-engine.js, pilot-safeguards.js, mission-safety.js, partial-delivery.js, tracking.js: domain rules.
- network-api.js, network-store-d1.js, network-store-node.js: authenticated API, workspace JSON CAS, persistence.
- app-auth.js, mail-service.js, approval-outbox.js, onboarding.js, donations.js: account lifecycle, notification transport/outbox, enrollment and unpaid intentions.
- ui/src/: role-specific operations, public experience, authentication, safeguards, pending page, coordination center and tracking.
- worker-runtime.js, build-worker.mjs, drizzle/: Worker build and ordered additive migrations. engine.js/app.js/server.js preserve local developer sandbox; hosted /sandbox redirects to guest site. No production role switching or prefabricated impact.

## Run and verify
Use Node 22 (Vite 7 requires compatible Node).
- npm ci --prefix ui
- npm test
- npm --prefix ui run build
- npm run build:worker
- node --check dist/server/index.js

Local Node sandbox: npm start then localhost:5173. For local legacy Live Workspace, follow [UI instructions](ui/README.md). Hosted Worker is the real email/D1 runtime; local identity simulation is not authentication.

The hosted build uses existing Sites/Cloudflare D1 binding DB. Apply ordered migrations; never edit applied migrations. Publish only after tests and verified email/coordinator transition. Do not force-push or merge obsolete PR #5.

### Runtime configuration (server-only, never in source)
- APP_AUTH_PEPPER: random auth secret; changing it invalidates password compatibility.
- NETWORK_ADMIN_SETUP: private coordinator enrollment code, not participant password. Verified-mode setup claim is single-account.
- NETWORK_CODE_PEPPER: random OTP hashing secret.
- APP_AUTH_PUBLIC_ORIGIN: exact HTTPS public site origin.
- BREVO_API_KEY / BREVO_FROM_EMAIL / optional BREVO_FROM_NAME: verified transactional sender; external setup and actual inbox test required.
- APP_AUTH_REQUIRE_VERIFIED=1: activate only after sender and coordinator transition tested. Never infer legacy identity from email equality.
- NETWORK_MAINTENANCE_TOKEN: private maintenance authorization; schedule bounded purge, verify backups/retention.
- Optional GEMINI_API_KEY / GEMINI_MODEL: server extraction; omit for local fallback. Do not use sensitive beneficiary details.

## Real-world limitations
**Status:** software demonstration with a locally tested candidate toward a controlled field pilot, not production-certified. Actual adoption needs reviewed partner network and physical inventory, approved hub agreements, data minimization/retention review, verified mail, field GPS and accessibility checks, exception/recovery drills, and security review. The batch model deliberately permits one active lot per item/provider; multi-lot allocation and food-quality certification remain future work. Distance is neighborhood approximation, not road routing or traffic ETA. No background GPS. Receipt OTP proves participant confirmation, not external physical audit. No funds processed, and pledges/quotes are not earnings. Payment/payout integration only after registered organization and compliance preparation.

## Research and AI disclosure
- WFP/FAO [Pakistan food insecurity report](https://www.wfp.org/news/food-insecurity-remains-major-concern-pakistan-fao-and-wfp-warn) (rural national estimate, not a Karachi statistic).
- [Rizq Bachao](https://rizq.org/our-work/food-access-and-nutrition/rizq-bachao/), [Saylani Mobile Dastarkhwan](https://saylaniwelfare.com/services/food/mobile-dastarkhwan) examples of existing work, not claimed partnerships.
- AI assisted ideation, research, copy, concept illustration and coding during the event; disclose in judging materials.
