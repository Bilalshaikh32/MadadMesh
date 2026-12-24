# MadadMesh — Intelligent Aid & Resource Coordination Network

**CodeStorm Karachi Hack Day 2026 • Khidmat Track**

**One request. The right resources. Proof of delivery.**

## Problem

Aid can be delayed when community requests, available supplies, organizations and delivery capacity are managed separately. A donation listing alone does not establish whether a request has been fulfilled.

## Solution

MadadMesh coordinates community requests, available essential supplies across multiple providers, sponsored last-mile delivery workers and recorded fulfillment outcomes. Its deterministic allocation engine reserves quantities across eligible providers, releases declined reservations and recommends alternatives without double-allocating stock.

![MadadMesh concept workflow](docs/concept.png)

The first pilot concept focuses on sealed ration packs. An illustrative 30-pack request can be split across providers, rerouted if one declines, then delivered through a sponsored mission. Future deployments can adapt the workflow for water, hygiene, educational supplies and disaster relief, subject to appropriate handling and safety controls.

![Illustrative resource-to-delivery use case, AI-generated; not a real deployment](docs/use-case-illustration.png)

## Stakeholders and sustainable model

Citizens receive free aid access; NGOs and institutions coordinate resources; retailers and sponsors can support verified missions; local delivery workers can earn transparent sponsor-funded fees; public agencies may use anonymous aggregate data for resource planning. Proposed revenue includes institution subscriptions, CSR reporting and fixed logistics-management fees. No actual partner or revenue is claimed.

## Current implementation

- Browser-based prototype with simulated data, role switching and localStorage
- Multi-provider allocation, fallback, provider decisions, rider mission state machine, demo delivery confirmation and calculated dashboard statistics
- Six automated core tests passing
- Implemented: Urdu / Roman Urdu / English Smart Intake with local fallback and a mock-tested Gemini server adapter; live Gemini API configuration and validation are pending
- Production readiness: secure shared backend with authentication, transactional reservations, verified partners, real delivery confirmation and privacy review

## Research

- [WFP and FAO, December 2026](https://www.wfp.org/news/food-insecurity-remains-major-concern-pakistan-fao-and-wfp-warn): 14.7 million people in 71 assessed rural districts of Pakistan facing acute food insecurity. Not a Karachi-specific estimate.
- [UNICEF Pakistan, National Nutrition Survey 2018](https://www.unicef.org/pakistan/reports/national-nutrition-survey-2018-full-report-3-volumes-key-findings-report): historical regional food insecurity evidence.
- [Saylani Mobile Dastarkhwan](https://saylaniwelfare.com/services/food/mobile-dastarkhwan): existing outreach model and potential pilot fit, not a partnership claim.
- [Rizq Bachao](https://rizq.org/our-work/food-access-and-nutrition/rizq-bachao/): existing food redistribution; MadadMesh focuses on cross-provider capacity, automatic fallback and coordinated fulfillment.

[Download full concept brief (PDF)](docs/proposal.pdf)

**AI disclosure:** AI-assisted coding, ideation, writing and concept illustration were used during the hackathon. The Gemini adapter is implemented and mock-tested, but the live API has not yet been verified. All data in the current prototype is synthetic.
