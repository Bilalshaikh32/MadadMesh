# MadadMesh Phase 2 — Implementation review candidate

**Status:** implemented and verified in isolated environments, ready for engineering review. Not a production release or proof of field readiness. Phase 1 PR #13 is still unmerged; Phase 2 branch is stacked on that tested commit. No external repository update, merge, deployment, production records, or production secrets were touched by this phase.

## Result against the approved defects

The original seven RED tests remain in `tests/phase2-data-model.red.mjs` as evidence against the pre-implementation design baseline; the new v2 regression suite keeps the same requirements and uses the approved versioned API. The legacy API is intentionally retained for unmigrated workspaces and still has its original JSON capacity model until normalization is explicitly enabled.

| Reproduction | Before | Normalized v2 after |
|---|---|---|
| 20 simultaneous independent provider inventory writes | 1 committed; 19 conflicts | 20 committed; 0 conflicts (Node SQLite adapter **and actual local workerd/D1 emulator**) |
| Rider GPS + unrelated inventory action | GPS advanced revision 0 → 1; inventory HTTP 409 | GPS revision 0 → 0; independent inventory HTTP 200 |
| 200 cancelled requests | new request blocked | new request HTTP 200; history retained |
| 50 retired providers | new provider blocked | new provider HTTP 200 |
| 50 retired riders | new rider blocked | new rider HTTP 200 |
| 300 cancelled pledges | new pledge blocked | new pledge HTTP 200 |
| 200 cancelled assisted intakes | new intake blocked | new intake HTTP 200 |

All event, stock, account, donor and mission records used in tests are isolated synthetic fixtures.

## What was implemented

1. Additive `drizzle/0007_normalized_network.sql`: normalized workspace metadata, membership/tombstones, providers/riders, verification, stock keyed by provider/category, requests, allocations, missions, allocation junction, handoffs, assignments, incidents and hashed receipt challenges, pledges, hubs/workers, intakes/recovery, applications/invites/outbox, donation intents and purpose rows, audit, independent GPS, durable command receipts, dependency epochs and migration state. Indexed generated columns express key quantities, statuses, relationships and lookup keys from individual record payloads; foreign keys and active uniqueness constraints are enforced. Bounded complex evidence/quality/assignment history stays at row scope instead of the old workspace JSON record.
2. `storage/normalized-store-d1.js` / `normalized-projection.js`: reusable pure domain projection and atomic D1 batch change-set commits. Per-record versions, stock/category/request/recipient/member/rider scopes and predicate epochs protect shared invariants. Reservation-only changes increment affected stock/request versions; mission and provider child changes invalidate parent versions. An actual SQLite CHECK guard aborts the transaction on stale predicates; row/version and result receipt guard is written atomically. Old receipt/command IDs and past identities are not guessed or rewritten. More complex custody/identity/outbox commands use conservative **server-side** business-sequence guards plus scoped client target versions and bounded fresh-state retry. No stale client-wide write precondition on the normalized path. Do not claim every complex path has been reduced to the smallest possible independent read/write scope.
3. `storage/active-capacity.js` and `normalized-archive.js`: phase-specific active-only capacity for requests, provider/rider records, pledges and assisted intakes. Legacy limits are unchanged until cutover. Logical terminal historical records remain in relational storage, eligible closure records can be marked archived after 90 days, unresolved physical incidents/commitments remain active. Historical closures with unknown dates are not invented. Phase 1 recipient quota and audited coordinator exception remain.
4. `storage/normalized-command.js`, `mode-aware-store.js`, `normalized-query.js`: v2 API routing, bounded safe replay/secret reissue handling, old client 426, role-scoped signed cursor pages, active/recent snapshot + history browser, no sponsor-to-payment implication. Public/guest, assisted, invitation, application, auth, aggregate and reporting routes preserve their established authorization and meaning. Feature is explicitly opt-in with `NETWORK_V2_ENABLED=1`; legacy default and production unchanged.
5. `TrackingView.tsx` and normalized tracking storage: explicit start, consent/share epoch, separate tracking/version, stale upload rejection and atomic invalidation on assignment or custody/incident state change, stop clears point, TTL maintenance. No GPS history or coordinates in audit. Existing provider handoff and exact receipt rules preserved.
6. `storage/normalized-migration.js` and mode-aware legacy gate: additive staged batches of at most 75 data statements, source-revision freeze, DB trigger fence against old legacy writers, manifest/hash and original ID verification, resumable failed stage, consent privacy scrub, explicit manifest-checked cutover, safe rollback before any normalized write. After any committed normalized write, stale legacy rollback is rejected and the service can be frozen on current normalized records for approved forward recovery. No HTTP route can invoke these operator procedures automatically.
7. `api.ts`, `App.tsx`, `HistoryPanel.tsx` and `TrackingView.tsx`: normalized target-version action contract, role-specific historical record paging and separate GPS calls, without redesigning existing UI. `LIVE_NETWORK_API.md` documents v2 contract; CI configuration includes both legacy and normalized Chromium workflow and pinned isolated Miniflare D1 verification.

## Executed verification

- All original 155 tests preserved. Final full `npm test`: see exact captured test summary below.
- 7 original reproduced defects pass via normalized API; original RED evidence remains separate.
- Additional tests: stale/duplicate command, atomic late-statement failure, twenty concurrent competing requests for ten stock units (exactly ten allocated and ten unmatched), consent-stop/reassignment protection, role/cursor privacy, actual archive marking, legacy write rejection, original-ID migration parity, interrupted migration resume, safe before-write rollback and stale rollback refusal after normalized write.
- TypeScript/Vite build, Worker build, compiled Worker syntax check: PASS.
- Actual HTTPS compiled Worker workflows: API-only v1 and v2 both PASS; local Chromium browser run in v1 and v2 (email signup, coordinator MFA, approval, provider stock, SLA expiration/fallback, rider mission, custody handoff, recipient receipt) both PASS; donation lost-response retry regression PASS in each. Chromium was obtained from an isolated npm package; no production browser session used.
- Actual local Cloudflare workerd/D1 emulator (Miniflare 4.20260730.0, temporary isolated D1): additive schema, concurrent 20 independent writes, atomic injected receipt-write failure and verified migration/cutover/pre-write rollback PASS. This is a real local D1 emulator, NOT a deployed hosted D1 benchmark.
- GitHub CI is prepared for both workflows plus isolated D1 emulator, but has NOT run for this Phase 2 branch; do not reuse Phase 1's successful GitHub run as Phase 2 evidence.

## Remaining review / rollout gates

- **Compatibility read model:** action/domain calculation still constructs entity-scoped data rows into a compatible workspace projection on the server; bounded v2 dashboard/history responses and indexed authorization-filtered pages are implemented, but not every backend query reads the smallest complete slice. Complex commands retain a conservative server-side sequencing guard plus retry when narrower dependency proofs have not yet been established. For a larger dataset, measure rows read, contention, and latency on representative staging D1; optimize these further rather than claim unlimited throughput or zero possible conflicts. D1 itself is single-database serialized.
- Existing historical audit and data absent because of earlier capped histories cannot be reconstructed. Guest intake references are not independent household identification. Do not invent verifications or actual deliveries/payments.
- **Post-write rollback:** current data is protected by refusal to re-enable stale legacy JSON and a normalized write-freeze mechanism; full reverse legacy export/reconciliation or a separately validated normalized-compatible rollback release remains a live-rollout prerequisite if needed. Never truncate history or restore a pre-write snapshot after legitimate normalized writes. No automatic production rollback or replacement.
- **Privacy and operational cutover:** before a real rollout, require a controlled backup/restore with restricted retention, verify that source/backup duplicate private contacts expire per policy, clear old GPS, drain leases, establish tested maintenance scheduler and freeze old Worker writers. Implement any necessary bounded legacy projection disposal/redaction under a separate authorized maintenance plan. Old platform-only identities require reviewed ownership/linking; no automatic account reassignment.
- Verify current deployment binding/feature flag and hosting behavior separately. NO actual production migration, scheduler, live data access or account modification. Keep flag off on live site. Phase 3 (AI intake options), Phase 4 (Urdu, QR, offline UX, bundle) and Phase 5 (local dev/bundler cleanup) were not undertaken.
- Branch stays unmerged and unpushed pending user review; recommend isolated Phase 2 PR/CI only, not deployment. Because Phase 2 is stacked on Phase 1, review base relationship deliberately and do not merge either without a separate explicit instruction.

## Actual captured output

```text

mm2-report-tests.log
ℹ tests 171
ℹ pass 171
ℹ fail 0
ℹ skipped 0

mm2-child-tests2.log
✔ GREEN 5a: 20 distinct provider stock updates should not conflict merely because workspace revision is shared (504.767656ms)
ℹ {"attempts":20,"successes":20,"conflicts":0,"recorded":20,"revisionBefore":0,"revisionAfter":20}
✔ GREEN 5b: GPS should not change the operational workspace revision or block independent business write (64.222568ms)
ℹ {"gpsStatus":200,"before":0,"afterGps":0,"independentStockStatus":200,"after":1}
✔ GREEN 6a: 200 cancelled requests should not prevent new legitimate request (149.142073ms)
ℹ {"historical":200,"active":0,"newRequestStatus":200,"resultId":"a3808197-ee31-4d6d-956f-bf1e43b04359"}
✔ GREEN 6b: 50 retired provider records should not consume active capacity permanently (119.638169ms)
ℹ {"role":"provider","retired":50,"active":0,"newParticipantStatus":200,"resultId":"7f12f013-4f77-4178-b688-83d961c7eef8"}
✔ GREEN 6b: 50 retired rider records should not consume active capacity permanently (62.046556ms)
ℹ {"role":"rider","retired":50,"active":0,"newParticipantStatus":200,"resultId":"e6aa1af3-5b29-4689-be1c-8609a321bd18"}
✔ GREEN 6c: 300 cancelled pledge records should not block future pledges (123.210953ms)
ℹ {"historical":300,"active":0,"newPledgeStatus":200,"resultId":"43c6ed49-e8c0-49bf-a50b-f327d2bb0017"}
✔ GREEN 6d: 200 cancelled assisted intakes should not consume active intake capacity permanently (137.029931ms)
ℹ {"historical":200,"active":0,"newIntakeStatus":200,"resultId":"be9efe6b-2f95-47dc-ae0c-5ce5dd123a2d"}
ℹ {"firstPassSuccess":20,"scopedRetry":0,"requests":20,"allocated":10,"unmatched":10}

mm2-d1final.log
PASS: actual local D1 emulator applied all additive schema statements.
PASS: actual local D1 concurrent 20 independent stock updates, 20 committed, 0 rejected.
PASS: actual local D1 aborted transaction atomically, no partial inventory/receipt.
PASS: actual local D1 staged manifest, cutover and safe pre-write rollback.

mm2-final-v1.log
PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode: API only

mm2-final-v2.log
PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode: API only

mm2-browser-v1.log
PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode: browser
PASS: in-flight selectors locked; lost-response retry identical; receipt tied to original network; distinct genuine submission gets new key.

mm2-browser-v2.log
PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode: browser
PASS: in-flight selectors locked; lost-response retry identical; receipt tied to original network; distinct genuine submission gets new key.
```
