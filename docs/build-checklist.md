# Build checklist: the whole store, phase by phase

Made from `docs/prompt-book/Shiva-Jewel-Build-Phases-and-Claude-Prompts.md` (Part B phase map, every task and
every phase gate). Status as of **28 Dec 2026**. Update it at the end of every task, together with PROGRESS.md.
What earlier tasks left for a later one: `docs/later.md`.

Key: `[x]` done · `[~]` partly done or paused · `[ ]` not started

Order of work (Prompt Book B.1): 0 → 1 → 2A → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 2B → 12 → 13 → 14 → 15,
then 16 and 17 after launch.

| Phase | Name | Status |
|---|---|---|
| 0 | Groundwork | Done (gate passed 21 Dec 2026) |
| 1 | Repository and local foundation | Done (gate passed 21 Dec 2026; branch protection on 22 Dec 2026) |
| 2A | Cloudflare, coming-soon site, email, tunnel | Code done; **gate failed 22 Dec 2026**, stays open (needs the domain) |
| 3 | Catalogue and data model | Done (gate passed 23 Dec 2026; dummy products accepted until Phase 13). **Audit 25 Dec 2026: its findings are corrected**, `docs/reviews/phase-1-5-audit.md` |
| 4 | Customer identity and privacy | Done (gate passed 23 Dec 2026; real WhatsApp in Phase 10). **Audit 25 Dec 2026: its findings are corrected**, `docs/reviews/phase-1-5-audit.md` |
| 5 | Cart, pricing, GST, promotions, shipping, COD | Done (gate passed 23 Dec 2026; CA's answers before Phase 8). **Audit 25 Dec 2026: its findings are corrected** (T33 and T35 with Phase 6), `docs/reviews/phase-1-5-audit.md`. **Second audit 26 Dec 2026: gate failed on T35, corrected the same day** (ADR 0033), `docs/reviews/phase-1-5-second-audit.md` |
| 6 | Payments and order integrity | Done (gate passed 26 Dec 2026, in `main`; a real webhook in 2B.2) |
| 7 | Refunds, returns and the money ledger | Done (gate passed 27 Dec 2026, in `main`; real disputes and payouts in 2B.2 and 14.4) |
| 8 | GST invoices, credit notes and compliance data | All three tasks built (28 Dec 2026); review and gate still open; a CA looks at it before launch |
| 9–17 | Everything else | Not started |

---

## Phase 0 · Groundwork (PRD M1)

Owner actions (0-a to 0-h)
- [x] 0-a Decisions 1–24 agreed and recorded (`docs/decisions.md`)
- [~] 0-b "What we still need" list: dummy values for now (GSTIN, legal name, grievance officer, hours, 925 silver)
- [x] 0-c Accounts created, credentials in Bitwarden, 2FA on (GitHub stays on the personal account, owner choice)
- [~] 0-d Domain: **not bought yet** (owner decision: domain last). Server only in Phase 2B
- [~] 0-e CA confirmation of GSTIN, HSN 7117 at 3%: deferred by owner (Q13; no CA yet, needed before launch)
- [x] 0-f Lawyer booked; policy drafts reached the lawyer (21 Dec 2026)
- [~] 0-g First 20 products: **dummy** products 9001–9020 for now; real photos and data before Phase 13
- [ ] 0-h Independent reviewer shortlisted (needed in Phases 4, 6, 7, 11 and 14)

Tasks
- [x] 0.1 Decisions recorded
- [x] 0.2 Policy page drafts for the lawyer (8 drafts in `content/policies/`)
- [x] 0.3 WhatsApp templates drafted (16 in `docs/whatsapp-templates.md`); submitting waits for Meta verification
- [x] 0.4 Product data sheet, checker tool and its tests

Gate
- [x] Decisions 1–24 recorded (partner signature Q14 still pending)
- [x] Accounts in Bitwarden with 2FA
- [x] Razorpay, Shiprocket, Meta/WhatsApp applications submitted (owner-reported)
- [x] Policy drafts sent to the lawyer; templates ready
- [x] Appendix D sheet for 20 products (dummy, by owner choice)

## Phase 1 · Repository and local foundation

Tasks
- [~] 1.0 Developer machine set up (Git, Node 22, pnpm, Docker, GitHub CLI, Claude Code): **not confirmed by owner**
- [x] 1.1 Repository skeleton, CLAUDE.md, PROGRESS.md, requirement tracker, ADR folder
- [x] 1.2 Monorepo: Medusa backend + Next.js storefront
- [x] 1.3 Docker Compose for local development (`pnpm dev:up`)
- [x] 1.4 Test harness: unit, integration on real Postgres/Redis, Playwright
- [x] 1.5 CI on GitHub

Gate
- [x] `pnpm dev:up` starts Postgres, Redis, backend, storefront; admin opens locally
- [x] `pnpm check` and `pnpm test` pass; integration harness runs on real Postgres and Redis
- [x] GitHub Actions on every push and PR; branch protection on `main` (ruleset, 22 Dec 2026)
- [x] CLAUDE.md, PROGRESS.md, requirement tracker, PRD text copies, ADR folder
- [x] Medusa version pinned (ADR 0002); no secrets in the repo; secret scanning on

## Phase 2A · Cloudflare, coming-soon site, email, tunnel (₹0)

Tasks (code and guides)
- [x] 2A.1 Cloudflare and storage: guide `infra/cloudflare/README-2A.md`, live-key guard
- [x] 2A.2 Coming-soon site with policy pages (`apps/coming-soon`), security headers, live build refuses `[DUMMY]`
- [x] 2A.3 Email: Gmail SMTP stand-in for local work, `pnpm email:test`
- [x] 2A.4 Webhook tunnel behind the `/hooks/*`-only gate, `pnpm tunnel:up` / `tunnel:down`
- [x] 2A.5 Sentry, Telegram owner alerts, health checks, UptimeRobot guide

Owner set-up on websites
- [x] Bitwarden with 2FA
- [x] Cloudflare account with 2FA
- [x] R2: 4 private buckets (dev, media, private, backups); backups lifecycle and lock set
- [x] R2 token for the dev bucket, in Bitwarden
- [ ] R2 tokens for media, private and backups (planned when the server is set up)
- [x] Telegram bot created, token rotated, chat id found, both in Bitwarden
- [x] Sentry: organisation, storefront and backend projects, both DSNs in Bitwarden, scrubbing on
- [x] Cloudflare Pages: https://shivajewel.pages.dev live as a **preview**
- [ ] Pages build watch paths (optional, not confirmed)
- [x] Turnstile widget, keys in Bitwarden
- [x] UptimeRobot monitor on the coming-soon site: Up
- [~] Gmail app password: **paused** (Google verification)
- [ ] On your computer: `pnpm alert:test` (Telegram message arrives)
- [ ] On your computer: a Sentry test error arrives
- [x] On your computer: a test upload to the dev R2 bucket (23 Dec 2026)
- [ ] On your computer: `pnpm tunnel:up` once

Gate (original milestone, kept by owner choice on 22 Dec 2026)
- [ ] Domain nameservers on Cloudflare; DNS for apex, www and `dev-api`; SSL settings
- [ ] Coming-soon site live on the real domain with real details; URLs sent to Razorpay, Cashfree and Meta
- [ ] Email domain verified at Resend; SPF, DKIM, DMARC; staff mailboxes
- [~] R2 buckets with scoped tokens; local upload to `dev/` (buckets, dev token and upload done; other tokens left)
- [x] Turnstile widget with test keys for local use
- [~] Tunnel: `/hooks/*` only, one command, live keys refused (done); fixed `dev-api.<domain>` (needs domain)
- [~] Sentry from local dev and Telegram test message (code done, not yet proven on your computer); UptimeRobot done

## Phase 3 · Catalogue and data model

- [x] 3.1 Jewellery product attributes module
- [x] 3.2 Taxonomy, codes, URLs and redirects
- [x] 3.3 Bulk CSV import (Appendix D)
- [x] 3.4 Price history and the 30-day prior price
- [x] 3.5 Listing API with filters, sorts and real stock
- [x] 3.6 Search: product codes, typos and Hinglish

Gate
- [x] `jewellery` module stores all §18 fields; real-metal fields exist but stay empty
- [x] Categories, styles, occasions and filter values seeded idempotently
- [x] Product code generator and validator; URL handles; 301 redirect table
- [x] CSV import: validation report, dry run, images to R2, idempotent re-import
- [x] Price history on every change; API returns `prior_price_30d`
- [x] Store API: filters, sorts, out-of-stock last, real stock; product detail with disclosure line
- [x] Search API: code lookup (T01), typos and Hinglish (T02), suggestions, zero-result logging
- [x] 20 products imported locally, images in R2 under the dev prefix (dummy products, accepted until Phase 13)
- Later, as planned: AD-02 low-stock alert (11.4) and stock change history (11.2); PL-06 banner and texts (11.4, 13)

## Phase 4 · Customer identity and privacy

- [x] 4.1 Message sender: email, and WhatsApp to the test inbox (real WhatsApp moved to Phase 10)
- [x] 4.2 Login with a code by email or phone, as a Medusa auth provider
- [x] 4.3 Ownership guard and the route sweep test
- [x] 4.4 Addresses and pincode lookup
- [x] 4.5 Consent records, preferences and account deletion

Gate
- [x] OTP: hashed codes, 5-minute validity, 5 attempts, Indian numbers only
- [x] Limits per number, IP and day; Turnstile checked on the server; daily OTP spend cap (T21, T37)
- [x] Phone login (real WhatsApp in Phase 10); guest carts; guest becomes customer after OTP; addresses with pincode lookup
- [x] Ownership guard on every customer-data route, with a sweep test (T34)
- [x] Consent records with history; preferences API
- [x] "Delete my data" (T25); keeping invoices is tested again in Phase 8, when they exist
- [x] Independent reviewer run on auth and ownership (findings fixed: `docs/reviews/phase-4-gate.md`)

## Phase 5 · Cart, pricing, GST, promotions, shipping and COD

- [x] 5.1 Store settings and switches module
- [x] 5.2 GST tax provider (rates still to be confirmed by the CA, Q13)
- [x] 5.3 Shipping options, delivery promises and same-day rules
- [x] 5.4 COD rules engine and the PAN rule
- [x] 5.5 Promotions, coupons and the prepaid saving
- [x] 5.6 One source of truth for totals

Gate
- [x] Settings module with every value from `docs/decisions.md`, admin page, audit trail
- [~] GST 3% inclusive; CGST + SGST in Delhi, IGST elsewhere (built; a CA confirms before launch)
- [x] Standard shipping (free above threshold, else ₹79); same-day for NCR before 1 pm
- [x] COD rules: max value, blocked pincodes/numbers, refusal count, never at ₹2 lakh+; COD fee
- [x] Prepaid saving only for online payment; total recomputed on method change
- [x] Coupons with per-customer limits and atomic counting (T35); clear errors (T08)
- [x] `computeCheckoutTotals()` single source of truth; client total ignored and logged (T33); PAN above ₹2 lakh (T13)
- [x] Gift wrap never pre-ticked; free-shipping progress data

## Phase 6 · Payments and order integrity (core of PRD M3)

- [x] 6.1 Design first: checkout, hold and confirmation (ADR 0024 written, the owner agreed)
- [x] 6.2 Razorpay payment module provider (ADR 0025; nobody can pay before 6.4 and 6.5)
- [x] 6.3 Webhook endpoint, event log and queue processing (ADR 0026; no real message yet: Razorpay doesn't deliver to the quick tunnel, see 2B.2)
- [x] 6.4 Stock holds and the expiry job (ADR 0027)
- [x] 6.5 Order confirmation and the ops status machine (ADR 0028)
- [x] 6.6 Payment failure, retries, double payment and late payment (ADR 0028; the money is sent by 7.2)
- [x] 6.7 Reconciliation jobs (ADR 0029, runbook 4)
- [x] 6.8 COD flow, cancellation before dispatch and counter-sale API (ADR 0030)
- [x] 6.9 Bare test page to pay locally (temporary; ADR 0031). Scenarios 1 to 10 of `docs/payment-test-script.md` done (26 Dec 2026)

Gate
- [x] Checkout design ADR approved by you (24 Dec 2026) and read by the independent reviewer (25 Dec 2026)
- [x] Razorpay provider: order for the server amount, status fetch, webhook mapping; refunds go through our own engine (ADR 0035)
- [x] Stock holds: atomic, expire, released every minute (T07, T42)
- [x] Webhook: signature check, unique event log, fast 200, queue processing (T29, T39)
- [x] Confirm-order in one transaction; amount and currency checked (T09, T33); faults 1a, 1b and 2 of the review corrected (ADR 0032)
- [x] Status machine with history; unpaid orders close at 60 minutes (T12); fault 6 of the review corrected
- [x] Failure and retry make one order (T10); closed browser still confirms (T11); crash recovers (T31); faults 4, 8 and 9 of the review corrected
- [x] Second payment auto-refunded (T30); late payment after sale auto-refunded (T32)
- [x] COD: placed → confirm/cancel → auto-cancel at 24 h (T14); cancel before dispatch sends the refund (OP-04)
- [x] Reconciliation jobs write exceptions and alert
- [x] Counter sale racing an online payment: only one wins (T42)
- [x] Real Razorpay **test** payment locally: scenarios 1 to 10 done (26 Dec 2026). The webhook through the tunnel moved to 2B.2: Razorpay delivers nothing there. **Gate PASSED in the fourth run** (`docs/reviews/phase-6-gate.md`)

## Phase 7 · Refunds, returns and the money ledger

- [x] 7.1 The money ledger
- [x] 7.2 Refund engine with approvals and idempotency
- [x] 7.3 COD refunds, store credit and payouts
- [x] 7.4 Returns, packing record and QC
- [x] 7.5 Disputes, settlement import and daily money checks

Gate
- [x] Ledger append-only (trigger), balances, monthly CSV
- [x] Refunds can never exceed the captured amount, even at the same time (T36)
- [x] Refund lifecycle with one idempotency key reused on every retry
- [x] Approval rules (single approver up to the limit, two people above; COD refunds by the owner). Which login is the owner's: Task 11.1
- [x] Razorpay refunds, refund webhooks, hourly stuck-refund job. First two real ones, with test money: 28 Dec 2026
- [x] COD refunds: store credit first; UPI/bank payout recorded with UTR; bank details encrypted then deleted
- [x] Store credit issued and redeemed through the ledger
- [x] Returns within the window (T18), photos/video, exchange / credit / refund. Pages: Task 13.3
- [x] Packing record and QC check (T19). Screens: Tasks 11.2, 11.3
- [x] Cancel-before-dispatch refund end to end (T20; the credit note comes in 8.1); dispute evidence pack (invoice: 8.1, courier's proof: 9.3)
- [x] Review C.5: 22 faults found and corrected (`docs/reviews/phase-7-review.md`, ADR 0039)
- [x] Gate run C.4: PASSED on 27 Dec 2026 (`docs/reviews/phase-7-gate.md`)

## Phase 8 · GST invoices, credit notes and compliance data

- [x] 8.1 Invoice and credit note numbering and data
- [x] 8.2 Invoice PDFs, delivery and exports
- [x] 8.3 Retention and erasure jobs

Gate
- [x] Gap-free invoice numbers per financial year, at most 16 characters, concurrency test
- [~] Invoice PDF with all GST details, made by a job, private storage, owner-only download. Real R2: 2B.2. By email: 10.1
- [x] Credit notes with their own gap-free series
- [~] Monthly GST export and invoice register CSV. The sheet "refunds" leaves out refunds from Razorpay's dashboard
- [~] E-way bill flag above ₹50,000 (the staff don't see it yet); COD and PAN data where needed
- [x] Daily retention jobs; anonymised orders keep invoices (T25)
- [x] Review C.5: 15 findings, none critical, not corrected yet (`docs/reviews/phase-8-review.md`)
- [ ] Gate run C.4: FAILED on 28 Dec 2026, to be repeated after the corrections (`docs/reviews/phase-8-gate.md`)

## Phase 9 · Shipping and fulfilment

- [ ] 9.1 Shiprocket client and serviceability
- [ ] 9.2 Shipments, labels, pickups and the packing hand-off
- [ ] 9.3 Tracking webhooks, NDR, RTO and reverse pickups

Gate
- [ ] Shiprocket client (token, serviceability, order, AWB, label, pickup, cancel, tracking, returns) via the queue
- [ ] Pincode check uses real serviceability and COD availability, cached (T05)
- [ ] Tracking webhook verified and idempotent; status mapped to the status machine (T16)
- [ ] NDR choices, daily NDR list (T17); RTO and restock; COD refusal counted
- [ ] Reverse pickup booked when a return is approved
- [ ] Hourly sync, 48 h stuck alert, daily COD remittance check
- [ ] Same-day manual booking; e-way bill flag passed on
- [ ] Shipment protection for parcels of ₹2,500 or more

## Phase 10 · Notifications: WhatsApp, email and owner alerts

- [ ] 10.0 From Task 4.1: real WhatsApp sender, `POST /hooks/whatsapp` with Meta's signature check, WhatsApp login switched on
- [ ] 10.1 Notification dispatcher and providers
- [ ] 10.2 Inbound WhatsApp actions: COD confirm and NDR choices

Gate
- [ ] Event → channel matrix from §14.14; marketing only with consent
- [ ] WhatsApp, email (Resend) and Telegram providers
- [ ] Message log, retries, failed jobs and alerts, daily cost counter
- [ ] COD Confirm/Cancel buttons and NDR choices work end to end (T14, T17)
- [ ] Order confirmation on WhatsApp and email within 1 minute (OP-02)

## Phase 11 · Admin, staff roles, audit log, operations (PRD M3 complete)

- [ ] 11.1 Staff roles and the admin access layer
- [ ] 11.2 Audit log
- [ ] 11.3 Phone-friendly operations screens
- [ ] 11.4 Store content, reports and exports

Gate
- [ ] Owner and staff roles; deny by default on every `/admin/*` route (T22)
- [ ] Append-only audit log; owner can view and export
- [ ] Screens: packing, QC, sold in store (T24), refund approvals, COD call list, review hold, exceptions, switches (T41), content, reconciliation
- [ ] Reports with CSV; low-stock email; failed jobs and webhook views
- [ ] Every screen works on a phone; staff guide written

## Phase 2B · The server: buy, harden, deploy, back up

- [ ] 2B.1 Server hardening as code
- [ ] 2B.2 Production and staging Docker Compose with Caddy
- [ ] 2B.3 Cloudflare for the server
- [ ] 2B.4 Deploy pipeline: GitHub Actions to staging and production
- [ ] 2B.5 Backups and the first restore drill
- [ ] 2B.6 Uptime monitors for the server and the launch cutover plan

Gate
- [ ] SSH by key only; root and passwords off; firewall, fail2ban, updates, Indian time servers, swap
- [ ] Ports 80/443 only from Cloudflare; Postgres and Redis not published
- [ ] Full (strict) SSL, WAF, rate limit, `/hooks/*` rule, Access on admin and staging
- [ ] Production and staging stacks with memory limits, health checks, non-root users
- [ ] Auto deploy to staging; production with your approval; one-command rollback
- [ ] Encrypted continuous backups to R2 plus nightly dump; backup-age alerts
- [ ] T28: timed restore onto a fresh server
- [ ] T38: admin and staging blocked without an Access login
- [ ] Webhooks moved from the tunnel to `staging-api.`

## Phase 12 · Security hardening and observability

- [ ] 12.1 Threat model and security sweep
- [ ] 12.2 Browser security headers, CSP, CORS and cookies
- [ ] 12.3 Logging, Sentry and business alerts (Sentry source maps deferred here from 2A)
- [ ] 12.4 Automated security scans in CI
- [ ] 12.5 Runbooks and incident plan

Gate
- [ ] Threat model with a control and a test for each threat
- [ ] CSP, HSTS, frame-ancestors, CORS, cookie flags, CSRF
- [ ] Zod on every route (enforced by a test); no raw SQL from strings
- [ ] Log redaction proven by a test; request IDs everywhere
- [ ] Business alerts (no orders 3 h, payment failures, backlog, refunds, OTP spend, disk, backup age)
- [ ] ZAP scan in CI; dependency and secret scans clean; SSL Labs grade A
- [ ] 8 runbooks, incident plan and contact sheet

## Phase 13 · Storefront (frontend)

- [ ] 13.1 Design system on top of the starter
- [ ] 13.2 Home, listing, search and product pages
- [ ] 13.3 Cart, checkout, account, tracking and returns UI
- [ ] 13.4 SEO, analytics with consent, performance and accessibility

Gate
- [ ] Design follows PRD §16 (48 px buttons, no early pop-ups, none on checkout)
- [ ] All P1 pages built
- [ ] Checkout matches CO-01..CO-16 with Razorpay Checkout; shows only server totals
- [ ] SEO: metadata, structured data, sitemap, 301s (T26); staging noindex
- [ ] Consent banner; analytics only after consent (T27)
- [ ] Lighthouse mobile ≥ 80 performance, ≥ 90 accessibility; checkout ≤ 2 s (T06)
- [ ] Playwright journeys on mobile and desktop

## Phase 14 · Launch gate (PRD M4)

- [ ] 14.1 The full test matrix (T01–T42)
- [ ] 14.2 Load test with k6
- [ ] 14.3 Pre-review hardening and the reviewer's brief
- [ ] 14.4 Production readiness checklist

Gate
- [ ] No blocker bugs; T01–T42 all pass
- [ ] 20+ real ₹1 test orders: UPI, card, netbanking, COD, one refund, one exchange
- [ ] k6 at 100 shoppers: errors < 1%, checkout p95 < 1.5 s; breaking point recorded (T40)
- [ ] Restore drill under 4 hours (T28)
- [ ] Independent human review done; no high/critical findings; ZAP clean
- [ ] Alerts reach both phones; runbooks walked through; policy pages live; owner and partner sign off

## Phase 15 · Soft launch, public launch and hypercare

- [ ] 15.1 Soft-launch operations kit
- [ ] 15.2 Public launch and hypercare checks
- [ ] M5: soft launch to 50–100 loyal customers, 20+ real orders, issues fixed
- [ ] M6: public launch on YouTube, Instagram, WhatsApp; QR code in the shop
- [ ] 14 days of daily checks logged

## Phase 16 · Phase 2 features (months 1–4 after launch, each when its trigger is met)

- [ ] 16.1 Verified reviews with photos
- [ ] 16.2 Wishlist and back-in-stock alerts
- [ ] 16.3 Abandoned-cart reminders
- [ ] 16.4 Cashfree as the backup gateway (the tunnel already lets `/hooks/cashfree` through)
- [ ] 16.5 Full review queue and exceptions dashboard
- [ ] 16.6 SMS OTP fallback
- [ ] 16.7 Bigger server (KVM 4) and server/worker split
- [ ] 16.8 Referral, loyalty, Google sign-in, Hindi pages, blog, Merchant Center

## Phase 17 · Phase 3 features (month 5 onwards, only when justified)

- [ ] 17.1 Meilisearch
- [ ] 17.2 Real gold or silver module
- [ ] 17.3 Multi-server setup
- [ ] 17.4 PWA, reseller portal, in-store POS and other ideas

---

## Paused or waiting

| Item | Waiting on |
|---|---|
| Domain, DNS, SSL, Resend email domain, `dev-api` tunnel, real-domain coming-soon site | Owner decision: domain last (Phase 2A gate stays open) |
| Gmail app password | Owner passing Google's verification |
| Coming-soon site going live (not preview) | The domain (not chosen or bought yet). Policy wording approved by the owner 22 Dec 2026; a lawyer's check is still recommended |
| Tests on the owner's computer (Telegram, Sentry, tunnel) | Owner's computer set up (Task 1.0) |
| R2 tokens for media, private, backups | Phase 2B |
| WhatsApp templates submission | Meta business verification |
| CA confirmation (list in `docs/later.md`, Task 14.4) | Owner, before launch |
| Partner signature (Q14) | Owner, before Phase 15 |

## Information needed from the owner (never commit private values; public shop details are fine)

| What | Used for | Needed by |
|---|---|---|
| ~~Legal name, entity type, GSTIN (Q6)~~ given and confirmed 22 Dec 2026 | Coming-soon site, invoices | Coming-soon live; invoices in Phase 8 |
| Grievance officer (Q7): name, designation, phone, email given 22 Dec 2026 | Policy pages (law requires it) | Coming-soon live |
| Support and shop hours (Q11): every day, 11 am – 7 pm, given 22 Dec 2026 | Site, policies | Coming-soon live |
| Shop phone, WhatsApp number, support email, address/map link, Instagram, YouTube, consumer-care name | Site footer and policies | Coming-soon live |
| ~~Terms §10 and the 18 policy points~~ drafted by Claude, approved by owner 22 Dec 2026; lawyer's check recommended (5 points) | Policy pages | Before launch |
| Domain name you want (.in and .com) | Everything web and email | When you decide to connect it |
| Any real 925 silver pieces? (Q9) | Product data model | Start of Phase 3 |
| Real first 20 products: data sheet and photos | Catalogue import | Phase 3 (dummy OK); real before Phase 13 |
| CA: GST 3%, HSN 7117, shipping/COD/gift-wrap tax, invoice number format and more (`docs/later.md`, Task 14.4) | Tax and invoices | Before launch |
| Backup person and their role (Q10) | Admin roles | Start of Phase 11 |
| Independent reviewer (0-h) and security review date (Q12) | Reviews and Phase 12/14 | Phase 4 first review; Phase 12 date |
| Partner signature on decisions (Q14) | Records | Before Phase 15 |
