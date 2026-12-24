# Changelog

All times are Asia/Karachi, 25 Dec 2026 unless otherwise stated. The following entries reflect actual development milestones, not reconstructed Git commits.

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
