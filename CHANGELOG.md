# Changelog

## 0.7.1 — Public real-only launch

- Public onboarding page and six-role explanations; login and sign-out use hosted ChatGPT identity.
- Exclude the simulated sandbox and developer scripts from the hosted build. Legacy /sandbox redirects to the real workspace; local developer sandbox stays available.
- Public audience does not grant workspace membership. Existing records remain private, role-authorized, and persistent. All live workspace creation starts empty.
- 33 automated tests and hosted security checks. Actual provider onboarding, real-world aid delivery and payment integration remain operational pilot requirements.


## 0.7.0 — Need Radar and stock freshness

- Server-derived category and neighborhood coverage, fresh and unconfirmed unreserved stock, minimum network gap and local-only gap.
- Operational deadline warnings and prioritized human-review queue; admin-only stock reconfirmation details.
- Timestamp actual stock updates, reserve only approved fresh stock, and keep existing commitments intact. Untimestamped records are marked unknown.
- Aggregate-only sponsor/observer Radar and CSV; four new tests verify shortage reconciliation, freshness and role privacy.


## 0.6.0 — React live workspace

- Merge Antigravity editorial redesign into the clearly labeled sandbox.
- Introduce React, TypeScript, Vite, Tailwind, Radix, Lucide, Motion, Recharts, and Sonner in isolated `ui/`.
- Role-filtered workspace UI, provider/rider registration, invitation handling, real stock and aid requests, matching, reservation decisions, delivery verification, sponsor pledges, and live CSV export.
- Preserve D1, API contracts, fallback portal, and empty live records.


All times are Asia/Karachi, 25 Dec 2026 unless otherwise stated. The following entries reflect actual development milestones, not reconstructed Git commits.

## 0.5.1 — Functional live workspace portal (02:40 PKT)
- Authenticated live landing and forms for empty workspaces, invitations, approved providers, actual stock and new request categories.
- Connected role-authorized reservation, rider, sponsor pledge and receipt workflows and live CSV downloads.
- Hosted D1 migration and revision probe passed; local UI creation/stock/request survived reload. No synthetic live data was seeded in hosted DB.
- Existing sandbox moved to /sandbox; hosted legacy root is now /live, and upcoming React output can provide its own root while keeping the /live portal.

## 0.5.0 — Persistent live workspace backend (02:30 PKT)
- Empty real workspace state, signed-in member roles, single-use invitations, coordinator approval, actual stock by essential category, matching and provider fallback.
- Optimistic database revisions and duplicate command detection; explicitly authorized rider pickup, one-time hashed receipt codes with expiry and attempt limits.
- Sponsor commitments recorded as pledges only, never simulated or processed payments; aggregate actual transaction CSV.
- Separate legacy sandbox; React build and Live Workspace API contract ready for integration.
- 28 tests pass, including a full multi-member API workflow and SQLite migration/CAS verification.

## 0.4.0 — Backend stability and report exports (02:00 PKT)
- On the separate backend branch, preserved existing UI/engine contracts and added a 25-test suite.
- Redacts common contact/ID patterns, checks ambiguous or conflicting AI extraction, validates API input, and labels local fallback honestly.
- Added transaction-derived impact report and CSV exports for NGO/CSR/coordination demos.
- Added reusable Worker build from merged frontend and backend source, supporting optimized static assets.
- Private hosted v0.3.2 Gemini re-check passed with source `gemini` and HTTP 200. v0.4 awaits the UI merge and deployment.

## 0.3.2 — Gemini API credential and live testing (01:28 PKT)
- Configured a dedicated free-tier Gemini key as a redacted server secret; no billing was enabled and no key committed.
- Direct Gemini 3.8 Flash `generateContent` returned HTTP 200 with expected synthetic quantity, neighborhood and time.
- Migrated the server adapter to the working `generateContent` method, with structured JSON, low thinking, validation and a 25-second server timeout.
- Added opt-in `npm run test:live` and retained 13 passing automated tests.
- Full hosted Gemini smoke test timed out before HTTP response; local rules fallback remains available and explicitly labeled.

## 0.3.1 — End-to-end QA and status polish (01:07 PKT)
- Verified the complete local browser workflow with 30 packs fulfilled and Rs 180 simulated rider earnings, including invalid delivery code rejection.
- Confirmed the hosted landing page and intake endpoints respond correctly; Gemini remains unconfigured.
- Improved dashboard completion and in-progress status copy and singular mission label.

## 0.3.0 — Smart Intake (00:58 PKT)
- Added multilingual description-to-form autofill with missing-field validation and explicit human confirmation.
- Implemented local fallback and a server-side Gemini structured-output adapter, tested with mocked responses; live API credentials and verification are pending.
- Hardened local server to serve only intended static files and handle the intake endpoint.
- Thirteen automated tests pass.

## 0.2.0 — UI refresh (00:09 PKT)
- Redesigned the coordination dashboard with supply/need network visualization, fulfillment pipeline, KPI cards, and responsive layout.
- Published the second private hosted prototype.
- Six deterministic-engine tests passed again.
- Live browser workflow testing and public demo access are still pending.

## 0.1.0 — Core prototype (23:56 PKT, 24 Dec)
- Implemented local request intake, provider inventory, multi-provider matching, reservation, provider approval/rejection and fallback.
- Added rider mission acceptance, pickup, demonstration confirmation code, and derived impact metrics.
- Added localStorage persistence, demo seed data, role views, and automated tests.
- Delivered source and standalone offline HTML.

## Concept documentation (00:15 PKT)
- Created the visual proposal, workflow infographic, and AI-generated illustrative use-case art.
- Identified initial pilot scope and intended stakeholders with source-grounded research.
- Gemini-powered intake module is planned and not integrated yet.

## 0.8.0 — Public engagement and operational tracking
- Full public guest website with purpose, workflow, participant paths and opt-in aggregate activity. No invented impact or sample organizations.
- Authenticated role applications with a coordinator approval queue; private invitations remain available. Coordinator-created providers are preapproved but sign-in and invitation still bind access.
- Guest contribution intentions split by essential category, delivery fees or operations; optional consented email, bounded admin inbox, no payment processing. No funds are represented as collected.
- Mission-scoped, consented foreground device GPS; role-filtered point and optional street map, provider handoff attestations, pickup and recipient verification timeline. Sponsor sees only own pledge progress; observer sees aggregate oversight.
- Public directory and applicant/donor APIs use durable workspace data and CAS updates. Existing private workspaces stay private until the coordinator enables public registration.

## 0.8.1 — Email/password access
- Public homepage always opens in guest presentation mode. Sign in / Register leads to a separate participant role selector and traditional email/password form. Coordinator panel is accessed separately at /admin.
- Durable account and expiring session records in D1. Salted PBKDF2 with server-only pepper, opaque hashed session tokens, secure HttpOnly cookie, origin checks and bounded login attempts. Existing hosting identities remain supported for authorized existing coordinators.
- No self-granted role: account registration establishes an identity only; existing coordinator application approval remains required. Admin workspace creation requires a private setup code.
- Email addresses are account identifiers, not verified inbox ownership; outbound email verification and password reset require an approved transactional email provider and are not enabled.

## 0.9.0 — Public pilot-readiness release (25 December 2026)
- Exact-main audit and risk register. Additive verification/reset migration, verified coordinator setup claim; real mail transport requires verified sender onboarding.
- Durable post-CAS decision outbox, simple pending page, role-safe application history and canonical navigation.
- Approved hubs, reviewed provider evidence and private contacts, declared batch quality and eligibility, accountless assisted reference and scoped receipt.
- New mission provider handoff requirement, incident/reconciliation, no false restock, quantity-bound partial receipts, outstanding-only redispatch, rescheduling before handoff.
- Capture-based GPS expiry and storage prune/maintenance, narrower provider access, bounded OTP reissues/attempts.
- Real coordination center, selective component split, applicant UX, CI and documentation. Public deployment completed with additive D1 migrations, mandatory email verification and a dedicated restricted Brevo key. Actual provider test email delivered; end-to-end user approval delivery still requires validation. No production beneficiary records were fabricated or removed.


## 0.9.1 — pilot integrity and redesigned interface candidate
- Fixed reproduced double stock debit, unsafe-hub intake, blocked accepted commitments, partial verified impact loss, and residual mission quantity reporting.
- Audited recipient reference renewal/revocation; member entity retirement and history privacy; formatted private ID/phone reference rejection; bounded maintenance including dormant donation/contact data.
- Functional frontend safety fixes: assisted reference race and explicit receipt quantities, pending/error semantics, exact member revocation, queued GPS stop and explicit custody/exception/recovery controls.
- Added isolated regression tests for actual bugs. Keep v0.9.0 public release until separately approved and verified deployment. No new production records, partners, payments, or claims.

- Sprint B: claim coordinator quota atomically with separate account/IP throttles; application pending limits and expiry; transactional notification leases, explicit uncertain-outcome retries, role approval independent of mail backlog, and valid verification/reset tokens after ambiguous delivery.
- Idempotent unpaid contribution submissions, retry-safe network selection, minimized AI evidence and durable paid-adapter limits; role/route and stale-form safeguards.
- Rider availability, pre-custody decline/reassignment without releasing accepted reservations or pledges, historical custody correction, enforced future pickup schedule.
- Antigravity redesigned public and all role interfaces integrated with actual backend contracts; local optimized illustrative imagery, accessible mobile drawer, no third-party fonts, CSP, strict browser POST origins and React-only hosted packaging.
- Local verification: 127 automated tests; TypeScript/Vite production build; Worker assembly & syntax; isolated browser guest contribution, actual account login, coordinator inbox, Radar, missions and pilot controls. No production data was modified during development.
- Still required before broad rollout: independent field verification and incident response, scheduler/maintenance secret and backups, admin MFA/recovery and stronger account enumeration defenses, load/pagination work, wider accessibility and automated browser coverage. Pledges are not payments.

## 0.9.2 (development candidate; not published)

- Configurable provider/rider offer response windows, protected timeout recovery and coordinator action queue. Legacy offers are reviewed manually.
- Bounded CAS maintenance includes SLA recovery; native Worker scheduled handler added. Production scheduling and backup policy still require verified configuration.
- Public read-only release fingerprint for comparing deployed Worker with a tested build artifact.
- Last verified published build: CodeStorm demo (package 0.9.1, hosting version 15; GitHub main merge 6bd28863de51). PR #11 was titled 0.9.2, but that title was not a build version.
- Verified signup responses do not enumerate accounts; mandatory coordinator TOTP MFA, encrypted factors, single-use recovery codes, replay protection, scoped 30-minute proof, no password-reset bypass, secure replacement.
- CI adds isolated HTTPS browser workflow and donation retry regression; local compiled-Worker API workflow and regression tests verify actual synthetic database state. Browser execution requires available Chromium.
- Visibility-aware 3D frame scheduling, immutable keyset directory pages, bounded client traversal, aggregate maintenance heartbeat, simulated concurrency and SQLite restore tests.
- Coordinator-only controlled-pilot operational signals and blank real-world pilot checklist. No partner, actual field delivery or payment assertion. See docs/security-rollout.md and docs/controlled-field-pilot.md.

### 0.9.2 audit hardening candidate (Phases 1–5; not published)

- Phase 1: coordinator approval before stock reservation, configurable per-recipient caps, reservation expiry, email+IP login throttling, no spoofed platform header fallback, fail-closed limiter configuration.
- Phase 2: additive normalized D1 schema, per-record concurrency, separate GPS, active quotas, archive/pagination, staged migration and rollback safeguards.
- Phase 3: local default intake with Urdu/Roman Urdu number words; optional restricted, reviewed and explicitly opted-in minimized Gemini suggestion for eligible MFA coordinators. No raw beneficiary text or automatic allocation.
- Phase 4: Urdu/RTL, private printed assisted QR, lost-response command reconciliation and route/mobile performance.
- Phase 5: normal local launcher runs packaged React + real Worker against isolated local SQLite and captured email; six obsolete browser assets retired, shared geography separated without changing values; real esbuild module graph, locked root dependency, release fingerprint and migration packaging retained; UI footer derives from candidate version. Existing local data and historical tests preserved. No production changes.

### 0.9.2 isolated-staging stabilization candidate (not published)
- Fix actual workerd D1 compound SELECT maintenance failure with bounded fair candidate queries; correct donor cleanup count.
- Add guarded operator-only forward recovery from normalized emergency freeze, with additive migration 0008, exact reviewed manifest and generation fencing. Keep existing identities, custody, stock and durable receipts.
- Add actual-workerd regression tests to CI for maintenance, frozen backup/recovery and fairness. Hosted backup/restore, scheduler, staging and production deployment still require separate authorization and verification.
