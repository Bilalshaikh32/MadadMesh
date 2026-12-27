# Phase 3 — restricted opt-in Gemini and Urdu/Roman Urdu intake

**Decision:** user approved Option B. Candidate on `audit/phase3-ai-intake`, stacked on verified Phase 2 PR #14. No production data, API key, configuration, billing, merge, deployment or actual Gemini request was accessed or changed.

## Reproductions and corrections

| Base finding | Candidate result |
|---|---|
| 4 explicit number-word requests returned null: bees / بیس = 20, pachaas = 50, دس = 10 | Tested exact Urdu and common Roman Urdu integer phrases, including hundreds and 1000, now return explicit quantities. Ambiguous/unsupported spellings, homographs, fractions, ranges, negatives, conditional requests and mixed categories remain clarification instead of guessed count. |
| Current model could not improve local evidence; old adapter discarded all new fields | A finite task-only preview preserves a supported postposed quantity phrase. Example: "Lyari ration packs quantity 20 at 04:30" leaves local quantity null; reviewed preview/mock model can return 20 as a novel, independently grounded, uncommitted suggestion. The model never invents missing values or changes known local fields. |
| Regex strips typical email/phone/ID, but names/free addresses and medical context remain | Do not treat regex as anonymization. Restricted preflight uses task-only allowlist, canonicalization and strict structural checks. Unknown language, private indicators, unsupported punctuation/multiple values, and ambiguity block external processing instead of forwarding redacted free text. |
| Legacy unauthenticated Node automatically called configured Gemini without consent | Node is deliberately local-only. Hosted Worker local by default for all roles. |

The nine original RED reproductions remain separately in `tests/phase3-intake.red.mjs` and `tests/phase3-opt-in.red.mjs`. The hypothetical regex-anonymization test intentionally documents a limitation rather than promising a perfect anonymizer; corrected behavior is asserted by tests that block all outbound requests on unsafe input. Postposed-quantity evidence test remains meaningful even after common word quantities work locally.

## Architecture and privacy gates

- `intake-number-words.js`: deterministic, context-sensitive lexical table and bounded composition; `intake.js` uses it only for quantities, preserves explicit clock parsing and current role/request schema. No new categories or geography.
- `intake-privacy.js`: local NFKC/digit normalization, private-pattern detection, unknown-token rejection, task-only allowlisted preview & independently grounded candidate. The external provider can see only the fixed instruction and the exact canonical preview approved by the coordinator, not the original text or app records. This is data minimization, not guaranteed anonymity. Roman Urdu names/sensitive unknown context are rejected, not fuzzily interpreted.
- `worker-runtime.js`: require all explicit operator flags (restricted enabled, eligible paid-project confirmed, terms reviewed), configured secret, exact account UUID allowlist, verified email, fresh enrolled MFA, current admin membership in the specified workspace, live authoritative mode, strong auth pepper, same-origin confirmation, explicit adult professional attestation and reviewed exact preview. HMAC token binds actor, workspace, preview and five-minute expiry. Recheck authorization immediately before egress. Durable account/IP/global caps remain; local extraction/preview do not consume model quota. Synthetic smoke endpoint is opt-in, token-protected, fixed input and durable capped; off by default.
- `gemini-handler.js`: exact 4-field JSON, category/zone enums, integer range 1–1000, clock format, no extra keys/coercion, bounded body/output/time, preserve known local values and flag mismatches, accept novel field only if independently grounded in task-only preview. No automatic action/approval/priority/payment. Provider failure/malformed response degrades to local manual suggestions.
- `intake-service.js` and Node route: default local; external mode requires separate confirmed preview and configuration. Legacy sandbox pure number module remains loadable; Worker explicitly blocks backend/sandbox files.
- React request form: two explicit opt-in checkboxes and exact preview before send; separate human review checkbox before applying model suggestions to blank fields; editing text clears preview/consent, no automatic request submission, stock reservation or coordinator approval. No public UI offer to noncoordinator.

## Verification and fixture changes

- Original 171 tests remain; final **178 passed, 0 failed, 0 skipped**. Existing adapter tests expecting automatic calls are intentionally updated to assert no unauthenticated calls, retain strict validation/failure handling, block private input without egress, and exercise actual verified/MFA/allowlist and quota behavior against SQLite fixtures. Prior membership/IP budget checks are preserved and strengthened for the approved restricted-only policy.
- Added number-word positive/negative fixtures, preview privacy/strict-output and consent tamper tests, verified/MFA role revocation and normalized D1 authority/freeze checks, smoke cap, static legacy compatibility. Test fixture credentials are synthetic.
- React/TypeScript build, Worker packaging and syntax passed. Compiled HTTPS API and actual Chromium normalized workflow passed, including explicit two-step consent and actual field-review UI before blank fields fill. Citizen cannot see AI preview; no request is created by AI. The fixture mocks Gemini and Brevo; external networking is prohibited. Actual legacy Chromium workflow and donation retry also passed. Phase 2 CI still applies to previous commit only; Phase 3 GitHub CI not yet run. The proposed CI step now exercises restricted synthetic opt-in as part of normalized Chromium workflow.
- Exact tests execute without production keys or external provider calls. No model response quality/latency/cost or paid-project status is claimed. Source candidate version identifiers intentionally retained pending Phase 5 version consistency.

## Actual output

```text
mm3-report-tests.log
ℹ tests 178
ℹ pass 178
ℹ fail 0
ℹ skipped 0

mm3-api.log
PASS: local default, explicit reviewed preview, adult coordinator consent, human field review, citizen restriction and no automatic submission.
PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode: API only

mm3-browser-v2.log
PASS: local default, explicit reviewed preview, adult coordinator consent, human field review, citizen restriction and no automatic submission.
PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode: browser
PASS: in-flight selectors locked; lost-response retry identical; receipt tied to original network; distinct genuine submission gets new key.

mm3-browser-v1.log
PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode: browser
PASS: in-flight selectors locked; lost-response retry identical; receipt tied to original network; distinct genuine submission gets new key.
```

## Remaining release gates

- The provider requirements are not optional: verify eligibility, account billing and current terms, organizational data-processing/consent and adult professional-only access with the real operator before any activation. The flags represent operator attestations, not independent verification. See [official Google terms](https://ai.google.dev/gemini-api/terms). Do not enable public or minor-accessible external intake. Keep the feature OFF until those conditions are genuinely satisfied; deterministic intake remains available. No spending or activation performed.
- Real provider structured-output compatibility and incremental quality need a separately authorized synthetic benchmark against the approved paid project before any actual operational use. Strict schemas and a human checkbox do not prove accuracy, actual human reading or anonymity; application checks and manual confirmation remain necessary.
- Phase 2 migration and staging gates remain. No Phase 4/5 work. Recommend a stacked review PR and CI **only after approval**, no merge/deployment.
