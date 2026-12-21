# Cover, how to read this document, and contents

> Search copy of PRD v2.1 (20 Dec 2026), pages 1–3 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

PRODUCT REQUIREMENTS DOCUMENT

## Shiva Jewel Online Store

The complete plan for a custom-built e-commerce website: customers, design and user flow, features, backend and database, server and security, integrations, testing, launch, operations, budget and risks.

Topics: Business & competitor study · Users & personas · UI / UX & wireframes · Features · Custom stack & database · Server & backups · Payments & shipping · Admin & operations · Security & integrity · Legal & GST · Testing & QA · Launch & growth · Timeline & budget

| Prepared for | Version | Hosting & domain |
|---|---|---|
| Shiva Jewel, 324 Nawada Bazar, Najafgarh, New Delhi 110043 | 2.1 · Lean-launch edition, 20 December 2026 | Hostinger VPS + Cloudflare; grows in place. Competitor benchmark: rebaaura.in |

Confidential · for partner discussion

## Before you start

### How to read this document

This PRD (Product Requirements Document) is the single plan for building and running the Shiva Jewel online store. It's written so the owners can discuss it without technical knowledge, and so a developer can build from it without guessing.

- **If you are the owner / partner:** Read sections 1 to 8, 21 (store policies) and 25 to 28 (team, budget, risks, decisions), plus Appendix B, the review of the senior developer's checklist. Section 28 lists every decision the two of you need to take.
- **If you are the developer:** Sections 7 to 23 are your build spec: stack, server, architecture, the integrity, refund and security rules, every feature with IDs, admin, data model and tests. Appendices B, E and F cover the checklist review, the server setup and the runbooks.
- **If a word is unfamiliar:** Appendix A is a plain-language glossary: VPS, database, webhook, idempotency, backup, COD, RTO, OTP, DLT and more.

> **What changed in versions 2 and 2.1**
>
> - Version 2.1: lowest cost first. Launch on one low-cost server that runs well for about 100 people on the site at once. Grow it in place, one step at a time, only when real traffic needs it (section 8). OTPs go by WhatsApp, so no SMS registration is needed to launch. Launch costs drop to about ₹2.7 lakh one-time and about ₹3,600 a month (section 26).
> - Custom code instead of WordPress. The store is built in TypeScript with a Next.js storefront, the Medusa commerce engine and a PostgreSQL database, on a Hostinger VPS behind Cloudflare (sections 7–9).
> - The senior developer's checklist, reviewed point by point (Appendix B). Most points are adopted as written. Some are adapted to cut launch cost. The real-gold rules are kept ready for later. A few facts are corrected.
> - New sections: hosting and deployment (8), order, payment and stock integrity (10), refunds and the money ledger (11), security (12), and runbooks for bad days (Appendix F).
> - A lean launch: spend now only on what protects orders, money and data. Reviews, wishlist and abandoned-cart reminders follow in the first months; the backup gateway and bigger server come when sales justify them (sections 6 and 26).
> - Timeline is now about 16 weeks to public launch, and the budget is updated (section 26).

### How priorities are marked

| Label | Meaning |
|---|---|
| Must | Needed for launch. The store should not go live without it. |
| Should | Important. Build for launch if time allows, otherwise in the phase shown. |
| Could | Nice to have. Planned for a later phase. |
| P1 / P2 / P3 | Phase 1 = launch (about 16 weeks). Phase 2 = months 1 to 4 after launch. Phase 3 = month 5 onwards. |

> **About numbers in this document**
>
> Prices for hosting, services, couriers and developers are indicative ranges for India as of December 2026, and they change often. Confirm each one at the time of purchase. Legal and tax notes are guidance, not legal advice: review them with your CA and a lawyer.

## Contents

| # | Section | About | Page |
|---|---|---|---|
| 01 | Executive summary | the plan on one page | 4 |
| 02 | Where Shiva Jewel is today | facts, gaps, problems to solve | 5 |
| 03 | Goals and success metrics | KPIs and targets | 6 |
| 04 | Competitor study: Reba Aura | their gaps, our answers | 7 |
| 05 | Who we are building for | personas and internal users | 9 |
| 06 | Scope and phases | lean launch, phase 2, phase 3 | 10 |
| 07 | Technology decision | MERN-style stack, options compared | 11 |
| 08 | Hosting, server and deployment | Hostinger VPS, Cloudflare, backups | 14 |
| 09 | System architecture and integrations | how the pieces connect, costs | 18 |
| 10 | Order, payment and stock integrity | the five promises | 20 |
| 11 | Refunds, returns and the money ledger | no double or fake refunds | 23 |
| 12 | Security | rules, testing, incident plan | 25 |
| 13 | Sitemap and catalogue structure | pages, categories, jewellery rules | 27 |
| 14 | Customer-facing requirements | every page and feature | 30 |
| 15 | Key user flows and order lifecycle | journeys and statuses | 37 |
| 16 | UI and UX design guidelines | brand, rules, wireframes | 40 |
| 17 | Admin and operations requirements | back office, staff screens, packing | 43 |
| 18 | Data model: what the database stores | records and personal data | 45 |
| 19 | Non-functional requirements | speed, uptime, monitoring | 46 |
| 20 | Legal, tax and compliance (India) | GST, PAN, e-commerce rules, DPDP | 48 |
| 21 | Store policies | shipping, COD, returns, refunds | 50 |
| 22 | Testing and QA plan | bad-case tests, launch criteria | 51 |
| 23 | Launch plan | checklist and sequence | 55 |
| 24 | Growth after launch | channels and festive calendar | 56 |
| 25 | Team, roles and timeline | 16-week plan | 57 |
| 26 | Budget estimate | lean launch, monthly, per order | 59 |
| 27 | Risks and mitigations | what could go wrong | 61 |
| 28 | Decisions for the partners | decisions + next steps | 62 |
| A | Glossary | technical words in plain language | 64 |
| B | Senior developer's checklist: point-by-point review | agreed, adapted, corrected | 66 |
| C | Tools and services | the stack and its costs | 70 |
| D | Product data template and size guides | catalogue spreadsheet | 71 |
| E | Server setup checklist | first-weeks technical setup | 72 |
| F | Runbooks | what to do when things break | 73 |
