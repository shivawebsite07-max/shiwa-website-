# Appendix B · Senior developer's checklist: point-by-point

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 66 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

review Every point in the checklist, checked against vendor documentation and Indian rules as of December 2026, with what this PRD does about it. The checklist is strong: most points are adopted as written. Where it suits a business that sells real gold, or costs more than launch needs, it is adapted or moved to later. A few facts have changed and are corrected.

- **Agree**: 3)
- **adopted as written**: Corrected
- a fact has changed
- Adapted
- adopted in a cheaper or better-fitting form
- Not now
- applies to real gold or silver only (Phase

### 0 · Principles

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Five promises: no lost orders, no double charges, no piece sold twice, no leaked data, quick recovery | Agree | Each promise is mapped to its tests in section 10. |
| The real risk is in payment, order and refund logic | Agree | Sections 10–11 and an independent code review before launch. |
| Mention Shopify honestly | Agree | Option C in section 7, with its trade-offs. |

### 1 · Hostinger and the server

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Avoid shared or Business hosting for Node.js: apps are put to sleep | Agree | Confirmed in Hostinger's own documentation. VPS only (section 8). |
| KVM VPS in Mumbai | Agree | Hostinger lists an "India" location without naming the city; confirm it in hPanel when buying. |
| KVM 4 for production; KVM 1 or 2 for staging | Adapted | One KVM 2 at launch, running production and an on-demand staging copy, sized for about 100 shoppers at once. Upgrade in place (about 10 minutes) when monitoring says so: KVM 4, then KVM 8 (section 8). |
| Free backups are weekly only. Add nightly dumps, WAL archiving, encrypted off-site copies and a timed restore drill. | Agree | Confirmed weekly. Continuous WAL + nightly dumps to Cloudflare R2 (free tier, no download fees) instead of B2. Restore drill T28. |
| Domain at Hostinger, DNS on Cloudflare, ports 80/443 open only to Cloudflare | Agree | Section 8. Also: payment and courier webhook paths are excluded from Cloudflare's bot checks, or webhooks would be blocked. |
| Hardening: SSH keys, no root login, ufw, fail2ban, auto-updates, non-root containers, no public database or Redis | Agree | Section 8 and Appendix E. Added: NTP time sync with Indian time servers (CERT-In). |
| Docker Compose + GitHub Actions, or Coolify / Dokploy | Agree | Compose + Actions. Coolify or Dokploy optional: they use memory on a small server. |
| One server is a single point of failure | Agree | Accepted at launch only with a practised restore. The growth path in section 8 ends in an always-on multi-server setup. |
| Email via SES, Resend or Postmark, with SPF, DKIM and DMARC | Adapted | Resend or Brevo free plans at launch; SES when volume grows (section 8). |

### 2 · Stack

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| TypeScript; Next.js App Router + Tailwind | Agree | Section 7; starting from Medusa's MIT-licensed Next.js storefront. |
| Medusa v2 (checklist mentions v2.19) | Corrected | Medusa is right, but v2.19 is out of date: v2.25 is current (December 2026), with a new version every 3–5 weeks. Pin one; upgrade quarterly on staging. |
| Check for a Razorpay plugin for Medusa | Corrected | There is no official Razorpay or Cashfree module. Community Razorpay plugins are young, and one needs v2.23 or later. We write a small module, or fork one and review every line. |
| PostgreSQL | Agree | Replaces MongoDB from "MERN"; Medusa requires it. |
| Redis + BullMQ | Agree | Medusa's Redis modules handle events, workflows and locks; BullMQ for our own jobs. |
| Meilisearch | Adapted | Medusa's official Meilisearch guide is deprecated. Launch on PostgreSQL search plus a synonym list; add Meilisearch at about 2,000 products. |
| ImageKit or Cloudinary | Adapted | Images in R2, resized by Next.js and cached by Cloudflare: about ₹0. ImageKit's free plan is the fallback. |
| Razorpay, with Cashfree as backup | Adapted | Cashfree account opened at launch, integrated in P2 (decision 6). |
| Shiprocket with insurance, plus a valuables courier | Adapted | Shiprocket with shipment protection for parcels worth ₹2,500+. A valuables courier only for a future real-gold range. |
| MSG91 or Gupshup + WhatsApp API; start DLT early | Adapted | OTPs go by WhatsApp at launch: less than half the cost of SMS, and no DLT needed. SMS via MSG91 only if WhatsApp misses too many customers. |
| Sentry, Better Stack, Uptime Kuma | Adapted | Sentry + UptimeRobot or Better Stack, all on free plans. Uptime Kuma on our own server can't report that server being down, so the monitor runs outside it. |
| GA4, Meta Pixel + CAPI, Clarity | Agree | Loaded only after consent. |
| Vitest, Playwright, k6 | Agree | Plus OWASP ZAP for the automated security scan. |

### 3 · Jewellery-specific

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Price from the daily metal rate | Not now | Shiva Jewel sells imitation jewellery at fixed prices. Built as a Phase 3 module if real gold or silver is added (section 13). |
| GST: 3% + 5% on making charges (Tally) vs 3% on the whole invoice (Busy) | Corrected | When a jeweller sells its own jewellery, 3% applies to the full value, making charges included. 5% is for job work on someone else's gold. Imitation jewellery (HSN 7117) is also 3%. The CA confirms. |
| Per-piece records: HUID, weights, certificates (IGI, GIA, SGL) | Adapted | Now: numbered tags and weights per piece at packing (section 11). HUID and certificate fields wait, empty, for Phase 3. |
| Silver HUID from 1 September 2025, if hallmarked | Agree | Correct: silver hallmarking is voluntary, and a hallmarked piece needs a HUID. It applies only if a piece is real silver; ask the owners about 925 pieces. |
| BIS registration | Not now | Not needed for imitation jewellery, which must not carry hallmark-like marks. Needed for gold in Phase 3. |
| PAN above ₹2 lakh (Rule 159, Income-tax Rules 2026) | Agree | Correct. Rule 159 replaced Rule 114B on 1 April 2026; Form 97 is the alternative to PAN (CO-16). |
| Section 269ST cash ban | Corrected | Same limit (₹2 lakh or more in cash), but it is now section 186 of the Income-tax Act 2025. |
| Cap COD at ₹25,000–50,000 | Adapted | ₹5,000 cap: our orders are mostly ₹1,500–5,000, and refused COD parcels cost money. Adjustable in admin. |
| Options and customisation | Agree | Sizes, lengths and variants; made-to-order lead times; customised pieces not returnable. |
| Rich media and trust signals | Agree | A video on every product; honest disclosures; 360° view and AR in Phase 3. |

### 4 · Features

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Launch, later and admin feature lists | Adapted | Launch keeps everything that protects money and data. Wishlist, reviews (built in month 1), cart reminders and back-in-stock alerts move to P2. The metal-rate panel moves to P3. Admin gains an audit log, refund approvals, a review queue, an exceptions dashboard and packing, QC and counter-sale screens (section 17). |

### 5 · Orders, stock and scale

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Atomic reservation SQL; 50 simultaneous checkouts test | Agree | Section 10 and T07. Added T42 for counter sales racing online payments. |
| Trust webhooks, not the browser | Agree | Plus our own webhook event log, because Medusa doesn't de-duplicate by event ID. Razorpay needs a reply within 5 seconds and disables a webhook after 24 hours of failures. |
| Reconciliation every 15 minutes | Agree | Section 10, with results on the exceptions dashboard. |
| Fixed order statuses | Agree | Allowed status moves are listed in section 10. |
| Cache rules; background queues | Agree | Section 10. |
| PgBouncer and indexes | Agree | Section 10. |
| k6 load test at 3–5× peak | Agree | T40 at the 100-shopper launch target, raised to find the breaking point; it also decides when to upgrade. |

### 6 · Refunds and returns

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Refund statuses and idempotency keys | Agree | Section 11; T36. |
| Database rule: refunds never exceed the amount paid | Agree | Enforced by a database rule, not just code. |
| Append-only money ledger | Agree | Section 11. |
| Two-person approval | Adapted | Two people above ₹2,500; one person below, always logged. That suits a small team (decision 13). |
| Swapped-piece checks: weight, HUID, certificate, video | Adapted | Numbered tamper tags, weight, photos, and video above ₹2,000. HUID and certificate checks come with real metal. |
| COD refunds via penny drop | Adapted | Store credit first. At launch, UPI or bank refunds are paid by the owner after checking the account. Automated penny drop later (priced on request by Razorpay). |
| Refund policy shown before payment | Agree | Summary on the checkout page (section 11). |

### 7 · Security and compliance

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Hosted checkout; prices calculated on the server; ownership checks | Agree | Section 12; T33 and T34. |
| OTP limits + Turnstile | Agree | Cloudflare's free plan allows only one rate-limit rule, so limits are also built into the app, plus an OTP spending alert. |
| Admin behind Cloudflare Access, 2FA, roles, audit log | Corrected | All adopted, but Medusa's free edition has no staff roles (RBAC is an enterprise feature). We build a simple role layer (AD-11). |
| Coupon abuse; Zod validation, ORM, CSP, HSTS, secure cookies | Agree | Section 12; coupon race test T35. |
| Secrets, dependency updates, logging | Agree | Logs kept for 1 year: DPDP asks for at least a year, CERT-In for 180 days. |
| CERT-In-empanelled penetration test | Adapted | Automated scan and independent code review mandatory before launch. Formal VAPT before launch if the budget allows, otherwise before the first festive sale (decision 5). |
| Incident plan: CERT-In 6 hours, logs 180 days, DPDP breach reporting, most DPDP duties from 13 May 2027 | Agree | Correct. DPDP: tell affected people and the Board without delay, with a detailed report within 72 hours. Runbook 6. |
| Consumer-protection rules | Agree | Plus newer rules: the E-Commerce Amendment Rules 2026 (from 1 January 2027) and Legal Metrology declarations on listings (section 20). |

### 8 · Handover

| Checklist point | Verdict | What the PRD does |
|---|---|---|
| Staging; Playwright tests including bad cases; k6; Lighthouse | Agree | Section 22; T01–T42. |
| Timed restore; alerts | Agree | T28; technical and business alerts (section 19). |
| Runbooks: Razorpay down, site down, suspicious orders | Agree | Appendix F has eight runbooks, including these three. |

> **What the checklist missed, now added to this PRD**
>
> - Business-owned code, IP assignment and milestone acceptance (section 25)
> - Webhook paths excluded from Cloudflare bot checks (section 8)
> - Stock sold across the shop counter (AD-21, T42)
> - GST invoices and credit notes, gap-free numbering, 72-month records, e-way bills above ₹50,000 (sections 17 and 20)
> - E-Commerce Amendment Rules 2026: 30-day prior price, country of origin, consumer helpline, yearly dark-pattern audit (section 20)
> - Legal Metrology declarations on every listing (section 20)
> - Money stored as whole paise (section 18)
> - Location data stripped from customer photo uploads (section 12)
> - Business alerts, such as no orders in 3 hours or a spike in payment failures (section 19)
> - Guest order tracking shows the address only after OTP (TR-01)
> - Medusa upgrade policy (section 7)
> - A spending cap on OTP messages, against OTP fraud (section 12)
> - Clock sync with Indian time servers (section 8)
> - Data-retention schedule (section 19)
> - Chargeback evidence packs (section 11)
> - Switches to turn off COD or pause checkout without a deploy (AD-22)
> - The uptime monitor must run outside our server
> - WhatsApp utility messages are charged since October 2026 (budget)
> - A costed, step-by-step growth path from one server, with triggers and "built to move" rules (section 8)
