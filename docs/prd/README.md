# PRD v2.1: text copies for searching

`PRD-v2.1.pdf` (20 Dec 2026, 74 pages) is the **source of truth**. The `.md` files here are plain-text copies,
one per section, so Claude and people can search them (for example `grep -rn "CO-07" docs/prd`).
If a copy and the PDF ever differ, the PDF wins: fix the copy.

How the copies were made (Phase 1, Task 1.1): `pdftotext -layout`, then a conversion script, then hand fixes.
Tables are markdown tables. Diagrams, wireframes and the timeline chart are written out as lists, and say so.
The wording was not changed. Checks run on 21 Dec 2026:
- every requirement ID (137) and every test T01–T42 in the PDF is in the copies, with the same priority and phase;
- a word-by-word count against the PDF text: the only words not carried over are repeated table headers
  (printed again at the top of a new page), the letter-spaced callout titles (now normal case) and the page footers.

| File | PDF page |
|---|---|
| [Cover, how to read this document, and contents](00-cover-and-how-to-read.md) | 1–3 |
| [Section 01 · Executive summary](01-executive-summary.md) | 4 |
| [Section 02 · Where Shiva Jewel is today](02-where-shiva-jewel-is-today.md) | 5 |
| [Section 03 · Goals and success metrics](03-goals-and-success-metrics.md) | 6 |
| [Section 04 · Competitor study: Reba Aura](04-competitor-study-reba-aura.md) | 7 |
| [Section 05 · Who we are building for](05-who-we-are-building-for.md) | 9 |
| [Section 06 · Scope and phases](06-scope-and-phases.md) | 10 |
| [Section 07 · Technology decision](07-technology-decision.md) | 11 |
| [Section 08 · Hosting, server and deployment](08-hosting-server-and-deployment.md) | 14 |
| [Section 09 · System architecture and integrations](09-system-architecture-and-integrations.md) | 18 |
| [Section 10 · Order, payment and stock integrity](10-order-payment-and-stock-integrity.md) | 20 |
| [Section 11 · Refunds, returns and the money ledger](11-refunds-returns-and-the-money-ledger.md) | 23 |
| [Section 12 · Security](12-security.md) | 25 |
| [Section 13 · Sitemap and catalogue structure](13-sitemap-and-catalogue-structure.md) | 27 |
| [Section 14 · Customer-facing requirements](14-customer-facing-requirements.md) | 30 |
| [Section 15 · Key user flows and order lifecycle](15-key-user-flows-and-order-lifecycle.md) | 37 |
| [Section 16 · UI and UX design guidelines](16-ui-and-ux-design-guidelines.md) | 40 |
| [Section 17 · Admin and operations requirements](17-admin-and-operations-requirements.md) | 43 |
| [Section 18 · Data model: what the database stores](18-data-model-what-the-database-stores.md) | 45 |
| [Section 19 · Non-functional requirements](19-non-functional-requirements.md) | 46 |
| [Section 20 · Legal, tax and compliance (India)](20-legal-tax-and-compliance-india.md) | 48 |
| [Section 21 · Store policies](21-store-policies.md) | 50 |
| [Section 22 · Testing and QA plan](22-testing-and-qa-plan.md) | 51 |
| [Section 23 · Launch plan](23-launch-plan.md) | 55 |
| [Section 24 · Growth after launch](24-growth-after-launch.md) | 56 |
| [Section 25 · Team, roles and timeline](25-team-roles-and-timeline.md) | 57 |
| [Section 26 · Budget estimate](26-budget-estimate.md) | 59 |
| [Section 27 · Risks and mitigations](27-risks-and-mitigations.md) | 61 |
| [Section 28 · Decisions for the partners](28-decisions-for-the-partners.md) | 62 |
| [Appendix A · Glossary](appendix-a-glossary.md) | 64 |
| [Appendix B · Senior developer's checklist: point-by-point](appendix-b-senior-developer-s-checklist-point-by-point.md) | 66 |
| [Appendix C · Tools and services](appendix-c-tools-and-services.md) | 70 |
| [Appendix D · Product data template and size guides](appendix-d-product-data-template-and-size-guides.md) | 71 |
| [Appendix E · Server setup checklist](appendix-e-server-setup-checklist.md) | 72 |
| [Appendix F · Runbooks: what to do when things break](appendix-f-runbooks-what-to-do-when-things-break.md) | 73 |
