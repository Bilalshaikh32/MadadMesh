# Phase 3 — AI intake decision (analysis only)

**Base:** 9ad4f45, Phase 2 PR #14 (171 CI tests passed). **No application code or production changes.** All new tests run on synthetic strings with mocked Gemini responses, not a real endpoint.

## Evidence

- `gemini-handler.js:15–21` builds its prompt from four already normalized local fields, not the actual text. At lines 31–39, any model field different from the local evidence becomes null. Therefore the model may agree or withhold a value, but cannot identify a missing correct one. It cannot improve recall over local rules; it can introduce unnecessary clarification and adds a network call/possible timeout.
- `intake.js:39–52` parses quantities only as ASCII digits immediately preceding supported item phrases after Urdu/Arabic numeral normalization. It does not parse written-out numbers.
- Existing `intake.js:30` regex redaction strips typical emails/phone/CNIC patterns, not personal names, free-form addresses, family/health circumstances or arbitrary obfuscated identifiers. It is **not anonymization**. The present outbound minimization is stronger than this redaction helper, because only the four fields are sent; no real data leak is alleged.
- `intake-service.js` uses local fallback if Gemini fails; Worker enforces active citizen/admin membership and paid-adapter quotas. `ui/src/workspace/RolePanels.tsx` makes suggestions explicit, fills blank fields only after user review and requires actual date/hub choice. Keep these safety properties independent of provider.

| Synthetic example | Correct quantity | Current result |
|---|---:|---|
| Lyari mein bees ration packs chahiye 04:30 tak | 20 | null |
| لیاری میں بیس راشن پیک 04:30 تک | 20 | null |
| Korangi mein pachaas blankets chahiye 16:00 tak | 50 | null |
| صدر میں دس پانی کی بوتلیں 17:00 تک | 10 | null |

Mock model returning correct 20 for the first example still produces null; the word 'bees' was not in the outbound prompt. A fabricated contact/name/street/health note demonstrated the limitations of regex redaction: email removed, name/address/health note retained. These are six intentionally failing reproductions in `tests/phase3-intake.red.mjs`; baseline suite still 171/171 green. The privacy reproduction tests a hypothetical redaction-only strategy, not a demand to send or perfectly anonymize real text.

## Option A — remove active Gemini from beneficiary intake (recommended)

- Extend deterministic local parser for Urdu and Roman Urdu number words. Keep exact categories, quantity 1–1000, existing zones, explicit valid time, no invented date/delivery/medical priority.
- Remove paid-provider invocation, associated active API/model-config/status claims and vendor key dependence for intake. Keep same /api/intake response shape and fields (source local); remove external smoke route or return not-applicable explicitly. Keep unrelated auth and Phase 1 rate protections. Do not delete files blindly: check build-worker.mjs, server, Worker, tests, package script, UI, README and docs; remove inactive integration artifacts only after confirming no consumers. Existing tests which require an external adapter must be deliberately updated to verify that no external call is possible, while retaining validation/fallback/security coverage. No false claim of current Gemini use.
- Advantages: beneficiary text stays inside MadadMesh, no Gemini cost, timeout, quota or account/billing dependency, predictable and explainable, easier pilot consent, works in low-connectivity environments when app is reachable.
- Trade-offs: narrow vocabulary and phrasing, more manual entry for uncommon sentences/typos, no active generative AI feature in the intake. Do not advertise a removed integration as current.
- Best fit: public humanitarian pilot where beneficiary details and vulnerable participants could be involved.

## Option B — meaningful Gemini extraction over locally redacted text, opt-in

- Keep default local first. Only consider a restricted adult professional/coordinator workflow on a confirmed permitted paid project, not the broad public/possibly minor-accessible intake. Review provider terms, data processing and organizational consent before activation. No paid account activation or spending in this phase without authorization.
- Redact and **minimize** locally, never transmit unreviewed raw text. Regex alone is insufficient; use allowlisted task-language tokens and placeholders, block unknown sensitive or free-form content; show a distinct outbound preview requiring informed confirmation, allow cancellation and local/manual fallback. No credentials, identifiers, personal contacts, precise addresses, GPS, medical details, or family circumstances even if user entered them. If the sanitized text is unsafe/ambiguous, do not call model. Allowlist can remove exactly the context model might need; privacy versus recall is a real trade-off, not a guarantee.
- Ask the model for strictly schema-constrained candidate fields (category enum, integer 1–1000, zone enum, HH:MM or null); reject invalid/extra keys, array, coercion, invented description, conflicting and negated/conditional fields, unsupported categories, unexplained inference or ambiguous alternatives. Require evidence from the sanitized request and explicit human field confirmation; never auto-submit, approve, match, prioritize or pay. Keep local known values unless explicit reviewed override; no medical triage. Schema alone does not ensure factual correctness.
- Benefits: potential additional recognition of varied phrasing and transliterations when local parser cannot extract a field, preserving an actual AI feature. Need benchmark on synthetic multilingual corpus before claiming improvement.
- Risks: residual identifiable/sensitive context, data-use/billing/provider terms, false quantity/category/location inference, prompt injection, latency/availability, cost/abuse. Strict caps on approved use, audit counts and errors only, no raw input/output logging; local fallback when timeout/invalid. If these protections cannot be established, keep the feature disabled. Do not conflate consent with provider compliance or anonymous data.

Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms) distinguish unpaid and paid data treatment: unpaid input/output may be used for product improvement and human review; sensitive/personal material should not be sent. Paid use does not train on prompts/responses under the stated terms, but safety/legal logging remains. They also restrict usage to professional/business clients and restrict applications directed toward or likely accessed by minors. The public aid platform cannot assume those requirements are met. Actual project billing/eligibility has NOT been verified; no external API request was made. [Structured output guidance](https://ai.google.dev/gemini-api/docs/structured-output) describes schema-conforming output; the application must validate its meaning.

## Either choice — deterministic number-word implementation plan

- Use bounded reviewed Urdu/Roman Urdu number vocabulary and composition rules for common integers: ek/aik, do, teen, chaar, paanch, das, bees/bis, tees, chaalis, pachaas, sau/so, hazaar, and Urdu script equivalents (e.g., ایک، دو، دس، بیس، پچاس، سو). Extend exact spellings carefully; support common combinations to 1000 only when unambiguous. Preserve Urdu/Eastern Arabic digit handling. Normalize Unicode/spacing with explicit word boundaries. Contextual Roman Urdu markers prevent English homographs such as "do" from being mistaken for quantity.
- Parse only explicit number phrases attached to supported unit/category, not arbitrary dates/addresses/phone fragments, ranges, fractions, mixed categories, contradictory numeric/word forms, fuzzy unsupported counts, negations, uncertainty or prompt instructions. Return null with clarification where ambiguous; preserve time/zone extraction and current no-description policy.
- RED tests above; add positive integer variants and negative tests for Urdu/Roman Urdu range ("das se bees"), "bees ya tees", decimals/negative/zero, more than 1000, multiple distinct quantities/categories, "bees ration packs nahi", word homographs, private context, and supported numeric/time regressions. Require complete user review of actual public hub/date and quantity, and all 171 baseline tests or explicitly justified superseded adapter assertions. Test Worker API and Chromium manual submission; build and CI. No direct production deployment.

**Recommendation:** Option A for a small real-world public pilot, because current Gemini adds no new grounded field and sensitive data plus under-18 access risks are substantial. If AI extraction is a hard product priority, Option B must remain disabled for public intake until restricted professional, privacy and provider-terms gates are genuinely met. Await user choice before any code change.

## Executed RED output

```text
✖ RED: recognize explicit number word: Lyari mein bees ration packs chahiye 04:30 tak (9.455441ms)
ℹ {"text":"Lyari mein bees ration packs chahiye 04:30 tak","category":"Ration packs","quantity":null,"expected":20}
✖ RED: recognize explicit number word: لیاری میں بیس راشن پیک 04:30 تک (7.576719ms)
ℹ {"text":"لیاری میں بیس راشن پیک 04:30 تک","category":"Ration packs","quantity":null,"expected":20}
✖ RED: recognize explicit number word: Korangi mein pachaas blankets chahiye 16:00 tak (5.034126ms)
ℹ {"text":"Korangi mein pachaas blankets chahiye 16:00 tak","category":"Blankets","quantity":null,"expected":50}
✖ RED: recognize explicit number word: صدر میں دس پانی کی بوتلیں 17:00 تک (3.309475ms)
ℹ {"text":"صدر میں دس پانی کی بوتلیں 17:00 تک","category":"Bottled water","quantity":null,"expected":10}
✖ RED (design limitation): model cannot add correct missing quantity absent from normalized evidence (2.195493ms)
ℹ {"localQuantity":null,"mockedCorrectQuantity":20,"returnedQuantity":null,"outboundIncludesOriginalWord":false,"ambiguousFields":["quantity"]}
✖ RED (privacy limitation of regex-only redaction, NOT outbound exposure in current adapter) (0.321104ms)
ℹ {"obviousEmailRemoved":true,"nameRemains":true,"addressRemains":true,"healthNoteRemains":true}
ℹ tests 6
ℹ pass 0
ℹ fail 6
ℹ skipped 0
```
