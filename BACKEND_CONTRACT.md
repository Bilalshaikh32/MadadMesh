# MadadMesh backend contract

Last verified public deployment is v0.9.1; mandatory native verified email is enabled. Payloads and role view rules are in [LIVE_NETWORK_API.md](LIVE_NETWORK_API.md).

## Live vs sandbox
network-engine.js is the real domain state; network-api.js requires authorized server identity and uses D1 optimistic revision checks. app-auth.js owns email accounts/session tokens. UI role choice is not authority. Hosted Worker packages React. The historical engine.js simulation and legacy Node handler are regression-only. Local source launch and ZIP run the actual packaged Worker using isolated SQLite and captured local email.

## Invariants
- Reported on-hand stock minus active reservations is available; no overbooking. Freshness and provider eligibility apply to matching; strict pilot additionally gates reviewed provider evidence, valid safe batch and approved hub.
- Decline releases reservation and attempts deterministic alternatives; no fabricated quantity. Candidate actual partial receipts are excluded from future matching/dispatch.
- CAS rejects conflicts and duplicate recent commands. Refresh on conflict; do not automatically resubmit ambiguous stock/receipt mutations.
- New missions require all allocated provider handoffs before pickup; cancellation after handoff blocked. Incident reconciliation never credits returned stock until fresh physical recount.
- Candidate recipient receipt plan binds actual quantities to expiring one-use OTP. Partial receipt does not count as a complete mission.
- GPS optional, role scoped, rapidly expires and terminal clears. Mutating saves prune; protected maintenance operator purges dormant records. No route history or fake ETA.
- Quotes, pledges and intentions are unpaid, never counted as money received. Observer sees aggregate data.

## Candidate account/notification rollout
Password hashing uses unique salt and server pepper, random opaque session cookie and stored session-token hash. Candidate email verification and reset tokens are random, one-use, expiring and consumed atomically with session invalidation. Mandatory verified mode gates protected APIs on actual verified app identity; do not enable until sender and existing coordinator transition tested. New verified setup claim is single-account. Approval notification outbox persists in the same CAS and sends after commit to a verified recipient. Provider acceptance does not prove inbox delivery. Pending status is not granted permission.

## AI intake
POST /api/intake validates JSON and extracts reviewed structured fields; all callers use local rules by default. A separately opted-in, allowlisted verified MFA coordinator may send a server-approved task-only preview when all restricted provider, adult professional and consent gates pass. Do not include names, private addresses, phone, CNIC or medical details. Regex redaction is not a complete privacy filter. No AI allocation decisions.

## Testing and publication
npm ci; npm ci --prefix ui; npm test; npm run build; node --check dist/server/index.js. CI verifies PRs and main pushes; each candidate requires independent run evidence. Additive ordered D1 migrations. No production deployment without explicit owner approval and actual approved sender, regression and rollout checks.
