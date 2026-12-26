# MadadMesh Live Workspace — v0.5 API contract

## What is real and what is not

Live Workspace starts empty. Workspaces, organization/rider records, actual inventory counts, requests, confirmed reservations, pickup and receipt verification are persisted in a private database. Members are authenticated by the hosting platform and explicitly invited to a workspace role. No organization, sponsor, government affiliation, aid delivered, or payment is pre-populated or invented. A recorded sponsor pledge is an actual participant's commitment, **not processed money or rider earnings**. A coordinator's provider approval is workspace approval, not regulatory verification. This is an early pilot workflow, not a fully reviewed production welfare service.

The existing sandbox is solely for testing, with clearly simulated records. Do not use sandbox records or test receipts as real impact. Live mode does not use the sandbox code 4821.

## Authentication

Hosted API uses the Site's trusted authenticated visitor identity; localStorage or request-body roles are never accepted. Sign in using the platform's top-level `/signin-with-chatgpt?return_to=/` path if necessary. With no identity the live API returns 401. The hosted public landing page is accessible to anyone, but an invitation to join a workspace is still needed for role-authorized participation in an existing network. Sign-in establishes identity, not membership.

Development only: start Node on the machine's loopback interface with `MADADMESH_DEV_LIVE=1` and a local `NETWORK_CODE_PEPPER` (at least 24 chars). The local development identity is `local-workspace-owner`; optionally send `X-MadadMesh-Dev-User` for testing separate users **only in this mode**. These local identities are not real authentication. Use Vite at 5174 and Node 5173 with same-origin proxy for `/api` (`changeOrigin: false`).

## Basic endpoints

| Method | Path | Input |
|---|---|---|
| GET | /api/network/status | — |
| GET | /api/network/workspaces | — |
| POST | /api/network/workspaces | `{"name":"your actual workspace name"}` |
| GET | /api/network/workspaces/:workspaceId | — |
| POST | /api/network/workspaces/:workspaceId/join | `{"inviteCode":"one-time code provided by workspace admin"}` |
| POST | /api/network/workspaces/:workspaceId/actions | action envelope below |
| GET | /api/network/workspaces/:workspaceId/report | authorized admin/sponsor/observer aggregate CSV |

Creation and GET/join/action response: `{ revision, workspace }`; action adds `result`. Workspace includes its current `member: {id,role,entityId}` (server authorized), `providers`, `riders`, `requests`, `allocations`, `missions`, `pledges`, `sponsorshipOptions`, `impact`, `events`, `categories`, `zones`. Arrays are role-filtered and may be empty. A rider sees only assigned mission and necessary provider names; a citizen sees only their own request; a sponsor sees open pledges and aggregate impact; an observer sees only aggregate impact. Do not assume all arrays are visible to every role.

Actions require current `revision` and a **unique** command ID, generated once per user action. On 409, refresh GET and ask user to retry if the action is still needed, rather than overwrite newer data. On duplicate action, refresh, do not recreate it.

```js
async function action(workspaceId, revision, action, payload) {
  const response = await fetch('/api/network/workspaces/' + workspaceId + '/actions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision, commandId: crypto.randomUUID(), action, payload }),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status, result });
  return result;
}
```

Never send a provider ID, role claim, delivery fee or receipt code as if it were a credential outside its specific action. On successful requests replace local React state with server response; do not mutate live records in LocalStorage. Keep LocalStorage for theme/device preferences, not live transactions. Poll GET periodically while active and refresh on foreground; this is persistent concurrent state, not a WebSocket implementation.

## Actions

| Action | Permission | Payload fields |
|---|---|---|
| provider.create | admin | name, zone |
| provider.approve | admin | providerId, approved (boolean; coordinator approval, not an external verification) |
| rider.create | admin | name (display name), zone |
| member.invite | admin | role (citizen/provider/rider/sponsor/observer), entityId (required for provider/rider) |
| member.revoke | admin | memberId |
| stock.set | owner admin / assigned provider | providerId, category, quantity (actual on-hand integer) |
| request.create | admin / citizen | category, quantity, zone, publicHub (public community handoff point), description (optional), neededBy (optional **future ISO timestamp with timezone**), exceptionReason (optional, admin-only) |
| request.match | admin | requestId; optional documented exceptionReason (8–200 characters). First successful coordinator action records explicit approval and reserves stock atomically; subsequent matching is coordinator-only. |
| request.policy.configure | admin | activeRequests (1–20), outstandingUnitsPerCategory (1–1000). Default 3 and 50. |
| request.cancel | requesting member / admin | requestId (only before dispatch) |
| allocation.decide | assigned provider / coordinating admin | allocationId, accept (boolean). Decline releases reserved stock and attempts fallback. |
| mission.dispatch | admin | requestId, riderId, deliveryFeePkr (optional agreed quote, not earnings) |
| mission.cancel | admin | missionId (only before pickup) |
| mission.accept | assigned rider | missionId |
| mission.pickup | assigned rider | missionId (subtracts picked quantities from on-hand stock) |
| sponsor.pledge | sponsor | missionId, amountPkr (integer; cannot exceed remaining quote; no payment processing) |
| sponsor.cancelPledge | pledging sponsor | pledgeId (before delivery) |
| delivery.issueCode | requesting member only, after pickup | missionId |
| delivery.verify | assigned rider | missionId, code (six-digit **string**) |

Creator admin must first register actual providers and riders, approve providers, invite real participants with one-time role codes, and have them sign in and join. Matching only uses approved active providers with a registered provider member and actual stock. Dispatch needs full accepted allocation and an available rider with registered membership. Receipt code is returned only once to the requesting member, expires after 30 minutes, is hashed with private pepper and limited to five failed attempts. Ask the requesting member to regenerate if expired or locked. The rider cannot see the code in GET. No real payments or external messages are sent by the system.

Actual live categories: `ration packs`, `bottled water`, `hygiene kits`, `blankets`, `school kits`. Quantities refer to units of the selected category; **never sum unlike units** as if they were equivalent. All impact counts derive from workspace transactions. No medical, perishable or hazardous inventory. Only public community handoff points, not private home addresses or sensitive identity documents.

## Suggested React integration

1. Display Live Workspace on landing; if 401, offer Sign in. If empty membership list, show **Create your workspace** / **Join with invitation**.
2. Render role-based views based on server-supplied member role; don't allow arbitrary role switching in live mode. Admin registers providers/riders, approves and issues invitations. Authorized provider enters actual stock, citizen requests essentials, sponsor records funding pledges, rider accepts and verifies.
3. Use server revision + action envelope and update state from server. Handle 400/401/403/409/503 errors specifically and explain conflicts.
4. Customer receipt code shown only once to requesting member; never store the code in LocalStorage, console logs or analytics. Display expiry; rider input accepts six digits, not sandbox 4821.
5. Download aggregate live reports from `/report` for allowed roles. Label delivery-fee quote and sponsorship-pledge amount; no revenue or payout claim.
6. Keep the sandbox only in local developer/testing workflows. The hosted production release redirects /sandbox to the real workspace and does not serve the simulation assets. Do not show synthetic figures or populate live tables with example records.
7. Build `npm --prefix ui run build` to `ui/dist`, run root `npm test` and `npm run build:worker`. The worker build now automatically packages React output when present; otherwise uses prior frontend.

## Operational limitations

Cloudflare D1 stores bounded pilot workspaces with optimistic revision checks; one workspace per member role is supported through invitations. Real site access, consent, proper organization verification, accessibility/usability review, legal/security/privacy review, wider-scale transactional database design, exact route planning, and real payment integrations remain future operational requirements. Pilot data should contain no beneficiary contact details or sensitive information. Separate actual provider approval from claims of independent external verification.

## v0.7 Need Radar and freshness

`workspace.radar` is server-calculated on every read and write for admin, observer and sponsor; other roles receive null. It contains asOf, freshnessHours (24), deadlineSoonHours (2), summary, categories, zones, actions and stockAlerts. Only the admin gets individual action-queue and provider-stock alert records; observer and sponsor receive empty detail arrays and category/neighborhood aggregates. No beneficiary names, precise home addresses or contact details appear in Radar CSV.

`stock.set` physically reconfirms the chosen count and records a server timestamp per category. Fresh approved provider stock (active provider and joined provider identity, confirmed at most 24 hours ago) can receive new reservations. Legacy reported counts without timestamps are unknown; stale and unknown counts are not automatically refreshed. Already reserved/accepted stock is not cancelled. Provider/admin views include stockFreshness per category, with status fresh/stale/unknown/unreported and lastConfirmedAt.

Active demand excludes delivered/cancelled requests. Unmatched = requested minus allocated; outstanding = requested minus delivered. Fresh free stock excludes reservations. Category networkGap = max(unmatched - fresh free across all zones, 0), a lower bound that ignores request-specific declines and transport constraints. Zone localGap compares unmatched and fresh free within that zone only; never add them as a network shortage. Categories must not be summed as equivalent units. Deadlines classify overdue, due-soon (within two hours), scheduled, not-set, or closed. Admin queue sorts by these statuses and deadlines; human coordinators remain responsible for decisions. The existing report endpoint includes the Radar aggregate sections.

## v0.8 public engagement and tracking
- `GET /api/network/public`: anonymous read of opt-in workspace ID/name and aggregate request/delivery/category totals only. No member IDs, request details, location, private contacts or invented impact.
- `POST /api/network/public/:id/donation`: guest contribution **intention**. JSON `{allocations:[{category,amountPkr}],contact?:email,consent:true}`. Seven categories, total 1–1,000,000 PKR. Returns intent reference, amount and paymentProcessing=false. Private inbox admin-only; acknowledge/close with `donation.review` (`{id,status}`, status acknowledged/closed). Closing clears contact. Nothing is charged.
- `GET/POST /api/network/workspaces/:id/application`: signed-in identity's application/access status; POST `{role,displayName,zone,consent:true}`. No admin role self-application. Coordinator action `onboarding.public` (`{open}`) opts into listing and guest intake; `onboarding.review` (`{applicationId,approve}`) atomically approves or rejects. Existing private invitation remains supported.
- `tracking.location`: assigned rider only, active mission, `{missionId,consent:true,lat,lon,accuracyM,capturedAt}`; recent fix, minimum update interval. `tracking.stop` clears visible point. `tracking.providerConfirm` allocated provider only, `{missionId,allocationId,confirmed:true}`. Tracking projection omits exact coordinates for sponsors/observers and strips internal GPS from legacy mission payloads. No continuous background tracking.

## v0.9.0 published additions
- POST /api/auth/verify, /api/auth/resend, /api/auth/forgot, /api/auth/reset: hashed expiring one-use verification/recovery links, atomic consumption with session invalidation. GET /api/auth/session returns actual emailVerified and rollout status. Mandatory verified mode is enabled on the public release using a verified transactional sender; never infer a legacy identity from email equality.
- GET /api/network/applications: caller's own application statuses including closed networks. onboarding.review persists decision outbox in approval CAS. onboarding.notification.retry: admin-only retry pending/failed notice to verified native recipient after actual approval. Status sent means provider acceptance, not inbox delivery.
- pilot.enable, pilot.hub.create, pilot.hub.review, pilot.provider.submit, pilot.provider.review, pilot.worker.authorize, pilot.intake.create, pilot.intake.claim, pilot.intake.cancel: controlled pilot policy. Strict requests require approved hubId; stock quality requires physicallyConfirmed, safeQuantity, condition, expiryAt, reference, batchId, sourceReference. One active batch per provider/category.
- POST /api/network/public/:workspaceId/assisted with claimReference, action activate/status/issue-receipt, optional receiptQuantities: bearer-scoped accountless activation, status and recipient receipt only; approved hub and private high-entropy reference. No personal fields or role elevation.
- request.reschedule with requestId,neededBy; mission.reschedule with missionId,pickupAt before physical handoff; audited. New missions require all provider attestations.
- delivery.issueCode optional receiptQuantities array of allocationId,quantity. Absent means full collected quantity. Plan bound into OTP hash. Partial verified quantities remain delivered; residual incident blocks further match until reconciliation. mission.incident, mission.confirmReturn, mission.reconcile require actual returned/lost quantities and recount before restored availability. No automatic restock.
- POST /api/network/maintenance, private X-MadadMesh-Maintenance-Token: bounded D1 purge of expired GPS. Requires approved schedule and backup-retention review. Ordinary writes prune as well. Public intent/assisted API source throttles when runtime pepper configured.


## v0.9.1 pilot integrity contract additions
- `tracking.providerConfirm {missionId,allocationId,confirmed:true,physicalHandoffAt?,inventoryAlreadyCounted?}` records actual physical custody and debits stock once per allocation; post-transfer recount option requires a real timestamp and corresponding newer recorded count. Aggregate `mission.pickup` cannot repeat debit. Old attested records are accounted once with explicit legacy handling.
- `tracking.providerUnsafeHandoff {missionId,allocationId,confirmed:true,unsafeAcknowledged:true,physicalHandoffAt?,inventoryAlreadyCounted?}` is only for a real transfer that already happened despite a safety/accounting issue. Opens an incident and records custody/accounting discrepancy; does not authorize unsafe new transfer.
- `allocation.release {allocationId,reason,confirmedNoPhysicalHandoff:true}` supported reasons stock-shortage, stock-unsafe, provider-unavailable, provider-verification, reassign-provider, other. Only uncollected reserved/accepted stock; a coordinator alone may unwind an active dispatched mission. `stock.set` records truthful shortages and returns blockedAllocationIds/releasedAllocationIds; no silent cancellation of accepted or active-mission commitments.
- `pilot.hub.review` allows immediate suspended/rejected even with outstanding requests. `request.reassignHub {requestId,hubId,reason,confirmedNoPhysicalHandoff:true}` reasons hub-suspended, hub-unsafe, recipient-access, other. Request owner may reassign open requests; coordinator handles dispatched pre-handoff. If actual custody exists, use incident workflow. New handoff/match/dispatch blocked by unsafe hub or invalid guest reference. Verify honest actual receipts; do not fabricate or discard completed receipt.
- Strict `request.cancel` with accepted allocations and new accepted `mission.cancel` require explicit `confirmedNoPhysicalHandoff:true`. Recorded custody still blocks ordinary cancellation/reassignment.
- `pilot.intake.recoveryRequest {intakeId,verifierMemberId}` coordinator assigns separately authorized non-admin worker who is not original submitter. `pilot.intake.recoveryAttest {intakeId,verifiedInPerson:true,verificationReference}` assigned independent worker only. `pilot.intake.renew {intakeId,confirmed:true}` coordinator consumes fresh 24-hour attestation; previous reference and outstanding OTP invalidated, original attempt limits retained. `pilot.intake.revokeReference {intakeId,reason}` reason lost-or-exposed,recipient-request,security-concern,other. No raw identities.
- Previously used provider/rider entity IDs are retired on revocation; new representative requires new entity, verification/count and private invitation. New allocations and missions bind member assignment. Non-admin projections narrow history; legacy active accounts remain usable under conservative no-reassignment policy.
- Impact categories retain effective requested, allocated and delivered; include originalRequested, cancelledOutstanding, reportedAvailable, blockedAvailable. `available` now means fresh safe allocatable stock, not reported stock; `reportedAvailable` is raw reported free stock. Radar adds blockedCommitmentQty, blockedAvailable, review-hub, recover-recipient-reference and resolve-unsafe-stock actions. Actual dispatched quantity in mission/sponsor/tracking views.
- Existing maintenance route now prunes GPS and expired contribution-intent records and returns aggregate deletion/CAS counts. See docs/privacy-retention.md; schedule/secret/backup policy not configured by this local source change.

- `rider.availability {available:boolean}` changes only the caller rider's availability for new offers. `mission.decline {missionId,confirmedNoPhysicalHandoff:true,reason}` moves an offered mission to awaiting-reassignment, preserving commitments. `mission.reassign {missionId,riderId,confirmedNoPhysicalHandoff:true,reason}` is coordinator-only before custody; previous rider loses mission access. Newly enforced pickup times are a not-before gate; unsafe physical custody still has explicit incident recovery.
- `POST /api/network/public/:id/donation` optionally accepts client UUIDv4 submissionId. A repeat with identical normalized intent returns original receipt (200); changed content with same ID returns 409. First submission 201; no payment.
- Applications expire after 30 days pending; bounded review history and per-source throttling. Approval status is independent of email delivery. Uncertain notification retries require explicit confirmDuplicateRisk; see docs/notification-reliability.md.
- `POST /api/intake` supports workspaceId. Paid AI adapter only sends bounded normalized structured evidence, only for current authorized request-writing members subject to durable account, source and global quotas. Local parser remains available.

## v0.9.2 candidate additions
- GET /api/release: public build version/fingerprint only, compare with dist/release.json.
- Verified signup uses generic HTTP 202 and no session; sign in before verification. Coordinator MFA required in verified mode. POST /api/auth/mfa/start (password), /confirm (TOTP during enrollment), /verify (TOTP or unused recovery code) use a verified password session and same-origin JSON.
- Workspace actions sla.configure (providerMinutes, riderMinutes), sla.sweep are coordinator-only. New allocation and mission records include respondBy; responseStatus is derived at read time. Existing deadlines immutable and legacy records explicitly require review. Expired pre-custody records are processed by protected maintenance or coordinator sweep.
- GET /api/network/public, /workspaces, /applications support bounded keyset pages (limit 1–50, cursor from nextCursor). Existing item arrays are unchanged. GET /api/network/maintenance/status is maintenance-token protected.
- The coordinator's pilot object includes read-only readiness counters; these are operational signals, not independent field certification.

## Phase 2 normalized workspace candidate (opt-in; not deployed)

Set `NETWORK_V2_ENABLED=1` only on an authorized isolated/staging Worker with migration 0007 installed. Absent flag preserves legacy behavior. Existing legacy workspaces remain legacy until the fenced, verified operator migration; new workspaces in the isolated v2 mode use normalized storage and the existing atomic single-admin setup claim/quota. Do not turn off mode-aware routing while normalized workspaces exist.

- `GET /api/network/workspaces/:id` preserves the role view; normalized workspaces advertise `workspace.apiVersion=2` plus visible `versions`, `configVersion` and `historyCounts`. Normalized views show active records and limited recent history; query all history via the page route below.
- `POST /api/network/v2/workspaces/:id/actions` accepts `{commandId,action,payload,expectedVersions}`. Expected versions are keyed by JSON arrays such as `["requests","<request-id>"]` and `["stock_levels","[\"<provider-id>\",\"ration packs\"]"]`; config version is `config`. A new, missing stock row is version -1. Send only relevant expected keys. The server derives actor from verified session, checks visible record versions and transaction dependencies, durably records command IDs and keyed payload proofs. Duplicate commands with identical input replay safe results; plaintext one-time secrets are never replayed. Legacy action requests to normalized workspace return 426.
- `tracking.start` with {missionId,shareId,consent:true} explicitly creates a GPS consent epoch. `tracking.location` and `tracking.stop` use that shareId. An explicitly assigned rider may clear a previously saved point using `clearSaved:true`; old share epochs cannot resume after stop or reassignment. GPS commands never increment operational workspace revision. Other role views retain existing location privacy.
- `GET /api/network/v2/workspaces/:id/records/:resource?filter=history&limit=25&cursor=...` supports requests, allocations, missions, providers, riders, pledges, intakes, events. Filter all/active/history; max 50; role authorization before keyset selection, cursor bound to actor/workspace/filter. Returns records, total, nextCursor. Existing CSV and aggregate meanings retained.
- Existing guest donation, application, invitation, assisted reference, auth and reporting endpoints route by authoritative workspace mode in opt-in Worker.
- No HTTP migration endpoint. See `docs/phase2-data-model-design.md` and `storage/normalized-migration.js` for isolated migration and rollback procedure. After normalized writes, old JSON cannot be safely re-enabled; freeze/forward-recover rather than lose data.

## Phase 3 restricted intake candidate

`POST /api/intake` defaults to local rule extraction for everyone, including verified coordinators. Urdu/Roman Urdu quantities include reviewed integer words/compositions. No raw descriptions returned.

A verified MFA coordinator in an exact allowlisted account and authorized workspace may receive a `geminiPreview` and short-lived `previewToken` only when a meaningful grounded missing count can be proposed and the privacy preflight passes. Unknown words, private indicators, multiple quantities, and ambiguous requests block external extraction. Token binds actor, workspace, canonical preview and expiry.

To opt in separately, POST `{text, workspaceId, mode:"gemini", approvedPreview, previewToken, adultProfessionalConfirmed:true, externalConfirmed:true}` with exact same-origin confirmation. The server repeats the privacy, eligibility, token and durable quota checks; sends only the canonical preview to Gemini; verifies strict four-key structured output against local evidence; and returns uncommitted suggestions marked `humanReviewRequired`. No model action performs allocation, approval, payment or request creation. Without all required gates, return local extraction or an explicit validation error; no external call. The legacy Node server is local-only.

Feature is **off by default**. Operator must independently establish applicable Gemini paid project and permitted professional adult use, privacy/terms approval, and exact coordinator IDs before setting restricted gates. No real services were activated. See docs/phase3-intake-analysis.md.

### Phase 4: uncertain participant command reconciliation

`GET /api/network/workspaces/:workspaceId/command-status/:commandId` is authenticated, workspace-member scoped (coordinator MFA enforced) and only looks up the caller's own command. It returns `{outcome:"committed"|"rejected"|"recorded"|"unknown",secretNotReplayable:boolean}`, never the command payload, invitation, claim reference, receipt code or another actor's result. `recorded` means a legacy/imported marker exists without a recorded result. `unknown` is **not proof that a mutation failed**. Legacy markers are bounded; keep the original revision and never synthesize a new command ID to retry uncertainty. Normalized command receipts retain the existing actor/workspace/body proof and atomic commit. A user must reissue lost one-time secrets through a separately authorized recovery flow. No automatic background replay of business operations.
