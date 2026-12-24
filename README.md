# MadadMesh — Help, connected.

**v0.8.1 — Public guest website, email/password accounts, role approval and consented GPS tracking.** The Antigravity design is integrated with a React + TypeScript + Vite frontend, authenticated live network API, and D1 persistence. See [React setup](ui/README.md) and [Live API contract](LIVE_NETWORK_API.md). The synthetic sandbox is available only in local development; the hosted app has no synthetic data or demo identities.

> CodeStorm Karachi 2026 · Khidmat Track · Hackathon prototype

**One request. The right resources. Proof of delivery.**

![Project concept](docs/concept.png)

[Project idea and research](PROJECT_IDEA.md) · [Visual proposal PDF](docs/proposal.pdf) · [Development log](CHANGELOG.md)

## Current development status

- [x] Project concept, competition track and initial pilot scope
- [x] Four role-based views: citizen, provider, rider, coordination dashboard
- [x] Quantity-aware matching and automatic fallback on declined reservations
- [x] Sponsored delivery mission flow and demo confirmation
- [x] Dynamic dashboard, network schematic and activity ledger
- [x] 49 automated tests passing (including persistent live API, authorization and database CAS)
- [x] Private hosted prototype and UI refresh
- [x] Smart Intake UI, local multilingual rules, validation and Gemini server adapter (mock-tested)
- [x] Local browser end-to-end test: request, fallback, pickup, invalid/valid delivery verification and updated impact totals
- [x] Private hosted HTTP smoke tests: home page, intake status, valid and invalid input
- [x] Dedicated free-tier Gemini key configured as hosted server secret
- [x] Direct Gemini 3.8 Flash API request returned HTTP 200 and the expected structured fields
- [x] Private hosted v0.3.2 Gemini smoke re-check passed (HTTP 200, 30 packs, Lyari, 04:30)
- [x] Backend v0.4: API hardening, privacy checks, reporting and reproducible worker build (branch tests)
- [x] v0.5 live network backend: empty workspaces, roles/invitations, durable database adapter, actual stock, receipt verification, sponsor pledges, real aggregate reporting (local/SQL tests)
- [x] Private hosted D1 migration and revision smoke check passed (HTTP 200), anonymous workspace access rejected (401)
- [x] Functional Live Workspace portal at /live, verified local browser create/provider/stock/request and persisted reload
- [x] Integrate polished React Live Workspace UI and retest combined app (v0.6; React build, local browser onboarding/intake, 28 backend tests, hosted D1 smoke passed)
- [x] Need Radar: zone/item coverage gaps, deadline warnings, stock freshness policy and role-filtered CSV reporting (v0.7; isolated QA)
- [x] Public launch with real-only workspace, role onboarding and protected APIs
- [x] Public website, coordinator-approved role applications, guest contribution intents, role-safe GPS tracking and provider handoff attestations (v0.8; 47 tests, isolated browser workflow, public deployment)
- [ ] Final hackathon submission
- [ ] Real organization onboarding, real pilot operational review and external payment processing

## Live Workspace
Open the [hosted React app](https://madadmesh-codestorm.distinctferret64.chatgpt.site) or /live fallback for authenticated real workspace operations. The public landing page is accessible to anyone; workspace records require sign-in and authorized membership. The hosted /sandbox route redirects to the live application; developer simulations are available only in local Node development. See [Live Network API](LIVE_NETWORK_API.md) for role-based operation and onboarding.

## Run locally

For the React application, follow [UI setup](ui/README.md). The commands below run the Node backend and original sandbox.
- Install Node.js 20.19+ or 22.12+ for Vite 7. The Node backend has no external runtime dependencies; install the React dependencies with `npm ci --prefix ui`.
- `npm start` and open `http://localhost:5173`.
- `npm test` runs automated matching and fulfillment tests.

## Smart Intake (optional live Gemini)

Open Request aid, choose Try an example, then Autofill request. Review the fields and confirm manually. The prototype falls back to a clearly labeled local parser when Gemini is unconfigured or unavailable. To enable live Gemini on your development server, configure `GEMINI_API_KEY` and optional `GEMINI_MODEL` environment variables privately before running `npm start`; never expose keys in the browser or GitHub. API integration uses Google Gemini 3.8 Flash `generateContent` structured output (https://ai.google.dev/gemini-api/docs/structured-output). Run `npm run test:live` with a private key for the opt-in actual API smoke test. A direct synthetic request returned HTTP 200 and extracted 30 packs, Lyari and 04:30; an initial hosted timeout was resolved on re-check. Private hosted v0.3.2 returned HTTP 200 with `source: gemini`, 30 packs, Lyari, 04:30. The v0.4 backend is merged and v0.8.0 React frontend is deployed. The UI continues to label local fallback accurately. Do not enter personal data in the demo.

## Demonstrate in 90 seconds
Use the explicitly simulated **local** Node /sandbox route for this repeatable developer demonstration. Hosted launch contains no synthetic participants, transactions, or demo role switching. The real workspace starts empty.
1. Dashboard shows a fictional Lyari request for 30 sealed ration packs.
2. Click **Match supply**, which reserves inventory across two nearby providers.
3. Open **Provider inventory**, decline the first provider. It releases stock and automatically reallocates to eligible alternatives. Approve all pending reservations.
4. Dashboard → **Dispatch rider**. In Rider missions, accept, pick up and verify the delivery using demo code **4821**.
5. Return to Dashboard. Delivered packs, completed missions, earnings and stock update based on state transitions. Reset from the sidebar on desktop or browser storage to repeat.

## API and parallel development
See [Live Network API](LIVE_NETWORK_API.md) for the real empty-start workflow and [Backend contract and UI integration](BACKEND_CONTRACT.md) for the stable Smart Intake API, impact report/CSV exports, asset requirements, and branch merge workflow.

## Need Radar

Live, authenticated reporting compares **unallocated demand** with **fresh, unreserved stock** by essential-item category and neighborhood. The category network gap is a minimum shortage, not a promise of fulfillment; local gaps can be addressed by other neighborhoods and must not be summed as a network shortage. Counts are participant-reported. Only coordinator-approved, active providers with a joined provider account and a count confirmed in the previous 24 hours can receive new reservations. Existing untimestamped records are treated as unknown without inventing confirmation times. Already committed allocations are protected. Admins see a prioritized coordination queue (overdue, due in 2 hours, other deadlines) and a stock reconfirmation queue; sponsors and observers receive only aggregates.

See [Live Network API](LIVE_NETWORK_API.md) for behavior and [UI setup](ui/README.md).

## Architecture
- `engine.js`: deterministic matching, reservation accounting, provider acceptance/rejection, dispatch, delivery verification and derived statistics.
- `ui/`: React/TypeScript/Vite role-authorized frontend with real API, server-derived reports, and responsive navigation.
- `network-api.js`, `network-engine.js`, `network-store-d1.js`: authenticated workspace transactions, role filters, persistent state, revision checks and receipt verification.
- `app.js`: simulated role-switchable UI (citizen, provider, rider, coordination dashboard), localStorage persistence.
- `styles.css`: responsive dashboard and mobile-friendly design.
- `server.js`: dependency-free development server.
- `intake.js`: deterministic Urdu/Roman Urdu/English request extraction and validation.
- `gemini-handler.js`: server-side Gemini structured extraction adapter; requires private runtime secret.
- `tests/`: 49 tests covering allocation, fulfillment, live role authorization, persistence, concurrency, validation, API safety, redaction, Gemini mocks, and impact reporting.

All pre-populated sandbox provider names, requests, riders, prices and metrics are fictional demo data. Zones use approximate distances rather than routing. The legacy sandbox is browser-local and simulated. The live workspace uses role-authorized persistent state through the React frontend; it has no pre-populated organizations or payments and still requires real pilot onboarding. The sandbox has a fixed demonstration code. The live workspace uses server-generated expiring single-use six-digit codes, authorization, audit events, and revision-checked reservations; a production rollout still requires security and privacy review. No real aid claims, partners, payouts or personal data. Smart Intake currently supports a local rules-based parser; the Gemini server adapter is implemented and mock-tested, but live Gemini has a dedicated hosted key configured and a direct real response verified; private hosted v0.3.2 Gemini smoke verification passed; the later integrated backend and React UI are deployed. AI assistance must be disclosed in the final hackathon submission.

## Pilot proposal
Pilot with two welfare providers, one local retailer and a small rider network. Use sealed ration packs first, measure request fulfillment, cancellation rate, time to delivery, remaining unmet demand and cost per completed delivery. Expand to additional essentials only with suitable handling and safety procedures. Residents pay nothing for aid; institutions can pay for coordination and reporting, sponsors fund transparent delivery fees.

## Research grounding
- WFP/FAO, Dec 2026: https://www.wfp.org/news/food-insecurity-remains-major-concern-pakistan-fao-and-wfp-warn — national rural data, not a Karachi estimate.
- UNICEF Pakistan NNS 2018: https://www.unicef.org/pakistan/reports/national-nutrition-survey-2018-full-report-3-volumes-key-findings-report — historical nutrition data.
- Saylani Mobile Dastarkhwan: https://saylaniwelfare.com/services/food/mobile-dastarkhwan — existing outreach program and potential pilot fit; no partnership implied.
- Rizq Bachao: https://rizq.org/our-work/food-access-and-nutrition/rizq-bachao/ — existing traceable food recovery; MadadMesh focuses on cross-provider capacity and delivery workflows.

### Public engagement (v0.8)
Visit the [public MadadMesh website](https://madadmesh-codestorm.distinctferret64.chatgpt.site) without signing in. It explains the platform and shows recorded aggregate results only for explicitly published networks. A coordinator signs in, creates or selects a real workspace and enables **Participants → Open public registration**. That makes the network discoverable, enables guest contribution intentions and lets signed-in citizens, providers, riders, sponsors and observers request access. Coordinator approval binds the role to the applicant's actual account. Manual provider/rider registration plus a private one-time invitation remains supported; account credentials are never created by an administrator for someone else.

Guests can allocate intended PKR contributions across seven purposes without signing in. This records an intention, **not a transaction**. No card, bank, or wallet details are collected and amounts do not enter payment/earnings metrics. A real registered organization's verified merchant account, approved fundraising use, secure server credentials, verified provider webhooks and settlement reconciliation are required before enabling payment. Safepay's [official production onboarding](https://getsafepay.pk/signup) confirms production accounts require approval; its [hosted payment links](https://getsafepay.pk/payment-links) are a possible later integration, subject to approval for the organization's use case.

Riders can enable current GPS sharing in Delivery tracking after accepting a mission. It requires a foreground HTTPS browser and explicit device/location consent. The server accepts only the assigned rider's recent fixes. Coordinators, recipients and allocated providers can view the current location during active missions; a street map is requested from OpenStreetMap only upon viewer action. The point expires from views after 90 seconds and is cleared on cancellation/verified delivery or explicit stop. Sponsor views are limited to their own pledged mission milestones; observers receive aggregate delivery oversight. Provider handoff attestations, rider pickup and recipient receipt code are distinct recorded events. GPS is device-reported, not independently certified proof. No external tracking of beneficiaries or off-duty riders.

### Email accounts and portal separation (v0.8.1)
Open / for the guest site, /login to choose a participant role and register/sign in with email and password, and /admin for the independent coordinator portal. A role selection is a request, never permission. An authorized existing coordinator can also sign in using the hosting identity. A new coordinator workspace requires a private setup code configured through NETWORK_ADMIN_SETUP. APP_AUTH_PEPPER must be a random server-only secret (at least 32 characters); never commit either secret. The hosted Worker and D1 migration drizzle/0001_email_accounts.sql implement application accounts, sessions, and rate limiting. Email ownership verification and password-reset email are not enabled; no message is sent and the coordinator must independently check participant identity. This is an early pilot, not a finished audited authentication service.
