# Section 25 · Team, roles and timeline

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 57 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Who does what, the 16-week plan to public launch, and the contract terms that keep the business in control of its own store.

### Roles

| Role | Responsible for | Who |
|---|---|---|
| Owner | Final decisions, pricing, product selection, refund approvals, sign-off | Shiva Jewel owner |
| Partner / project lead | Runs the project week to week, coordinates the developer, tracks this PRD, tests, second approver for refunds | To decide (section 28) |
| Lead developer | Storefront, Medusa backend, integrations, server and deploys, tests, documentation, runbooks; monthly retainer after launch | A full-stack TypeScript developer (Next.js, Node.js, PostgreSQL) with a live e-commerce build. Medusa experience is a strong plus. |
| Reviewer | Independent review of payment, refund, stock and security code before launch, about 2–3 days of work | A second senior developer, for example the one who wrote the checklist |
| UI / UX designer | Wireframes, visual design for mobile and desktop, design handover | Freelancer; sometimes the developer's partner |
| Photo and video | Product shoots to the standard in section 16 | In-house with a lightbox setup, or a freelancer |
| Catalogue person | Product data sheet (Appendix D), uploads, content pages | In-house |
| Operations / packer | Daily routine (Flow G), packing screen, returns QC, WhatsApp support | In-house; hire at about 15 orders a day |
| CA, lawyer, security tester | GST and invoices; policy pages and the 2027 rule changes; formal security test (VAPT) | Existing CA; lawyer for a one-off review; CERT-In-empanelled auditor (decision 5) |

### 16-week timeline

*(Gantt chart. The bars are drawn in the PDF on page 57 and are not in this text copy; only the workstreams and milestone markers are listed. Weeks 1–16, then 17–18.)*

| Workstream | Milestone marker in the chart |
|---|---|
| Decisions, contract, accounts, KYC | M1 |
| Servers, Cloudflare, backups (App. E) | |
| UX and visual design | M2 |
| Photos, videos, product data | |
| Payments, stock, ledger, refunds | |
| Storefront: pages to checkout | |
| Shipping, OTP, WhatsApp, GST | M3 |
| Admin and staff screens, roles | |
| Catalogue upload, content pages | |
| Testing: bad cases, load, security | M4 |
| Acceptance, fixes, training | |
| Soft launch → public launch | M5, M6 |
| Hypercare, Phase 2 planning | |

| Milestone | End of week | Done when |
|---|---|---|
| M1 | 2 | Decisions in section 28 taken; developer contract signed; server and domain bought; all KYC and registrations submitted |
| M2 | 4 | Designs for all key screens signed off by owner and partner |
| M3 | 11 | All Phase 1 features working on staging with test payments and shipping |
| M4 | 13 | Launch criteria in section 22 met: T01–T42, load test, restore drill, security scan and review; owner sign-off |
| M5 | 15 | Soft launch: 20+ real orders from friendly customers |
| M6 | 16 | Public launch announced on YouTube, Instagram and WhatsApp |

> **The usual causes of delay**
>
> Not the code: product photos and data. Start the shoot in week 3 and aim for 30–40 finished products a week. Account approvals (Razorpay, Shiprocket, WhatsApp) are the second cause, which is why they start in week 1.

### Contract terms that protect the business

- **Ownership**
  - Code lives in the business's GitHub organisation from day 1; the developer is a member, not the owner.
  - The contract assigns all code, designs and documents to the business (IP assignment) on payment.
  - Every service account is in the business's name; secrets live in the business's password manager, never in the code.
  - The developer's access can be removed in minutes.
- **Payment and acceptance**
  - A fixed price against this PRD, paid by milestone (for example 15% at M1, 15% at M2, 30% at M3, 25% at M4, 15% after 30 days live).
  - A milestone counts as done when its tests pass on staging and the owner signs off.
  - Documentation, runbooks and a handover session are deliverables, not extras.
  - A 30–60 day bug warranty after launch, then a monthly retainer with response times.

> **Ownership rule**
>
> Every account is registered in the business's name and email, with the owner as admin: domain, Hostinger, Cloudflare, GitHub, Razorpay, Cashfree, Shiprocket, MSG91 (if added), Meta and WhatsApp, Google, Sentry and the password manager. Developers get their own logins, which can be removed. No shared passwords.
