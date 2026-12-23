<div class="cover">
<div class="eyebrow">BUILD PLAN &amp; PROMPT BOOK</div>
<h1 class="title">Shiva Jewel<br>Online Store</h1>
<p class="subtitle">The PRD v2.1, split into build phases with exact milestones, and a ready-to-paste Claude prompt for every phase and every task. Backend, money, data integrity and security come first. The storefront design comes last.</p>
<table class="covertable">
<tr><td><b>Based on</b><br>PRD v2.1 · Lean-launch edition · 20 Dec 2026</td><td><b>This document</b><br>Prompt Book v1.1 · 21 Dec 2026</td><td><b>Stack</b><br>Next.js · Medusa v2 · PostgreSQL · Redis · Hostinger KVM 2 · Cloudflare</td></tr>
</table>
<p class="coverfoot">17 phases · 90+ prompts · every PRD requirement ID and test T01–T42 mapped to a phase</p>
</div>

<div class="pagebreak"></div>

# Contents

| # | Part | What's in it |
|---|---|---|
| A | How to use this book | The working method, the files Claude keeps, the golden rules |
| B | The phase map | All phases on one page, with milestones and tests |
| C | Master prompts | The project brain (CLAUDE.md), session opener, task closer, reviewer, debugger |
| 0 | Groundwork | Decisions, accounts, KYC, policy and template drafts |
| 1 | Repository and local foundation | Monorepo, Docker, TypeScript, tests, CI |
| 2 | Cloudflare now (2A), server before launch (2B) | 2A: coming-soon site, email, webhook tunnel, monitoring, ₹0. 2B: VPS hardened, staging live, backups proven |
| 3 | Catalogue and data model | Jewellery attributes, codes, CSV import, price history, search |
| 4 | Customer identity and privacy | WhatsApp OTP, rate limits, ownership checks, consent, deletion |
| 5 | Cart, pricing, GST, promotions, shipping, COD rules | Every rupee calculated on the server |
| 6 | Payments and order integrity (the core) | Razorpay, stock holds, webhooks, status machine, reconciliation |
| 7 | Refunds, returns and the money ledger | No double refunds, two-person approval, QC, store credit |
| 8 | GST invoices, credit notes and compliance data | Gap-free numbering, PDFs, exports, retention |
| 9 | Shipping and fulfilment | Shiprocket, labels, tracking, NDR, RTO, reverse pickup |
| 10 | Notifications | WhatsApp Cloud API, email, owner alerts, message log |
| 11 | Admin, staff roles, audit and operations screens | Roles, audit log, packing, QC, counter sale, switches, reports |
| 12 | Security hardening and observability | Headers, logs, Sentry, business alerts, scans |
| 13 | Storefront (frontend) | Design system, pages, checkout UI, SEO, analytics, speed |
| 14 | Launch gate: full testing | T01–T42, load test, restore drill, security review |
| 15 | Soft launch, public launch, hypercare | Go-live steps and the first two weeks |
| 16 | Phase 2 features (months 1–4) | Reviews, wishlist, cart reminders, Cashfree, dashboards |
| 17 | Phase 3 features (month 5+) | Meilisearch, real-metal module, multi-server, PWA |
| D | Appendices | Traceability matrix, environment variables, warning signs |

<div class="pagebreak"></div>

# Part A · How to use this book

## A.1 What this book is

Your PRD v2.1 says **what** to build. This book says **in what order** to build it, **how you know a step is finished**, and gives you the **exact words** to give Claude for each step. It assumes you build with **Claude Code** (Claude working inside your code repository, in the terminal, the desktop app or claude.ai/code). The prompts also work in a normal Claude chat, but then you have to copy files back and forth yourself.

The order follows your priority: **backend, functionality, safety and security first; frontend last.** Up to Phase 12 the store works and is safe, but only through APIs, the admin panel and test pages. Phase 13 puts the customer-facing design on top.

<div class="callout">
<b>Two honest warnings before you start</b><br>
1. Claude writes code fast, but it doesn't know your business. It's not responsible for your money. Someone on your side has to read what it produces, run the tests and click through staging. The prompts force tests and reviews at every step, so mistakes show up early.<br>
2. The PRD still asks for a <b>human second developer to review the payment, refund and security code before launch</b> (about ₹10–25K). Keep that. An AI reviewing its own work is helpful, but it's no substitute for an independent person.
</div>

## A.2 The working method (follow it every time)

1. **One task = one Claude session.** Start a fresh session for each task in this book. Long sessions drift and forget the rules.
2. **Paste the Session Opener (C.2) first, then the task prompt.** The opener makes Claude read the project rules, the progress log and the PRD sections for that task.
3. **Let Claude plan before it codes.** Every task prompt asks for a plan first. Read the plan. If it says something you don't understand, ask *"explain this like I'm the shop owner"*. Then reply **"Approved, go ahead"** or correct it.
4. **Claude must run the tests itself** and show you the output. "It should work" isn't done. Done means the tests are green.
5. **Close with the Task Closer (C.3).** Claude updates `PROGRESS.md` and the requirement tracker and commits the work with a clear message.
6. **At the end of each phase, run the Phase Gate prompt.** Don't start the next phase until the gate passes. The gates are the milestones.
7. **Push to GitHub after every task.** If the laptop dies or a session goes wrong, nothing is lost.

## A.3 Files Claude keeps in the repository (its memory)

| File | What it holds | Who updates it |
|---|---|---|
| `CLAUDE.md` | The permanent rules: stack, money rules, security rules, coding style, what never to do. Claude Code reads it automatically at the start of every session. | Created in Phase 1, Task 1.1. Changed only on purpose. |
| `docs/prd/PRD-v2.1.pdf` and `docs/prd/*.md` | Your PRD, plus a text copy split by section so Claude can search it | Phase 1 |
| `PROGRESS.md` | Which phase and task we're on, what's done, what's next, open questions for the owner | Every task (Task Closer) |
| `docs/later.md` | What was postponed, sorted by the task that must do it; what you have already answered; what is still needed from you | Every task |
| `docs/requirements-trace.md` | Every requirement ID (GL-01 … AD-23) and test (T01–T42): status, the code that implements it, the test that proves it | Every task |
| `docs/adr/NNN-*.md` | Architecture Decision Records: one short page per important technical choice and why | Whenever a real choice is made |
| `docs/runbooks/*.md` | The 8 runbooks from Appendix F, filled in with real commands | Phases 2, 12, 14 |
| `.env.example` | Every setting the app needs, with fake values and comments. Real values live only in the password manager and on the server. | Every task that adds a setting |

## A.4 Golden rules (also written into CLAUDE.md)

<div class="grid2">
<div class="box"><b>Money</b><br>Our own tables store money as whole paise (integers). The server recalculates every total. Refunds can never be more than the amount paid, and the database itself enforces that. The ledger is append-only.</div>
<div class="box"><b>Stock</b><br>Stock is reserved in one atomic step, with an expiry. Every race (two buyers, a counter sale against an online buyer) has a test that runs against a real PostgreSQL database.</div>
<div class="box"><b>Payments</b><br>Razorpay's signed webhook (or a server-side fetch from Razorpay) confirms an order. The browser never does. Each event is saved once and processed once. A reconciliation job runs every 15 minutes.</div>
<div class="box"><b>Data</b><br>Every request checks ownership. Logs contain no personal data. The admin panel sits behind Cloudflare Access. Secrets never go in Git.</div>
<div class="box"><b>Docs, not memory</b><br>Claude checks the official docs for the pinned versions of Medusa, Razorpay, Shiprocket and Meta. It must say so when it isn't sure, and never invent an API.</div>
<div class="box"><b>Cost</b><br>No paid service, plan upgrade or new major dependency is added without asking you first. Free tiers first, as the PRD sets out.</div>
</div>

## A.5 How long it takes

The PRD's plan is **16 weeks to public launch** with a capable developer. With Claude doing most of the typing, a developer who reviews carefully can stay inside that, and may finish the backend sooner. **Photos, product data and account approvals** (Razorpay, Shiprocket, WhatsApp) are still the usual delays, which is why Phase 0 starts them in week 1. The week numbers in Part B match the PRD's milestones M1–M6.

## A.6 If you are not a developer yourself

You can follow this book, but go slowly and lean on the review prompts. You will still need:

- A computer with **Docker Desktop**, **Git**, **Node.js 22 LTS** and **Claude Code** installed. Phase 1, Task 1.0 tells you how.
- Someone technical **on call for a few hours a week**, and the **independent reviewer** before launch (Phase 14).
- The patience to read each plan Claude gives you, and to say "explain simpler" whenever you need to.

<div class="pagebreak"></div>

# Part B · The phase map

Every phase ends with a **milestone**: a short list of things that must be true, mostly proven by automated tests. The test numbers (T01–T42) are the ones in PRD section 22. "M1–M6" are the PRD's own milestones from section 25.

| Phase | Name | Weeks | Milestone: the phase is done when… | PRD tests proven |
|---|---|---|---|---|
| 0 | Groundwork | 1–2 | Decisions 1–24 recorded; every account applied for in the business's name; policy drafts with the lawyer; WhatsApp templates submitted. **= PRD M1** | — |
| 1 | Repository and local foundation | 1–2 | One command starts the whole store locally; CI is green; CLAUDE.md, PRD text and tracker are in the repo | — |
| 2A | Cloudflare, coming-soon site, email, tunnel | 2–3 | Domain on Cloudflare; coming-soon site with policy pages live on Cloudflare Pages (for KYC); email domain verified; R2 and Turnstile ready; webhook tunnel to your computer (`/hooks/*` only); Sentry and Telegram alerts working. **₹0** | — |
| 3 | Catalogue and data model | 3–4 | All Appendix D fields stored; 20 real products imported by CSV; product codes, URLs and 301s work; price history records changes; code and Hinglish search work through the API | T01, T02, T26 (API level) |
| 4 | Identity and privacy | 4–5 | WhatsApp OTP login with all limits; guest and customer sessions; ownership guard on every customer route; consent records; "delete my data" works | T21, T25, T34, T37 |
| 5 | Cart, pricing, GST, promotions, shipping, COD | 5–6 | The server computes every total, including GST split, shipping, COD fee, prepaid saving and coupons; COD and PAN rules enforced; pincode lookups work | T05 (API), T08, T13, T15, T33, T35 |
| 6 | Payments and order integrity | 6–8 | Razorpay test payments create orders only via verified webhook or server fetch; holds expire; duplicate and out-of-order events are safe; status machine enforced; reconciliation jobs run. **Core of PRD M3** | T07, T09–T12, T14, T29–T33, T39, T42 |
| 7 | Refunds, returns, ledger | 8–9 | Refund engine with idempotency, database limits and approvals; ledger append-only; returns flow with packing record and QC; store credit; COD manual payout recording | T18, T19, T20, T36 |
| 8 | Invoices and compliance data | 9 | Gap-free GST invoices and credit notes as PDFs; monthly GST export; e-way-bill flag; retention jobs | T15 (invoice), T25 (invoice kept) |
| 9 | Shipping and fulfilment | 9–10 | Shiprocket: serviceability, shipment, label, pickup, tracking webhooks, NDR, RTO, reverse pickup; hourly sync | T05, T16, T17 |
| 10 | Notifications | 10 | WhatsApp templates and email sent from the queue with a message log; COD confirm buttons work; owner alerts on Telegram | OP-02 within 1 min, T14 (buttons) |
| 11 | Admin, roles, audit, operations | 10–11 | Two roles (owner, staff) enforced on every admin route; audit log append-only; packing, QC, counter-sale and refund-approval screens; switches; reports and exports. **PRD M3 complete** | T22, T24, T41 |
| 2B | Server: buy, harden, deploy, back up | 11–12 | KVM 2 bought and hardened; only Cloudflare can reach it; staging live behind Access; push-to-deploy; continuous backups; first timed restore; webhooks moved to staging | T28 (first run), T38 |
| 12 | Security hardening and observability | 11–12 | Headers, CSP, CORS, cookie rules; log redaction proven; Sentry; business alerts fire; ZAP scan and dependency audit in CI clean | Security rows of §12 |
| 13 | Storefront (frontend) | 11–14 | All P1 customer pages built on the Medusa starter; Razorpay checkout; SEO; consent-gated analytics; Lighthouse targets met | T03, T04, T06, T26, T27 |
| 14 | Launch gate | 13–14 | T01–T42 all pass; k6 at 100 shoppers passes and the breaking point is recorded; restore under 4 h; independent review done; no high or critical issues. **= PRD M4** | All |
| 15 | Soft launch → public launch → hypercare | 15–18 | 20+ real orders from friendly customers (**M5**); public launch (**M6**); two weeks of daily checks | — |
| 16 | Phase 2 features | Months 1–4 | Reviews, wishlist, back-in-stock, abandoned cart, Cashfree failover, full review queue and exceptions dashboard, SMS fallback if needed | T23, new tests |
| 17 | Phase 3 features | Month 5+ | Built only when the data and the business justify it | New tests |

<div class="callout">
<b>Why Phase 2 is split (decision 4: local until shortly before launch)</b><br>
Razorpay KYC needs a live website with your contact details and policy pages, and payment webhooks need a public address to test against. Phase 2A covers both for ₹0: a coming-soon site on Cloudflare Pages, and a Cloudflare Tunnel to your computer for test webhooks. Phase 2B buys the KVM 2 about 4 weeks before launch, because the load test, restore drill, Access check and security scan need a real server. Until then, "staging" in this book means your local Docker setup with test keys and the tunnel.
</div>

## B.1 Dependencies at a glance

<div class="flow">Phase 0 (people &amp; accounts) → Phase 1 (repo) → 2A (Cloudflare, ₹0) → 3 (catalogue) → 4 (identity) → 5 (cart &amp; pricing) → <b>6 (payments &amp; integrity)</b> → 7 (refunds &amp; ledger) → 8 (invoices) → 9 (shipping) → 10 (messages) → 11 (admin) → <b>2B (server)</b> → 12 (hardening) → 13 (storefront) → <b>14 (launch gate)</b> → 15 (launch)</div>

Phases 8, 9 and 10 can overlap once Phase 6 is done. Phase 2B can start as soon as Phase 11 is close, and must start at least 4 weeks before the soft launch. Phase 13 can start in week 11 in parallel with 11–12 if a second person (or a second Claude session in a separate branch) works on it. Phases 6 and 7 must never be rushed or done in parallel with each other.

<div class="pagebreak"></div>

# Part C · Master prompts

These are reused across the whole project. Read them once. C.1 is used once; C.2 and C.3 are used in every session.

## C.1 The project brain: create CLAUDE.md (used once, in Phase 1, Task 1.1)

You will paste this in Task 1.1. It is shown here because every other prompt relies on the rules it creates.

```text
Create the file CLAUDE.md at the repository root. It is the permanent rulebook every future Claude session reads first. Write it in clear, short sentences. Content:

# Shiva Jewel store: rules for Claude

## Project
- Custom e-commerce store for Shiva Jewel (imitation / fashion jewellery, Najafgarh, New Delhi).
- Source of truth for requirements: docs/prd/PRD-v2.1.pdf and its text copy in docs/prd/*.md. Requirement IDs (GL-, HM-, PL-, SR-, PD-, CT-, CO-, OP-, AC-, TR-, RX-, RV-, WL-, OF-, CP-, AD-) and tests (T01-T42) come from the PRD. Always cite the IDs you implement.
- Progress log: PROGRESS.md. Requirement tracker: docs/requirements-trace.md. Decisions: docs/adr/.

## Stack (pinned; never upgrade unless the task says so)
- TypeScript strict everywhere. Node.js 22 LTS. pnpm workspaces.
- apps/backend: Medusa v2 (exact version pinned in package.json; check it before using any API).
- apps/storefront: Next.js App Router + Tailwind, from Medusa's Next.js starter.
- PostgreSQL (major version pinned in docker-compose), Redis, BullMQ for our own jobs.
- Payments: Razorpay via our own Medusa payment module provider. Shipping: Shiprocket.
- Messages: Meta WhatsApp Cloud API (direct), email via Resend (or Brevo). Owner alerts: Telegram bot.
- Files: Cloudflare R2 (S3 API). Hosting: one Hostinger KVM VPS, Docker Compose, Caddy, behind Cloudflare.
- Tests: Vitest (unit + integration against real Postgres/Redis in Docker), Playwright (E2E), k6 (load).

## Non-negotiable rules
1. MONEY: all amounts in our own tables are integer paise (BIGINT). Medusa core stores amounts in its own format (check the pinned version; v2 uses decimal major units). Convert ONLY through apps/backend/src/lib/money.ts, which is fully unit tested. Never use JS floating point for money arithmetic. GST-inclusive prices: tax = round(price * rate / (100 + rate)) at line level, rounding rule documented in an ADR.
2. NEVER TRUST THE BROWSER: the server recalculates price, discount, tax, shipping, COD fee and total before creating any payment. Client-sent totals are ignored and the attempt is logged.
3. ORDERS ARE CONFIRMED ONLY by a verified Razorpay webhook or by a server-side fetch of the payment from Razorpay's API. Both paths call the same idempotent confirm function.
4. IDEMPOTENCY: every webhook event is stored with a unique (provider, event_id) before processing. Every handler and job can run twice with no second effect. Every refund has an idempotency key.
5. DATABASE ENFORCES INVARIANTS: stock never negative, reservations never exceed stock, refunds never exceed captured amount, ledger rows never updated or deleted (trigger), invoice numbers gap-free. Code checks are not enough; add constraints/triggers in migrations and test them.
6. STATUS MACHINE: operational order status changes only through OrderOpsService.transition(), which validates the allowed moves from PRD section 10 and records who/when/why. No free-form status setting.
7. OWNERSHIP: every store route that returns or changes an order, address, invoice, return, review or payment must check it belongs to the authenticated customer (or verified guest token). Use the shared guard in src/api/_guards. Unknown or foreign IDs return 404, and the attempt is logged.
8. VALIDATION: every API route validates input with Zod (body, query, params). Reject unknown fields.
9. SLOW OR UNRELIABLE WORK GOES TO THE QUEUE: messages, emails, PDFs, Shiprocket calls, search indexing, reconciliation. Jobs are idempotent, retry with exponential backoff, and land in a failed-jobs list with an owner alert after the last attempt.
10. LOGS: structured JSON with request id. Never log OTPs, tokens, secrets, card/bank/UPI details or full addresses. Mask phone numbers (98******10). Use the shared logger with redaction.
11. SECRETS: never in Git. Every new setting is added to .env.example with a fake value and a comment. Test keys on staging, live keys only on production.
12. TIME: store UTC (timestamptz). Display IST (Asia/Kolkata). Dates like "23 Dec 2026". INR format ₹1,24,999.
13. SWITCHES: features that may need turning off in an emergency (COD, online payment, checkout, gateway) read from the settings/switches module, enforced on the server, not just hidden in the UI.
14. EXTERNAL APIs (Medusa, Razorpay, Shiprocket, Meta WhatsApp, Resend, Cloudflare): before using any method, endpoint, event name or field, check the official documentation for the version we use. If you cannot verify it, say so explicitly and write the code behind an interface with a TODO and a test double. Never invent an API.
15. DEPENDENCIES: ask before adding any new dependency that isn't tiny and well-known, any paid service, or any change to Medusa core tables. Prefer what Medusa already provides.
16. MIGRATIONS: every schema change is a migration, reviewed, run on staging before production. Never edit production data by hand; build an admin tool or a one-off script that is reviewed and logged.
17. TESTS: every change ships with tests. Money, stock, payment, refund and auth logic needs unit tests AND integration tests against real Postgres, including concurrency tests where races are possible. Never skip, weaken or delete a test to make the suite pass; fix the code or explain why the test is wrong.
18. DARK PATTERNS ARE BANNED (PRD section 16): no fake urgency, no pre-ticked boxes, no hidden fees.
19. HONEST LABELS: never describe a product as "gold" or "silver"; imitation pieces carry the disclosure line.

## How to work
- Start every task by reading CLAUDE.md, PROGRESS.md, the PRD sections named in the task, and the existing code you will touch. Then present a short plan (files, data changes, tests, risks, open questions) and WAIT for approval before writing code, unless the prompt says "no plan needed".
- Work in small steps. Run typecheck, lint and tests after each step. Show the real output.
- If something in the PRD is ambiguous or seems wrong, stop and ask; record the answer in PROGRESS.md.
- Write an ADR for every non-obvious technical decision (one page: context, decision, alternatives, consequences).
- End every task by updating PROGRESS.md and docs/requirements-trace.md, then commit with a conventional commit message (feat:, fix:, test:, chore:, docs:) that lists the requirement IDs.
- Explain things to the owner in plain language when asked; the owner is not a developer.

## Commands (keep this section up to date)
- Start everything locally: `pnpm dev:up` (fill in as the project grows)
- Tests: `pnpm test`, `pnpm test:integration`, `pnpm test:e2e`
- Typecheck and lint: `pnpm check`

After writing it, show me the file and explain in 5 bullet points, in plain words, what these rules protect.
```

## C.2 Session opener (paste at the start of EVERY task session)

```text
We are building the Shiva Jewel online store. Before doing anything:
1. Read CLAUDE.md fully and follow it strictly.
2. Read PROGRESS.md to see where we are, and docs/requirements-trace.md.
3. Read docs/later.md: what earlier tasks left for later tasks, and what I have already answered. Never ask me something that is answered there or in docs/decisions.md, even if the task text says "ask me".
4. Read the PRD sections I name in the task below (text copies are in docs/prd/).
5. Look at the existing code you will touch.
Then reply with a 3-line summary of where the project stands. Do not write code yet. The task follows in my next message. When you have it, start your plan with: (a) every line docs/later.md lists for this task, as part of the task, (b) only those open questions from its part 2 that are due for this task.
```

## C.3 Task closer (paste when the task's work is finished)

```text
Close this task properly:
1. Run the full check: typecheck, lint, unit tests, integration tests (and E2E if this task touched them). Paste the summary output. If anything fails, fix it first; do not skip or weaken tests.
2. Self-review the diff as a strict senior reviewer focused on: money correctness, race conditions, idempotency, ownership checks, input validation, secrets/logging leaks, missing tests, and any Medusa/Razorpay/Shiprocket/Meta API usage you did not verify against docs. List findings and fix the real ones.
3. Update docs/requirements-trace.md (IDs implemented, file paths, test names, status) and PROGRESS.md (done, next task, open questions for the owner, anything the owner must do outside the code).
4. Update docs/later.md: remove what this task finished; add everything postponed or found for later under the task that must do it, with what exists already; move my answers to part 1 and write them in docs/decisions.md. Run python3 docs/tools/check_later.py. Tell me which lines you added.
5. Update .env.example, README/CLAUDE.md commands, docs/build-checklist.md, and ADRs if anything changed.
6. Commit with a conventional commit message listing the requirement IDs, and push to the current branch.
7. Give me a plain-language summary (max 8 bullets) a shop owner can understand: what now works, how I can see it myself, and what is still missing.
```

## C.4 Phase gate (paste at the end of every phase)

```text
Run the PHASE GATE for Phase <N>: <name>.
1. Read the milestone checklist for this phase in PROGRESS.md (copy it from the prompt book if missing):
<paste the phase's milestone checklist here>
2. For each item, PROVE it: run the test, command or script, and paste the evidence. Mark each item PASS / FAIL / NOT TESTABLE YET (with reason).
3. Check docs/requirements-trace.md: list every requirement ID scheduled for this phase that is not "done + tested".
4. List technical debt or shortcuts taken in this phase, with risk level (high/medium/low). Check that each one is in docs/later.md under a later task, and that nothing listed there for this phase is still open.
5. Give a final verdict: GATE PASSED or GATE FAILED, with the exact list of what must be fixed.
Do not fix anything in this session unless I say so; this is an audit.
```

## C.5 Independent reviewer (use after Phases 4, 6, 7, 11 and before launch)

Start a **new** session for this, so the reviewer hasn't seen the code being written. If you can, run it with a different, stronger model setting too.

```text
You are an independent senior reviewer hired by the shop owner. You did not write this code and you are paid to find problems, not to be polite. Read CLAUDE.md and PRD sections 10, 11 and 12.
Review the code for <area: e.g. payments and order confirmation in apps/backend/src/modules/razorpay, src/modules/checkout-hold, src/workflows/confirm-order, src/api/hooks>.
Look specifically for:
- ways to pay less than the real total, or get an order without paying
- double charges, double orders, double refunds, refunds above the captured amount
- the same unit sold twice (races between checkouts, counter sales, expiry job, late payments)
- webhook handling: signature verification on the raw body, replay, duplicates, out-of-order events, amount/currency mismatch, slow responses
- IDOR / ownership gaps, missing auth on any route, admin routes reachable by the staff role
- unvalidated input, SQL built from strings, secrets or personal data in logs or error messages
- crash windows: what happens if the process dies between each pair of steps
- missing or weak tests for any of the above For each finding give: severity (blocker/critical/major/minor), file:line, a concrete exploit or failure scenario, and the fix. Then write any missing tests that demonstrate the blocker/critical findings (they should FAIL now). Do not fix the code itself in this session.
```

## C.6 Debugging prompt (when something breaks)

```text
Something is broken. Symptom: <what you saw, exact error text, URL, steps to reproduce, time it happened>.
Rules for this session:
1. Do not guess-and-patch. First reproduce the problem with a failing test or a script, and show it failing.
2. Find the root cause. Explain it in plain language and point to the exact lines.
3. Propose the smallest correct fix and wait for my approval if it touches money, stock, payments, refunds, auth or migrations.
4. Fix it, show the test now passing, run the full suite, and check whether the same bug pattern exists elsewhere in the code.
5. If production data may have been affected, tell me exactly which records, and propose a reviewed, logged repair script. Never edit production data directly.
```

## C.7 When Claude seems to be inventing things

```text
Stop. For each external API, SDK method, Medusa function, event name, config key or CLI command you used in this task, list it with a link to the official documentation page (for our pinned version) that proves it exists and behaves as you assumed. Mark anything you cannot verify as UNVERIFIED. Then rewrite the unverified parts behind an interface with a test double, and add a TODO in PROGRESS.md for me to check them on staging.
```

## C.8 "Explain it to me" (use any time)

```text
Explain what you just built to me as if I am the owner of a jewellery shop with no coding background.
Use an everyday shop comparison. Tell me: what it does, what could go wrong, how we protect against it, and how I can check it myself on staging. Max 200 words.
```

<div class="pagebreak"></div>


# Phase 0 · Groundwork

<div class="phasehead"><b>Weeks 1–2</b> · Mostly people work, plus a few prompts that save time · <b>PRD:</b> §2, §20, §21, §25, §28, Appendix D · <b>= PRD milestone M1</b></div>

**Goal.** Everything outside the code that can delay launch is started now: decisions, accounts in the business's name, KYC applications, policy text and WhatsApp templates.

**You (the partners) must do these yourselves.** Claude can't do them for you.

| # | Action | Why now |
|---|---|---|
| 0-a | Agree and tick decisions 1–24 in PRD §28 | Policies, COD rules and pricing in the code depend on them |
| 0-b | Fill the "What we still need" list in PRD §2 (prices, codes, GST status, 925-silver question) | The data model and GST rules depend on it |
| 0-c | Create accounts in the **business's name and email**, owner as admin: GitHub organisation, Bitwarden organisation (password manager), Cloudflare, Hostinger, Razorpay, Cashfree (open only), Shiprocket, Meta Business Manager + WhatsApp Cloud API, Resend, Sentry, UptimeRobot, Google (GA4, Search Console, Business Profile), Telegram (for owner alerts) | KYC and approvals take days to weeks |
| 0-d | Check and buy the domain (.in + .com) at Hostinger. Buy the **KVM 2 VPS (India)** only in Phase 2B, about 4 weeks before launch (decision 4) | Domain is cheap; the server's prepaid term starts when you buy |
| 0-e | Ask the CA to confirm GSTIN, HSN 7117 at 3%, and the treatment of shipping, COD fee and gift wrap | GST code in Phase 5 and invoices in Phase 8 |
| 0-f | Book a lawyer for a one-off review of the policy pages and privacy notice | Razorpay KYC needs live policy pages |
| 0-g | Start shooting the first 20 products to the PRD §16 standard, and fill the Appendix D sheet for them | Photos and data are the biggest cause of delay |
| 0-h | Shortlist the independent reviewer (the senior developer who wrote the checklist is ideal) | Needed in Phases 6, 7 and 14 |

**Milestone (gate) for Phase 0**

- [ ] Decisions 1–24 recorded in `docs/decisions.md` (Task 0.1)
- [ ] All accounts exist in the business's name; credentials in Bitwarden; 2FA on every account
- [ ] Razorpay, Shiprocket and Meta/WhatsApp applications submitted (Razorpay may wait for the Phase 2A coming-soon site)
- [ ] Policy drafts sent to the lawyer; ~12 WhatsApp templates plus the OTP template ready to submit
- [ ] Appendix D sheet filled for the first 20 products, with photos named by code

### Task 0.1 · Record the decisions (any Claude chat; no repo needed yet)

```text
I am the owner of Shiva Jewel, an imitation-jewellery shop in Najafgarh, Delhi. I'm attaching our PRD v2.1.
Section 28 lists 24 decisions. Here are our answers:
<paste your 24 answers, e.g. "1: custom code, 2: PostgreSQL, 9: free shipping above ₹999, ₹79 below ..."> Do three things:
1. Produce a clean markdown file "docs/decisions.md" with a table: #, decision, our choice, the PRD recommendation, and a one-line consequence for the build (what the developer must do differently).
2. Flag any of our answers that conflict with each other or with the PRD's legal/safety rules (for example a COD limit at or above ₹2 lakh, or a return policy that conflicts with the E-Commerce Rules), and explain the risk in plain language.
3. List every store setting that must be configurable in admin because of these decisions (e.g. COD limit, COD fee, free-shipping threshold, prepaid saving, refund approval limit), with the value we chose as default.
```

### Task 0.2 · Draft the policy pages for the lawyer

```text
Using PRD sections 11, 20 and 21 and our decisions in docs/decisions.md (attached), draft these pages for Shiva Jewel in plain, friendly English (short paragraphs, headings, no legalese where avoidable):
1. Shipping & delivery policy  2. Cash on delivery policy  3. Returns, exchange & refund policy
4. Cancellation policy  5. Privacy policy / privacy notice (DPDP Act 2023 and Rules 2025: purposes, data we collect, consent and withdrawal, retention periods from PRD §19, rights to access/correct/erase, grievance officer, how to complain to the Data Protection Board, processors we use: Razorpay, Shiprocket, Meta WhatsApp, Resend, Cloudflare, Google/Meta analytics after consent)
6. Terms and conditions (seller legal name, address, GSTIN placeholders; product disclosure "gold-plated imitation jewellery, not real gold"; pricing incl. GST; prior-price display for discounts)
7. Grievance redressal page (officer name/contact placeholders, 48-hour acknowledgement, 1-month resolution)
8. Contact page text with Legal Metrology consumer-care details.
Rules: no promises the PRD doesn't make; mark every number that comes from a setting in [brackets]; mark anything a lawyer must confirm with "LAWYER: ...". Output as separate markdown files.
This is a draft for a lawyer's review, not final legal text.
```

### Task 0.3 · Draft the WhatsApp templates

```text
Draft the WhatsApp Business message templates listed in PRD section 14.14 for Shiva Jewel, ready to submit in Meta WhatsApp Manager. For each template give: name (lowercase_with_underscores), category (AUTHENTICATION / UTILITY / MARKETING, chosen correctly per Meta's current category rules), language (en, and a Hinglish/Hindi variant where useful), header, body with numbered variables {{1}}, sample values for each variable, footer, and buttons (quick reply or URL with a dynamic suffix).
Templates: login OTP (authentication: use Meta's authentication template format with a copy-code button; note that one-tap autofill only works for native Android apps, not websites), order confirmed (prepaid), COD confirm with Confirm/Cancel quick-reply buttons, payment pending pay-now link, shipped with tracking link, out for delivery, delivered, delivery failed (NDR) with reattempt/change address/cancel, order cancelled, refund processed, return update, abandoned cart (marketing, Phase 2), review request (Phase 2), back in stock (Phase 2).
Keep utility templates free of promotional wording so Meta doesn't recategorise them as marketing.
Also list what Meta typically rejects, so we avoid it.
```

### Task 0.4 · The product data sheet

```text
Create a CSV template (and a short instruction sheet) for our product catalogue, based exactly on PRD Appendix D and the product fields in sections 13, 14.5 (PD-06, PD-07) and 18.
Columns must include: product_code, handle (URL slug), name, category, sub_category, styles (pipe-separated), occasions, finish_plating, base_metal, stones, colour, set_contents, net_quantity, weight_g, dimensions, closure, size_options, anti_tarnish (Y/N), mrp_inr, selling_price_inr, stock_qty, hsn, gst_percent, country_of_origin, maker_or_importer_name_address, returnable (Y/N), made_to_order_days, real_metal (Y/N), image_files (pipe-separated), video_url, description, care_notes, seo_title, seo_description.
For each column: allowed values (use the category and filter lists from section 13), whether it is required, an example row, and validation rules (e.g. product code regex ^SJ-[A-Z]{2}-\d{4}(-[\w.]+)?$, selling price ≤ MRP, images named <code>_01.jpg). Add 3 example rows for real-looking products.
Also produce a checklist the catalogue person runs before marking a product "ready".
```

<div class="pagebreak"></div>

# Phase 1 · Repository and local foundation

<div class="phasehead"><b>Weeks 1–2</b> · <b>PRD:</b> §7, §8 (built to move), §19 (maintainability), §22 (environments), Appendix C</div>

**Goal.** A clean repository owned by the business. One command starts the whole store on a laptop (Medusa, PostgreSQL, Redis, storefront starter). Strict TypeScript, a test framework that can test against a real database, CI on GitHub, and Claude's rulebook in place.

**Before you start:** the GitHub organisation exists; the developer has Docker, Git, Node 22 and pnpm installed.

**Milestone (gate)**

- [ ] `pnpm dev:up` (or `make up`) starts Postgres, Redis, Medusa backend and the Next.js storefront; the Medusa admin opens locally
- [ ] `pnpm check` (typecheck + lint) and `pnpm test` pass; an integration-test harness runs against real Postgres and Redis in Docker
- [ ] GitHub Actions runs check + tests on every push and pull request; branch protection on `main`
- [ ] `CLAUDE.md`, `PROGRESS.md`, `docs/requirements-trace.md` (all IDs listed), PRD text copies and the ADR folder exist
- [ ] Medusa version pinned and recorded in ADR-001; no secrets in the repo; secret scanning on

### Task 1.0 · Set up the developer machine (for the owner or a new developer)

```text
I'm setting up a computer to build a Medusa v2 + Next.js store with Claude Code. My OS is <Windows/macOS/Ubuntu>.
Give me exact, copy-paste steps (one command per block) to install and verify: Git, Node.js 22 LTS (via a version manager), pnpm, Docker Desktop (or Docker Engine), the GitHub CLI, and Claude Code. Include how to create an SSH key and add it to GitHub, how to clone a repo from our GitHub organisation, and how to check each tool works. Warn me about common problems (WSL2 on Windows, Docker memory settings: give it at least 6 GB). Keep it beginner friendly.
```

### Task 1.1 · Create the repository skeleton and the rulebook

```text
Task 1.1: create the repository foundation. PRD sections: 7, 8 ("Built to move"), 19 (Maintainability), 22.
The empty repo is cloned here; docs/prd/PRD-v2.1.pdf is already copied in.

Do this:
1. Create CLAUDE.md exactly as specified in the "project brain" prompt below. <paste the C.1 prompt text>
2. Read the PRD PDF and create text copies split by section: docs/prd/01-executive-summary.md ... docs/prd/28-decisions.md and appendices A-F. Keep tables as markdown tables. These are for searching; don't change meaning.
3. Create docs/requirements-trace.md: one table row for EVERY requirement ID in PRD sections 14 and 17 (GL-01..AD-23) and every test T01-T42, with columns: ID, short description, priority, PRD phase (P1/P2/P3), build phase (from the prompt-book phase map), status (todo), implementation, tests.
4. Create PROGRESS.md with: current phase, a "Done" list, a "Next" list, an "Open questions for the owner" list, and "Owner actions outside code". Pre-fill it with the phase map from the prompt book.
5. Create docs/adr/000-template.md and docs/adr/001-stack-and-versions.md (fill in after Task 1.2).
6. Root files: .gitignore (node, next, env files, coverage, playwright reports), .editorconfig, .nvmrc (22), README.md (what this is, how to start, where docs live), LICENSE note "Proprietary - owned by <business>".
Plan first, then wait for approval.
```

### Task 1.2 · Monorepo with Medusa backend and Next.js starter

```text
Task 1.2: scaffold the monorepo. PRD sections: 7 (stack table), 8 (what runs on the server).

Requirements:
- pnpm workspaces: apps/backend (Medusa v2), apps/storefront (Medusa's official Next.js starter), packages/ for shared code later (packages/shared for types/zod schemas shared by storefront and backend).
- Use the official Medusa create tooling / documented installation for the CURRENT stable v2 release. First check the Medusa docs and GitHub releases for the latest stable version and its requirements (Node, Postgres versions). Pin exact versions (no ^ or ~) for all @medusajs/* packages and Next.js. Record the versions and why in docs/adr/001-stack-and-versions.md.
- TypeScript strict in both apps (strict, noUncheckedIndexedAccess, noImplicitOverride where compatible with Medusa's tooling; note any exception in the ADR).
- ESLint + Prettier with shared config; `pnpm check` runs typecheck + lint across the workspace.
- Medusa config: Postgres + Redis connection from env; Redis-backed event bus, workflow engine, locking and caching modules as documented for the pinned version; MEDUSA_WORKER_MODE read from env (default "shared" per PRD §7); file provider S3-compatible (R2) configured from env but with a local option for dev.
- INR region "India" with currency inr, tax-inclusive prices (check how the pinned version configures tax-inclusive pricing), one sales channel "Website", one stock location "Najafgarh store". Do this in an idempotent seed script (apps/backend/src/scripts/seed-base.ts), not by hand.
- Remove demo data from the starter that we don't need; keep the starter working against our backend.
Do not design the UI. Plan first; list every command you will run.
```

### Task 1.3 · Docker Compose for local development

```text
Task 1.3: one-command local environment. PRD sections: 8 (containers table, built to move), 22 (environments).

Create docker-compose.dev.yml and scripts so that `pnpm dev:up` starts:
- postgres (pinned major version, matching ADR-001), with a named volume, healthcheck, NOT exposed beyond localhost; init script that creates the main DB and a separate test DB.
- redis (pinned), healthcheck, appendonly yes, localhost only.
- medusa backend (hot reload, runs migrations on start in dev only), storefront (next dev).
- mailpit (local SMTP/email viewer) for email testing.
Also: `pnpm dev:down`, `pnpm dev:reset` (wipe volumes after a confirmation prompt), `pnpm db:migrate`, `pnpm db:seed`, `pnpm logs`. Use an .env.example with every variable documented and fake values; real .env is gitignored. Containers run as non-root where the images allow. Set memory limits that fit a laptop. Write the commands into CLAUDE.md "Commands" and README.
Prove it works: start from a clean clone, run the commands, open admin and storefront, paste the evidence.
```

### Task 1.4 · Test harness: unit, integration against real Postgres, E2E skeleton

```text
Task 1.4: testing foundation. PRD section 22 (types of testing), CLAUDE.md rule 17.

Set up:
- Vitest for unit tests in apps/backend and packages/shared, with coverage reporting.
- Integration tests for Medusa using the official test utilities for the pinned version (check docs for @medusajs/test-utils / medusaIntegrationTestRunner or the current equivalent), running against the real Postgres and Redis from Docker (separate test database, cleaned between suites).
- A concurrency test helper: run N async operations at the same moment (Promise.all with a start barrier) and assert outcomes. We'll use it for T07, T35, T36, T42. Include a demo test that proves the helper can detect a race (e.g. a naive counter without a lock fails; with a row lock passes).
- A fake-external-services layer: an msw (or similar) setup for HTTP mocks, plus a place for recorded webhook fixtures (tests/fixtures/razorpay/*.json, shiprocket/*.json).
- Playwright installed in apps/storefront with one smoke test (home page loads) and config for mobile (Pixel-class) and desktop projects. Trace off by default.
- Scripts: pnpm test, pnpm test:integration, pnpm test:e2e, pnpm test:all.
- Money helper first, as a TDD example: apps/backend/src/lib/money.ts with toPaise(), fromPaise(), formatINR() (Indian grouping ₹1,24,999), gstFromInclusive(amountPaise, ratePercent) and a documented rounding rule; 100% unit-test coverage, including edge cases (0, 1 paisa, large values, rounding halves). Check how the pinned Medusa version represents amounts (BigNumber / decimal) and add converters for it.
Write ADR-002 "Money representation and rounding".
```

### Task 1.5 · CI on GitHub

```text
Task 1.5: continuous integration. PRD sections: 8 (how changes go live), 12 (secrets, dependencies), 19.

Create .github/workflows/ci.yml that on every push and pull request:
- installs with pnpm using the lockfile (frozen), caches the store
- runs pnpm check, unit tests, and integration tests with Postgres and Redis as service containers
- runs `pnpm audit --prod` (fail on high/critical, with an allowlist file for accepted exceptions)
- runs a secret scan (gitleaks or the GitHub-native option) on the diff
- builds both apps to prove they compile Keep total CI time small (we have 2,000 free minutes/month): use caching, run E2E only on main and on PRs labelled "e2e".
Also add: Renovate or Dependabot config (weekly, grouped, Medusa packages grouped and NOT auto-merged), a pull request template with a checklist (tests, requirement IDs, migrations reviewed, no secrets), CODEOWNERS, and written instructions for me to turn on branch protection on main (require CI + 1 review) and GitHub secret scanning in the organisation settings.
```

**Phase 1 gate:** run prompt **C.4** with the milestone list above.

<div class="pagebreak"></div>

# Phase 2 · Cloudflare now, server just before launch

<div class="phasehead"><b>2A: weeks 2–3, ₹0</b> · <b>2B: about weeks 11–12, ₹19,176 prepaid</b> · <b>PRD:</b> §8 (all), §9, §12 (secrets, logs), §19 (backups, uptime), §20 (KYC), Appendix E, Appendix F runbooks 2, 7, 8 · <b>Changed by decision 4:</b> everything runs locally until shortly before launch</div>

**Why it's split.** Decision 4 keeps the whole store on your computer until shortly before launch, so the server bill only starts then. Some things still can't wait:

- Razorpay, Cashfree and Meta need a **live website with your contact details and policy pages** before they approve your accounts.
- Payment, courier and WhatsApp **webhooks** need a public address to reach your computer while you build.

**Phase 2A** handles both for free with Cloudflare. **Phase 2B** buys and sets up the Hostinger KVM 2 about 3–4 weeks before launch. That leaves time for the tests that need a real server: the load test (T40), the restore drill (T28), the Access check (T38) and the ZAP scan.

<div class="callout">
<b>Rules while everything is local</b><br>
• Use only <b>test</b> keys on your computer (Razorpay test mode, Shiprocket with test orders, Turnstile test keys). Live keys go only on the production server, entered by you in Phase 2B or 14.<br>
• Open the webhook tunnel only while you're testing, and it lets through <code>/hooks/*</code> only.<br>
• Push to GitHub after every task. The local database is test data and can be rebuilt with the reset and seed scripts.<br>
• Recommended computer: 16 GB of RAM, with Docker set to use at least 6 GB.
</div>

## Phase 2A · Cloudflare, coming-soon site, email, tunnel (now, ₹0)

**Before you start (owner):** a Cloudflare account in the business's name, with 2FA on. The domain bought at Hostinger. The lawyer-reviewed (or at least draft) policy texts from Task 0.2. A Resend account. The Telegram app on your phone.

**Milestone (gate) for 2A**

- [ ] Domain nameservers moved to Cloudflare; DNS records for apex, www and the dev tunnel host; SSL/TLS settings ready for the server later
- [ ] Coming-soon site with all policy pages live on the real domain through **Cloudflare Pages**, deployed from GitHub; security headers set; URLs sent to Razorpay, Cashfree and Meta
- [ ] Email domain verified at Resend; SPF, DKIM and DMARC (`p=none` for a week, then `quarantine`); staff mailboxes working
- [ ] R2 buckets created (media, private, backups) with scoped API tokens in Bitwarden; local dev can upload to a `dev/` prefix
- [ ] Turnstile widget created, with test keys for local use
- [ ] Webhook tunnel: `dev-api.<domain>` reaches the local Medusa `/hooks/*` only; one command starts and stops it; the backend refuses to start locally with live keys
- [ ] Sentry receiving errors from local dev; Telegram owner-alert bot sends a test message; UptimeRobot watching the coming-soon site

### Task 2A.1 · Cloudflare account, DNS and storage

```text
Task 2A.1: Cloudflare setup for the local-first plan. Read docs/decisions.md Part 0 first (decision 4:
everything runs locally until shortly before launch; the VPS is bought in Phase 2B). PRD: section 8 (Cloudflare in front), section 9 (R2), Appendix E steps 1 and 5.

Write infra/cloudflare/README-2A.md with exact click-by-click steps for me (I'm not a developer), and a checklist I can tick:
1. Add the domain to Cloudflare (free plan). Before switching nameservers: turn off Hostinger's CDN, and copy every existing DNS record (especially MX/email records for Hostinger mailboxes) so email doesn't break. Then change the nameservers in Hostinger hPanel and how to confirm the switch worked.
2. SSL/TLS: Always Use HTTPS, minimum TLS 1.2, automatic HTTPS rewrites. Explain that "Full (strict)" + the origin certificate are set up in Phase 2B when the server exists; Cloudflare Pages works without them.
3. DNS plan table: which hostnames exist now (apex, www -> Cloudflare Pages; dev-api -> tunnel) and which are added in 2B (api, admin, staging, staging-api, staging-admin -> VPS). Proxied (orange cloud) for all web hosts.
4. R2: create buckets shivajewel-media (product images, public through a custom domain or the R2 public URL - explain the choice), shivajewel-private (invoices, uploads, packing photos; never public), shivajewel-backups (Phase 2B). Turn on object versioning or explain the alternative if versioning isn't available on R2. Create separate API tokens with the least permissions (dev token limited to a dev/ prefix if possible, otherwise a separate dev bucket), stored in Bitwarden. Add the R2 variables to .env.example.
5. Turnstile: create a widget for the real domain plus localhost; note Cloudflare's published test site/secret keys for automated tests; add the variables to .env.example.
6. Note the free-plan limits we rely on (R2 10 GB, Turnstile, Access up to 50 users, 1 rate-limit rule) and check them against Cloudflare's current pricing pages; flag anything that changed.
Give me a verification list with commands (dig/nslookup, curl) I can run to confirm each step.
```

### Task 2A.2 · Coming-soon site and policy pages on Cloudflare Pages

```text
Task 2A.2: a free, static coming-soon site on the real domain, needed for Razorpay/Cashfree/Meta KYC.
PRD: section 20 (payment gateway KYC needs a live site with contact details and policies), section 23 (policy pages live early), GL-05 (footer details), CP-04. Decision 4: no server yet, so use Cloudflare Pages.

Build apps/coming-soon in the monorepo: a tiny static site (plain HTML + CSS, or Astro/Next static export if it lets us reuse the markdown easily - choose the lighter option and explain), with:
- / : Shiva Jewel name, one-line description, store address (324 Nawada Bazar, Najafgarh, New Delhi 110043), phone/WhatsApp, email, hours, Instagram and YouTube links, GSTIN, a "launching soon" message. Mobile friendly, fast, no tracking scripts.
- /policies/shipping, /policies/cod, /policies/returns, /policies/cancellation, /policies/privacy, /policies/terms, /grievance, /contact, rendered from content/policies/*.md (shared folder; the real storefront will reuse the same files in Phase 13), each with a "last updated" date.
- Footer with links to everything above and the seller's legal name, address and GSTIN.
- _headers file: HSTS, X-Content-Type-Options, Referrer-Policy, frame-ancestors 'none', a simple CSP.
- robots.txt allowing these pages; a sitemap.xml.
Deployment: Cloudflare Pages connected to our GitHub repo (build only this app, only on changes to apps/coming-soon or content/policies), custom domains apex + www (www redirects to apex or the reverse - pick one and explain). Give me click-by-click steps.
Then give me the exact list of URLs to paste into the Razorpay, Cashfree and Meta applications.
Plan how this site is replaced at launch (Phase 2B/15: DNS for apex/www moves from Pages to the server); write it into PROGRESS.md.
```

### Task 2A.3 · Email that reaches the inbox

```text
Task 2A.3: email domain. PRD: section 8 (email that reaches the inbox), Appendix E step 9.
Write infra/email/README.md with exact steps:
- Resend (or Brevo if Resend's free plan no longer fits; check current limits): add and verify the domain, using a sending subdomain (e.g. mail.<domain> or send.<domain>) so marketing and transactional reputation can be separated later; the DKIM/SPF/return-path records to add in Cloudflare DNS (DNS only, not proxied).
- SPF for the root domain that includes both Hostinger mailboxes and the sending service, without going over the 10-lookup limit.
- DMARC: start at p=none with a reporting address, then a reminder in PROGRESS.md to move to p=quarantine after a week of clean reports.
- Staff mailboxes (orders@, support@) on Hostinger email: confirm MX records survived the move to Cloudflare.
- A small script in apps/backend (scripts/send-test-email.ts) that sends a test email through Resend using the env key, to prove it works from my computer; and how to check the headers show SPF/DKIM/DMARC = pass.
```

### Task 2A.4 · Webhook tunnel to my computer

```text
Task 2A.4: let Razorpay (test mode), Shiprocket and Meta webhooks reach the backend running on my computer, safely. PRD: section 10 (webhooks), section 12 (secrets). Decision 4: no server until Phase 2B.

Set up a Cloudflare Tunnel (cloudflared, free):
- A named tunnel with the public hostname dev-api.<domain> pointing to the local Medusa backend (localhost:9000 or the port in our compose file).
- Ingress rules that forward ONLY paths matching ^/hooks/ and return 404 for everything else (check the current cloudflared ingress "path" syntax in Cloudflare's docs). The store API, admin and everything else must not be reachable through the tunnel.
- cloudflared runs as a container in docker-compose.dev.yml under an optional profile ("tunnel"), started with `pnpm tunnel:up` and stopped with `pnpm tunnel:down`. Tunnel credentials in .env / Bitwarden, never in Git.
- A Cloudflare WAF skip rule so bot protection doesn't challenge dev-api.<domain>/hooks/* (the signature check protects these routes).
- Safety guard in the backend: on startup, if APP_ENV is "development" and any live key is configured (Razorpay key id starting with rzp_live_, or other providers' live markers), refuse to start with a clear error. Unit-test the guard.
- Docs: which webhook URL to enter in the Razorpay TEST dashboard, the Shiprocket dashboard and the Meta app, and a reminder that these URLs change to staging-api.<domain> in Phase 2B.
Verification: curl https://dev-api.<domain>/hooks/ping (add a tiny test route) works while the tunnel is up; curl https://dev-api.<domain>/store/products and /app return 404; nothing answers when the tunnel is down.
```

### Task 2A.5 · Error tracking, owner alerts and an outside uptime check

```text
Task 2A.5: monitoring we can set up before the server exists. PRD: section 9 (Sentry, UptimeRobot), section 19 (monitoring and alerts), Appendix B (the uptime monitor must run outside our server).

- Health endpoints: backend GET /health (process up) and GET /health/ready (DB + Redis reachable, migrations applied, no secrets in the output); storefront /api/health.
- Sentry (free plan) for backend and storefront: environments development/staging/production, release = git SHA, PII scrubbing ON, beforeSend redaction of phone numbers, emails, addresses and tokens, and sample rates that keep us under 5,000 errors a month. In development it's optional (off by default, on with an env flag).
- Telegram owner-alert bot: steps to create it with BotFather and find my chat id; a small shared client (packages/shared or backend lib) that sends alerts with a severity level, rate-limited so one incident doesn't flood my phone; a test script.
- UptimeRobot (free): monitor the coming-soon site now, with alerts to my email and Telegram; write down the monitors to add in Phase 2B (api /health/ready, home, a product page, checkout).
```

**Phase 2A gate:** run **C.4** with the 2A milestone list. Then go on to Phase 3. **Don't buy the server yet.**

<div class="pagebreak"></div>

## Phase 2B · The server: buy, harden, deploy, back up (about weeks 11–12)

**When to start.** When Phases 3–11 pass their gates locally, or at the latest **4 weeks before your planned soft launch**. Phases 12–14 need it: staging for the ZAP scan, the Lighthouse runs, the load test and the restore drill.

**Before you start (owner):** buy one **KVM 2, India location, Ubuntu 24.04** at Hostinger (24-month term, about ₹19,176; confirm the data-centre city in hPanel). Add your SSH public key in hPanel. Every login goes into Bitwarden.

**Milestone (gate) for 2B**

- [ ] SSH by key only, through Tailscale or from your IP only; root and password login off; ufw, fail2ban, automatic updates, NTP with Indian time servers, 2–4 GB swap
- [ ] Ports 80/443 accept only Cloudflare's IP ranges (hPanel firewall and host firewall), with Docker's firewall bypass handled; Postgres and Redis have no published ports
- [ ] Cloudflare for the server: Full (strict) with an origin certificate, WAF managed rules, one rate-limit rule, `/hooks/*` skip rule, Access on `admin.` and `staging*.`, optional Authenticated Origin Pulls
- [ ] Production and staging compose stacks run with memory limits, healthchecks and non-root users; staging starts and stops with one command
- [ ] GitHub Actions deploys to staging automatically and to production with your approval; one-command rollback
- [ ] Continuous encrypted WAL archiving to R2 plus a nightly encrypted dump; backup-age alerts
- [ ] **T28:** restore onto a fresh VPS, timed, with the result in the runbook
- [ ] **T38:** `admin.` and `staging*.` blocked without an Access login
- [ ] Webhook URLs moved from the dev tunnel to `staging-api.`; the coming-soon site stays on the apex until launch

### Task 2B.1 · Server hardening as code

```text
Task 2B.1: harden the new VPS with a repeatable script. PRD: section 8 ("Locking the server down"), Appendix E steps 2-4, section 12 (logs), CERT-In note on NTP. Read docs/decisions.md Part 0: the store has been running locally until now; this is the first server.

Create infra/server/ with an idempotent bootstrap script (bash, or Ansible if you justify it in an ADR) that I run once on a fresh Ubuntu 24.04 VPS, and can re-run safely:
- create a named admin user with sudo, install my SSH public key, disable root login and password auth
- install and configure Tailscale (preferred) so SSH is reachable only over the tailnet; fallback mode: ufw allows SSH only from a list of IPs in a config file
- ufw default deny incoming; allow 80/443 ONLY from Cloudflare IP ranges (fetched from https://www.cloudflare.com/ips-v4 and ips-v6) plus a weekly cron that refreshes them safely
- IMPORTANT: Docker publishes ports by editing iptables and bypasses ufw. Handle this correctly (e.g. rules in the DOCKER-USER chain restricting 80/443 to Cloudflare ranges, or only Caddy on host networking). Explain the choice in an ADR and include a test command that proves a non-Cloudflare IP cannot connect.
- exact steps to mirror the 80/443 Cloudflare-only rule in Hostinger's hPanel firewall (defence in depth, outside the VM)
- fail2ban for sshd; unattended-upgrades for security updates with automatic reboot in a 03:00-04:00 IST window; timezone Asia/Kolkata; chrony using Indian time servers (NPL/NIC: verify current hostnames); 2-4 GB swap file; journald and Docker log rotation limits; Docker Engine + compose plugin from Docker's official repo
- disk/memory alert cron posting to the Telegram bot from Task 2A.5 when disk > 80% or memory > 90% Output a checklist I can tick, and a verification script that prints PASS/FAIL for each hardening item.
```

### Task 2B.2 · Production and staging Docker Compose with Caddy

```text
Task 2B.2: production container stack. PRD: section 8 (what runs on the server, staging copy, built to move), section 10 (cache rules), section 12 (browser protection). Until now we only had docker-compose.dev.yml.

Create infra/compose/: docker-compose.prod.yml, docker-compose.staging.yml (separate project name, own database, own Redis DB or instance, Razorpay TEST keys, lower memory limits), and Caddyfile.
- Production Dockerfiles for backend and storefront: multi-stage, pinned base images, non-root user, Next.js output "standalone", healthcheck endpoints from Task 2A.5, no dev dependencies.
- Medusa runs as ONE process at launch (MEDUSA_WORKER_MODE=shared); the compose file already contains a commented "worker" service so growth step 1 is just uncommenting and setting modes.
- Postgres and Redis: internal Docker network only, NO published ports, named volumes, tuned for 8 GB RAM shared with staging (explain shared_buffers, work_mem, max_connections, wal_level=replica, archive_mode=on, archive_timeout=300 for our 5-minute RPO).
- Caddy: TLS with the Cloudflare origin certificate (mounted from /etc/ssl/cloudflare, not in Git); real client IP from CF-Connecting-IP, trusted only because the origin accepts Cloudflare only. Hosts: api. -> medusa store routes and /hooks/*; admin. -> medusa admin (/app, /admin, /auth for users); staging./staging-api./ staging-admin. -> staging stack. Block /admin and /app on the api host. The apex and www stay on the Cloudflare Pages coming-soon site until launch; prepare (but don't activate) the storefront host block for the cutover in Phase 15. Baseline security headers (the full CSP comes in Phase 12).
- Scripts: infra/scripts/staging-up.sh / staging-down.sh, deploy.sh <env> <image-tag>, rollback.sh <env>, status.sh.
- Memory limits so production keeps priority when staging is up; a resource budget table for KVM 2.
- A one-time script to load the catalogue into staging: export from my local database (products, categories, settings, content - no test orders or customers) and import into staging, re-runnable.
```

### Task 2B.3 · Cloudflare for the server

```text
Task 2B.3: Cloudflare settings that need the server. PRD: section 8 (Cloudflare in front), section 10 (cache rules), section 12 (bots, OTP), Appendix E step 5, Appendix B (webhook paths skip bot checks), test T38.
Domain, DNS basics, R2 and Turnstile already exist from Task 2A.1.

Extend infra/cloudflare/ with click-by-click steps (optional API scripts) for:
- DNS records api, admin, staging, staging-api, staging-admin -> VPS IP, proxied
- SSL/TLS Full (strict); a 15-year origin certificate installed on the server (files never in Git); HSTS
- WAF managed rules on; skip rule for /hooks/* on api. and staging-api.; optional block of non-India traffic to admin./staging*. (explain the trade-off)
- The ONE free rate-limit rule on the OTP paths /store/auth/otp/*
- Cache rules from PRD section 10: cache static assets and anonymous product/category HTML; bypass /cart, /checkout, /account, /order*, api., admin., requests with our session cookie, and /hooks/*
- Zero Trust Access applications for admin.* and staging*.* (allow named staff emails, one-time PIN or Google login, 12 h sessions); explain that Access is our second factor for admin (T38)
- Optional Authenticated Origin Pulls (mTLS) checked by Caddy
- Move webhooks: change the Razorpay TEST, Shiprocket and Meta webhook URLs from dev-api.<domain> to staging-api.<domain>; keep the dev tunnel for local work Verification checklist with curl: the origin IP directly must fail; admin without Access shows the Access login (T38); /hooks paths are not challenged; the coming-soon site on the apex is unchanged.
```

### Task 2B.4 · Deploy pipeline: GitHub Actions to staging and production

```text
Task 2B.4: continuous deployment. PRD: section 8 (how changes go live: 5 steps), section 19 (deploys at quiet hours, at most a minute of interruption).

Build .github/workflows/deploy.yml:
- On push to main: build backend and storefront images on GitHub runners (NOT on our VPS), tagged with the git SHA.
- Image transport, lowest cost: evaluate (a) GHCR with a retention policy keeping the last 5 tags (check the free storage limits for private packages in an org) vs (b) docker save | zstd, copy over SSH, docker load on the server, keeping the last 3 tags for rollback. Pick one in an ADR with numbers.
- Reach the server through Tailscale's GitHub Action (ephemeral auth key as a GitHub secret), so SSH never has to be open to GitHub's IP ranges.
- Staging: deploy automatically (start staging if it is down), run migrations, smoke checks (health endpoints, a product API call), report status.
- Production: a GitHub "production" environment with a required reviewer (me); backward-compatible migrations only (document the expand/contract rule in CLAUDE.md); start new container, health check, switch, stop old; smoke checks; automatic rollback to the previous tag if smoke checks fail.
- A manual "rollback" workflow taking an image tag.
- App secrets live in /srv/shivajewel/<env>/.env on the server (permissions 600, owned by the deploy user), filled by me from Bitwarden. Live Razorpay keys only in production, entered by me.
Write docs/runbooks/deploy-and-rollback.md in plain steps.
```

### Task 2B.5 · Backups and the first restore drill

```text
Task 2B.5: backups and restore. PRD: section 8 (backups and restore table, targets RPO 5 min / RTO 4 h), section 19, Appendix E step 7, Appendix F runbooks 7 and 8, test T28.

Implement:
- Continuous WAL archiving + weekly base backup with WAL-G (or pgBackRest: compare briefly in an ADR and pick one) to the R2 backups bucket from Task 2A.1, encrypted client-side (key in Bitwarden, not on GitHub), compressed. Inside a custom image extending the pinned postgres image, or as a sidecar; justify.
- Retention: 30 days of base backups + WAL.
- Nightly logical dump (pg_dump -Fc), encrypted (age or GPG), to R2: 30 daily + month-end copies for 12 months.
- Alerts (Telegram) if WAL archiving fails, the last base backup is older than 8 days, the last dump is older than 26 hours, or WAL is piling up locally (runbook 8: disk full).
- infra/scripts/restore.sh: given a target time or "latest", restores onto a FRESH server bootstrapped with Task 2B.1, then starts the app stack read-only for checks.
- docs/runbooks/07-restore-or-move.md and 08-disk-full.md with exact commands.
Then guide me through the FIRST timed restore drill (T28) on a temporary cheap VPS (hourly billing if available, deleted afterwards): every step, what to time, and a results table (start, end, data-loss window, problems found). Never print the encryption keys.
```

### Task 2B.6 · Uptime monitors for the server and the launch cutover plan

```text
Task 2B.6: finish monitoring and plan the launch switch. PRD: section 19 (uptime), section 23 (launch sequence), Appendix F runbook 2.
- Add UptimeRobot monitors: api /health/ready, staging home, and (from launch) home, a product page and checkout; alerts to my email and Telegram.
- Sentry: confirm staging and production releases are tagged by the deploy pipeline and source maps upload.
- Write docs/launch/cutover.md: the exact steps for launch day to move apex/www DNS from the Cloudflare Pages coming-soon site to the server's storefront (Caddy host block from Task 2B.2), switch webhook URLs to api.<domain> with LIVE keys, check SSL, cache rules, redirects and sitemap, and how to roll back to the coming-soon site within 5 minutes if something goes wrong.
```

**Phase 2B gate:** run **C.4** with the 2B milestone list, then the independent reviewer (**C.5**) on `infra/` with this focus: *"can anyone reach the origin, the database or the admin without Cloudflare and Access; are any secrets exposed; does the restore actually work?"*

<div class="pagebreak"></div>


# Phase 3 · Catalogue and data model

<div class="phasehead"><b>Weeks 3–4</b> · <b>PRD:</b> §13 (all), §14.4 search, §14.5 product fields, §18 data model, §20 Legal Metrology and prior price, Appendix D</div>

**Goal.** Products can be stored with every jewellery attribute, imported in bulk from the Appendix D spreadsheet, found by code or by a Hinglish word, and served through the store API with prices, real stock and the 30-day prior price. No customer-facing design yet.

**Before you start (owner):** the Appendix D sheet for at least 20 real products, with photos named by code.

**Milestone (gate)**

- [ ] A `jewellery` module stores all §18 product fields, linked to Medusa products and variants; real-metal fields exist but stay empty
- [ ] Categories, sub-categories, styles, occasions and filter values from §13 are seeded idempotently
- [ ] Product code generator and validator (SJ-NS-0142, variant suffixes); URL handles; 301 redirect table
- [ ] CSV import of the Appendix D sheet: validation report, dry run, images uploaded to R2, idempotent re-import
- [ ] Price history recorded on every price change (including sale prices); the API returns `prior_price_30d` with any discount
- [ ] Store API: list with all §13 filters and sorts, out-of-stock last, real stock status; product detail with specs and disclosure line
- [ ] Search API: code lookup (T01), typo plus Hinglish synonyms (T02), suggestions, zero-result logging (SR-06)
- [ ] 20 real products imported in the local environment (images in R2 under the dev prefix)

### Task 3.1 · Jewellery product attributes module

```text
Task 3.1: jewellery attributes data model. PRD: section 18 (Product, variant rows), section 13 (categories, filters, jewellery rules table), section 14.5 PD-05..PD-08, section 20 (Legal Metrology declarations), Appendix D columns.

Design and build a custom Medusa module "jewellery" (check the pinned version's docs for: module structure, data model DSL, service, module links to Product and ProductVariant, migrations generation):
- product_details (linked 1:1 to product): product_code (unique, validated format), style[], occasion[], finish_plating (enum from §13), base_metal, stones[], colour[], set_contents, net_quantity_text, weight_g (numeric with 1 decimal stored as integer decigrams, explain), dimensions_text, closure, anti_tarnish bool, country_of_origin (ISO code + name), maker_importer_name_address, hsn (default '7117'), gst_rate_bp (basis points, default 300), disclosure_line (default "Gold-plated imitation jewellery. Not real gold." editable), returnable bool, made_to_order_days nullable, video_url (YouTube only, validated), care_notes, seo_title, seo_description, is_real_metal bool default false.
- variant_details (linked 1:1 to variant): variant code suffix, size (bangle 2.2..2.10 / adjustable / ring), colour/stone variant, mrp_paise (BIGINT), weight override.
- real_metal_details (Phase 3, created now, empty): huid, purity, gross_weight_mg, net_weight_mg, certificate_no, certificate_lab, price parts (metal_paise, making_paise, stone_paise).
- Constraints in the migration: product_code unique and CHECK format; mrp_paise > 0; selling price must be ≤ MRP (enforce in the service + a test; explain where the selling price lives in Medusa's pricing module).
- Admin: a product widget (Medusa admin extension) to view/edit these fields, plain and functional.
- Store API: expose these fields in product responses for the storefront (decide: module link query via the pinned version's query/graph API, documented in an ADR).
Tests: unit for validation; integration creating a product with details via the workflow/API and reading it back.
Plan first, including the exact Medusa APIs you will use with doc links.
```

### Task 3.2 · Taxonomy, codes, URLs and redirects

```text
Task 3.2: catalogue structure. PRD: section 13 (main categories table, other ways to shop, filters, product codes and URLs), section 19 (SEO: canonical, 301 redirects), test T26.

Build:
- Idempotent seed: the 8 main categories and sub-categories (with code prefixes SJ-NS, SJ-BG/SJ-KD, SJ-CH/SJ-PD, SJ-MS, SJ-ER, SJ-RG, Bridal (curated collection, no prefix), SJ-AC), collections for occasions (Bridal & wedding, Festive, Daily wear & office, Party & kitty, Gifting), styles, price bands, New arrivals / Bestsellers / Sale as rule-based or curated collections (explain which).
- Product code service: next code for a category prefix (gap-tolerant, never reused, safe under concurrent creation - test it), variant suffix rules (SJ-BG-0310-2.6), parse "0142" or "sj-ns-0142" or "SJ NS 0142" to a canonical code.
- Handle (URL slug) rules: /product/<slugified-name>-<code-lowercase>/ ; categories /<category>/<sub>/.
- Redirects module: table (from_path unique, to_path, status 301, created_by, created_at); automatically insert a redirect when a product handle or category handle changes; store API route to resolve a path; the storefront middleware will use it later. Prevent redirect loops/chains (test).
Tests for parsing, concurrency of code generation, and automatic redirect on rename (T26 at API level).
```

### Task 3.3 · Bulk CSV import (Appendix D)

```text
Task 3.3: catalogue import. PRD: AD-01 (bulk import/export by CSV, duplicate product), Appendix D, section 18, section 12 (uploads), section 16 (photo standards, file names by code).

Build an import pipeline usable from the admin (a custom admin page "Import catalogue") and from a CLI:
1. Upload CSV (+ a zip of images, or images already uploaded to an R2 "incoming/" folder named by code).
2. Validate every row against the Appendix D rules (zod schema shared in packages/shared): required fields, enums from §13, code format, price ≤ MRP, GST rate, images exist, YouTube URL valid, country of origin present. Produce a row-by-row report (OK / error with reason) and a DRY RUN summary (create N, update M, unchanged K) BEFORE anything is written.
3. On confirm: create/update products, variants, prices, inventory levels, jewellery details, category and collection links in a Medusa workflow per product (so a failed product rolls back cleanly and others continue). Idempotent: re-importing the same file changes nothing.
4. Images: resize originals? NO - store originals in R2 (served via Next.js image optimisation later); strip EXIF; reject > 10 MB or non-JPEG/PNG/WebP; order by suffix _01, _02...
5. Export: current catalogue to the same CSV format (round-trip test: export -> import = no changes).
6. "Duplicate product" admin action creating a draft copy with a new code.
Run as a background job with progress; large files must not block the API.
Then import the 20 real products into my local environment and paste the report.
```

### Task 3.4 · Price history and the 30-day prior price

```text
Task 3.4: price history. PRD: PD-04 (prior price from 1 Jan 2027), section 18 (Price history), section 20 (E-Commerce Amendment Rules 2026), section 21 (real discounts only), OF-02 (scheduled sale prices).

Build a price_history table (variant_id, price_paise, price_type: base|sale, price_list_id nullable, valid_from, valid_to, source: admin|import|scheduled|system, changed_by) and keep it complete:
- Find the reliable way, in the pinned Medusa version, to observe every price change: base prices and price-list (sale) prices, from admin, import and scheduled price lists starting/ending. Prefer events or workflow hooks; if a path has no hook, add a nightly reconciliation job that snapshots effective prices and closes/opens history rows. Document the approach in an ADR.
- Service: lowestPriceInPrevious30Days(variantId, at=now) -> paise, excluding the current discounted price window itself as required by the rule wording (check the PRD text; if ambiguous, ask me and record the decision).
- Store API: product/variant responses include { price, mrp, discount_percent, prior_price_30d } where prior_price_30d is present whenever a discount is shown.
- Guard: a scheduled sale whose "MRP" was raised in the last 30 days is flagged in admin (inflated MRP check).
Tests: price changes over simulated time (use fake timers / explicit dates), sale start/end, import changes.
```

### Task 3.5 · Listing API with filters, sorts and real stock

```text
Task 3.5: product listing API. PRD: PL-01..PL-07, section 13 (filters and sorting table incl. country of origin filter), PD-08 (stock status from real counts), section 10 (cache rules), section 19 (performance).

Build a store API route GET /store/catalog/products (or extend Medusa's store products route via the pinned version's recommended extension pattern; explain the choice) that supports:
- filters: category/sub-category, style, occasion, finish, stones, colour, size, price range (paise), discount buckets (10/20/30%+), in-stock only, country of origin (Made in India / Imported)
- sorts: featured, newest, bestselling (from order counts, refreshed by a job), price asc/desc, biggest discount, top rated (placeholder until reviews in P2)
- out-of-stock items always after in-stock items
- response: product cards (name, code, handle, first two image URLs, price, mrp, discount, prior price, badges: New / Bestseller / Anti-tarnish / "Only N left" ONLY when real available stock ≤ threshold), facet counts for each filter value given the current filters, total count, cursor or offset paging ("Showing 24 of 137")
- available stock = stocked - reserved, at the store's stock location, minus the bestseller buffer from decision 18 (configurable per product)
- performance: SQL with proper indexes (add a migration with indexes for every filter/sort column); no N+1 (prove with a query count test); p95 < 300 ms for 2,000 products locally (seed a perf dataset)
- caching: response headers allowing Cloudflare/Next caching for anonymous requests with short TTL and tag-based revalidation hooks we'll call when price/stock changes (design the "revalidate" event now).
Tests for every filter, combination, facet counts, stock badge rules (no fake scarcity), and ordering.
```

### Task 3.6 · Search: product codes, typos and Hinglish

```text
Task 3.6: search. PRD: SR-01..SR-06, section 7 (PostgreSQL search at launch; Meilisearch later at ~2,000 products), tests T01 and T02.

Build search on PostgreSQL only (no new service):
- A search_document table maintained by subscribers/jobs when products change: product id, code, name, category names, styles, occasions, stones, finish, colour, synonyms-expanded text, tsvector, trigram index (pg_trgm extension via migration; check it is allowed in our Postgres image).
- Synonym dictionary table editable in admin, seeded with: jhumka/jhumki/jhumke, kada/kade/kde/kadaa, mangalsutra/mangalsutr/mangal sutra, haar/necklace/neckless/necklce, AD/american diamond/cz, mojonight/moissanite/mozonite, pandant/pendant/pendent, choker/chokar, rajwadi/rajwada/rajwari, kundan/kundun, polki/polky, bangle/bangal/chudi/choodi, tikka/teeka/maang tikka, payal/anklet.
- GET /store/search?q= : (1) if q parses as a product code ("0142", "SJ-NS-0142", "sj ns 0142") return {redirect: product handle} (T01); (2) else full-text + trigram similarity ranking with synonym expansion (T02: "kde" finds kadas, "mojonight" finds moissanite), in-stock boosted.
- GET /store/search/suggest?q= (min 2 chars): top 6 products (name, image, price) + top 3 categories, p95 < 150 ms.
- Popular searches endpoint (from logs, last 30 days) for SR-05.
- Search log table (query normalised, results count, clicked product, session hash - no personal data); admin report: top searches and zero-result searches (SR-06).
- Interface SearchProvider so Meilisearch can replace it in Phase 17 without touching callers (ADR).
Tests: T01, T02, misspellings list, ranking sanity, injection-safe query building, rate limit on suggest.
```

**Phase 3 gate:** run **C.4**.

<div class="pagebreak"></div>

# Phase 4 · Customer identity and privacy

<div class="phasehead"><b>Weeks 4–5</b> · <b>PRD:</b> AC-01..AC-05, CO-02, CO-03, CO-04, TR-01, §12 (OTP login, ownership, logs), §18 (consent record), §20 (DPDP)</div>

**Goal.** Customers log in with a one-time code on WhatsApp, safely. Bots can't run up the message bill. Nobody can open another person's data. Consent is recorded, and "delete my data" works.

**Before you start (owner):** the WhatsApp Cloud API number is verified and the **authentication (OTP) template is approved**. Until approval, a development "console" sender is used. Turnstile keys are in Bitwarden.

**Milestone (gate)**

- [ ] OTP auth provider: request and verify; codes hashed; 5-minute validity; 5 attempts; Indian numbers only
- [ ] Limits: 3 per 10 minutes per number, per-IP and per-day caps, Turnstile verified on the server, daily OTP spend cap with alert (**T21, T37**)
- [ ] Customer accounts with phone as the login ID; guest carts; a guest becomes a customer after OTP; addresses with pincode lookup
- [ ] Ownership guard used by every customer-data route, with an automated test sweeping all routes (**T34**)
- [ ] Consent records (marketing, WhatsApp, cookies) with history; preferences API (AC-04)
- [ ] "Delete my data" request → erasure job that keeps invoices as tax law requires (**T25**)
- [ ] Independent reviewer (C.5) run on auth and ownership

### Task 4.1 · WhatsApp sender (minimal) with a development double

```text
Task 4.1: a minimal WhatsApp Cloud API client used first for OTPs. PRD: section 7 (messages row), section 9 (WhatsApp Cloud API costs), section 14.14, section 12 (OTP login).

Build apps/backend/src/lib/whatsapp/ (the full notification provider comes in Phase 10, reuse this):
- interface WhatsAppSender { sendTemplate(to, templateName, language, components, idempotencyKey) }
- MetaCloudSender: calls the Graph API messages endpoint for our phone number id (verify the current Graph API version and payload format for authentication templates with a copy-code button in Meta's docs; keep the version in env), with timeout, retries on 5xx/429 with backoff, and error mapping (invalid number, not a WhatsApp user, template paused, rate limited).
- ConsoleSender for dev/test: logs a masked line and writes the message to a local table/file the tests can read. Selected by env WHATSAPP_PROVIDER=console|meta.
- Never log the OTP code or the full phone number.
- Message log table (event, channel, template, to_masked, provider_message_id, status, error, created_at); delivery status webhook route POST /hooks/whatsapp that verifies Meta's X-Hub-Signature-256 on the raw body and the GET verification challenge, stores status updates idempotently.
Tests with recorded fixtures for success, failure and status webhooks; signature tests (valid, invalid, missing).
```

### Task 4.2 · OTP login as a Medusa auth provider

```text
Task 4.2: customer login by WhatsApp OTP. PRD: AC-01, CO-02, section 12 (OTP login row), tests T21, T37.

First check whether the pinned Medusa version has any built-in phone/OTP auth provider; if not, implement a custom auth module provider (check docs for the provider interface, and how customer registration and JWT/session issuance work for custom providers). Then:
- POST /store/auth/otp/request {phone, turnstileToken}:
  * normalise to E.164, accept only +91 mobile numbers (10 digits starting 6-9)
  * verify Turnstile server-side (siteverify) using CF-Connecting-IP
  * rate limits in Redis (atomic, sliding window): 3 requests / 10 min / phone; N / hour / IP; M / day / phone; global daily OTP send cap from settings -> when exceeded: refuse, alert owner (once)
  * generate a 6-digit code with crypto RNG, store only an HMAC/scrypt hash + expiry (5 min) + attempts
  * enqueue sending via WhatsAppSender (idempotency key per request)
  * response never reveals whether the phone has an account; same timing for all outcomes
- POST /store/auth/otp/verify {phone, code}: max 5 attempts then the code is burned; constant-time compare; on success create the customer if new (phone as identity, email optional) and issue the session/token per Medusa's auth flow; merge the guest cart into the customer's cart.
- Session security: HttpOnly, Secure, SameSite=Lax cookies (or Medusa's token mechanism - follow the pinned version and explain), session lifetime, logout, "log out of all devices".
- Admin setting for caps; an "OTP spend today" counter visible to the owner.
Tests: T21 (4th request in 5 min blocked with a wait message), T37 (50 requests from one IP for different numbers blocked + alert), expiry, attempts, replay, non-Indian number, Turnstile failure, timing-safe.
```

### Task 4.3 · Ownership guard and the route sweep test

```text
Task 4.3: ownership enforcement. PRD: section 12 (Ownership row), section 10 promise 4, TR-01, test T34.

Build:
- A shared guard (src/api/_guards/ownership.ts) used by every store route that reads or changes an order, address, invoice, return, refund request, review, payment session or cart: it loads the resource scoped to the authenticated customer id (or a verified guest-order token), never by id alone. Not found and not-yours return the same 404. Log a security event (masked) on foreign-id attempts and count them for alerting.
- Guest order access token: a signed, expiring token (or an OTP-verified session) for TR-01 so the public tracking page can show the address/invoice only after an OTP to the order's phone.
- Public IDs: use non-sequential ids for anything in URLs (Medusa ids are already random; our own tables must not expose serial ids; order "display numbers" like SJ10482 are never sufficient on their own to fetch data).
- An automated sweep test: enumerate all /store/* routes from the router, and for each route that takes an id, create resources for customer A and B and assert B gets 404 for A's ids (T34). New routes added later automatically fall under this test; a route can only opt out with an explicit, reviewed annotation.
```

### Task 4.4 · Addresses and pincode lookup

```text
Task 4.4: addresses. PRD: CO-03, CO-04, PD-09 (pincode memory), section 19 (localisation).

- Pincode dataset: load India Post's public pincode directory (data.gov.in "All India Pincode Directory" CSV, check licence/attribution) into a pincode table (pincode, office, district, state, state_gst_code) via a reproducible import script; the dataset file is not committed if large - document where to get it. Do NOT call a third-party pincode API at runtime.
- GET /store/pincode/:pin -> { city, district, state, state_gst_code, deliverable (filled in Phase 9), cod_allowed (Phase 5), same_day_eligible (Phase 5) } with caching.
- Address validation (zod, shared with storefront): name, 10-digit Indian mobile, 6-digit pincode that exists, house/flat, area/street, landmark optional; state derived from pincode (not free text); max lengths; plain-language error messages from PRD CO-04.
- Saved addresses for customers with a default flag; ownership guard applies.
- Store the address COPY on the order (Medusa does this; verify) so later edits don't change old orders.
Tests for validation, state derivation, ownership.
```

### Task 4.5 · Consent records, preferences and account deletion

```text
Task 4.5: privacy. PRD: AC-04, AC-05, GL-06, HM-11, CO-09, section 18 (Consent record), section 19 (data retention), section 20 (DPDP Act and Rules), test T25.

Build a "privacy" module:
- consent_record (append-only): customer_id or anonymous id, purpose (marketing_whatsapp, marketing_email, analytics_cookies, ads_cookies), action (given|withdrawn), source (checkout, account, banner, signup form), notice_version, ip_hash, user_agent_hash, created_at. Current consent = latest row per purpose.
- Preferences API: GET/PUT /store/customers/me/preferences; withdrawal must be as easy as giving consent.
- Cookie consent: API for the storefront banner to record anonymous choices (Phase 13 builds the banner).
- Deletion request: POST /store/customers/me/delete-request (OTP-confirmed) -> a queued erasure job that: anonymises name/phone/email/addresses on the customer and on orders, deletes saved addresses, carts, wishlist (P2), consent history beyond what's needed to prove consent, message logs content; KEEPS invoice copies with the minimum fields tax law requires for 72 months (PRD §19; CA to confirm); blocks deletion while an order is open (not delivered/returned) and tells the customer why; sends a confirmation; writes an audit entry.
- Data export (right of access): JSON of the customer's data on request.
- Retention jobs skeleton (run daily): delete return photos/videos 6 months after closure, COD bank details after refund, logs beyond 1 year (wire up fully in Phase 8).
Tests: T25 end-to-end at API level, consent history, withdrawal, open-order block.
```

**Phase 4 gate:** run **C.4**, then **C.5** with the area set to *"customer auth, OTP, sessions, ownership guard and privacy module"*.

<div class="pagebreak"></div>

# Phase 5 · Cart, pricing, GST, promotions, shipping and COD rules

<div class="phasehead"><b>Weeks 5–6</b> · <b>PRD:</b> CT-01..CT-08, CO-05..CO-09, CO-13, CO-15, CO-16, OF-01..OF-03, §12 (every rupee, coupons), §20 (GST, PAN, e-way bill), §21 (policies)</div>

**Goal.** The server alone decides every rupee: item prices, discounts, prepaid saving, GST split, shipping, COD fee and the final total. Business rules (COD limits, PAN, blocked pincodes) are enforced on the server and configured from admin.

**Milestone (gate)**

- [ ] Store settings module holds every configurable value from `docs/decisions.md`, with an admin page and an audit trail
- [ ] GST tax provider: 3% inclusive (rate per product), CGST + SGST inside Delhi, IGST elsewhere, place of supply = delivery state; shipping, COD fee and gift wrap rates configurable (CA confirmed)
- [ ] Shipping options: standard (free above the threshold, else ₹79) and same-day for NCR pincodes before the 1 pm cut-off
- [ ] COD rules engine: max value, blocked pincodes and numbers, refusal count, never at ₹2 lakh or more; COD fee
- [ ] Prepaid saving applied only to online payment methods; the total is recomputed when the method changes
- [ ] Coupons: every OF-01 type, per-customer limits, atomic usage counting (**T35**), clear errors (**T08**)
- [ ] `computeCheckoutTotals()` is the single source of truth; the client total is ignored and logged (**T33**); PAN required above ₹2 lakh (**T13**)
- [ ] Gift wrap add-on, never pre-ticked; free-shipping progress data for CT-06

### Task 5.1 · Store settings and switches module

```text
Task 5.1: settings and emergency switches. PRD: AD-13 (settings), AD-22 (switches: COD off, pause checkout, hide a payment method, P2 switch gateway), section 21 policies, docs/decisions.md, test T41 (later).

Build a "store_settings" module:
- typed settings with zod schemas and defaults from docs/decisions.md: free_shipping_threshold_paise, standard_shipping_fee_paise, same_day_fee_paise, same_day_cutoff_ist ("13:00"), same_day_pincodes (list or pincode ranges), cod_enabled, cod_max_order_paise, cod_fee_paise, cod_blocked_pincodes, cod_max_refusals (2), prepaid_saving {type: flat|percent, value, cap_paise}, refund_single_approver_limit_paise, return_window_days (7), damage_report_hours (48), reservation_minutes (15), unpaid_order_close_minutes (60), cod_confirm_call_after_hours (12), cod_auto_cancel_hours (24), otp_daily_cap, high_value_review_paise, packing_video_above_paise (2000_00), bestseller_buffer_default (1), eway_bill_threshold_paise (50000_00), pan_required_above_paise (2_00_000_00), announcement_bar text.
- switches: checkout_paused {on, message}, online_payment_enabled, cod_enabled, payment_methods_hidden[], active_gateway (razorpay | cashfree-P2).
- Read path cached in Redis with immediate invalidation on change; every change writes an audit entry (actor, old, new). Admin page to edit (owner role only - role enforcement comes in Phase 11; leave a TODO hook that Phase 11 will wire).
- Public store endpoint exposing only safe public settings (thresholds, fees, announcement, switches state for UI messaging).
Tests: validation, cache invalidation, audit entries.
```

### Task 5.2 · GST tax provider

```text
Task 5.2: GST. PRD: section 13 (GST row: HSN 7117 at 3% on full value), section 20 (GST, place of supply), AD-05 (CGST+SGST inside Delhi or IGST), test T15. CA confirmations are recorded in docs/decisions.md.

Implement a custom tax module provider for the pinned Medusa version (check the tax provider interface and how tax-inclusive prices are handled) that:
- uses the product's gst_rate_bp (default 300) and hsn from the jewellery module
- prices are GST-inclusive; tax per line = round(lineTotalPaise * rate / (10000 + rate)) using money.ts rounding; record taxable value + tax per line
- place of supply = state of the shipping address (from pincode -> state_gst_code); seller state code = 07 (Delhi). Same state -> split into CGST and SGST (half each; define how an odd paisa is split, ADR); different state -> IGST.
- shipping, COD fee and gift wrap tax rates come from settings (CA decides; default = same as principal supply, i.e. 3%, flagged "CA to confirm")
- returns per-line tax breakdown that invoices (Phase 8) will use verbatim Tests: Delhi vs Maharashtra (T15), mixed carts, discounts applied before tax split, rounding over many lines so the sum of line taxes equals the invoice tax exactly, odd-paisa split.
```

### Task 5.3 · Shipping options, delivery promises and same-day rules

```text
Task 5.3: shipping options at checkout. PRD: CO-05, PD-09, CT-06, section 21 (delivery and shipping fee), decision 15 (same-day Delhi NCR, manual booking, 1 pm cut-off).

Build (Shiprocket integration itself comes in Phase 9; use an interface now):
- interface ServiceabilityProvider { check(pincode, weightG, cod: boolean) -> {deliverable, codAvailable, etaDays: {min,max}, courierHint} } with a StaticProvider (rules + table) for now and Shiprocket later.
- Shipping options exposed to the cart: Standard (free if cart subtotal after discounts ≥ threshold, else fee) and Same-day/next-day NCR (only if pincode in same_day_pincodes and all items are ready stock; if ordered after cut-off IST, label it next-day). Use Medusa fulfillment/shipping options with a custom fulfillment provider or calculated prices (check docs; ADR).
- Delivery date estimate: from dispatch SLA (24-48h, made-to-order lead time max across items) + ETA, skipping Sundays and a configurable holiday list; display string "Delivery by Tue, 23 Dec".
- Free-shipping progress: amount remaining for CT-06.
Tests: threshold boundaries, cut-off at 12:59 vs 13:01 IST, made-to-order items, non-NCR pincode, holidays.
```

### Task 5.4 · COD rules engine and the PAN rule

```text
Task 5.4: COD and high-value rules. PRD: CO-07, CO-16, section 20 (PAN Rule 159 / Form 97; section 186 cash limit), section 21 (COD policy), Flow C, decision 10, tests T13.

Build a pure, fully unit-tested rules function evaluateCheckoutRules(context) -> { codAllowed, codReason, panRequired, holdForReview, reviewReasons[] } where context has cart total, items, pincode, phone, customer history (refusals count, previous orders), IP velocity counts, settings and switches.
Rules:
- COD only if cod_enabled switch on, total ≤ cod_max_order_paise, pincode not blocked, serviceable for COD, phone/customer refusal count < cod_max_refusals, customer not tagged "COD blocked", and total < ₹2,00,000 (hard-coded legal floor that settings can never exceed - test that a misconfigured setting can't enable it)
- PAN (or Form 97 declaration) required if total > ₹2,00,000; validate PAN format (AAAAA9999A) and store it encrypted at rest (application-level encryption with a key from env; ADR); mask in admin.
- Review/hold reasons (AD-17 lean version): total ≥ high_value_review_paise, first-time COD above a value, ≥ N orders from same phone/address/IP in 24h, blocked pincode attempts.
- Every "no" has a plain-language reason the storefront can show ("COD is available up to ₹5,000").
Expose results on the cart/checkout API. Tests: every rule boundary, T13.
```

### Task 5.5 · Promotions, coupons and the prepaid saving

```text
Task 5.5: offers. PRD: OF-01, OF-02, OF-03, CT-03, CO-13, PD-16, section 12 (coupons row), section 21 (prepaid saving), tests T08, T35.

Use Medusa's promotions module wherever it fits (check what the pinned version supports: percentage, fixed, free shipping, buy X get Y, rules on cart total, product/category, customer group, usage limits, campaigns with start/end) and add only what's missing:
- coupon types from OF-01: % off, flat off, free shipping, buy X get Y, first order only, prepaid-only, category-specific, min cart value, per-customer limit, expiry
- per-customer usage limit and first-order rule, enforced at payment time on the server
- ATOMIC usage counting: a single-use or limited coupon can't be over-used by two tabs at once (T35) - reserve the usage in the same transaction/lock as the payment attempt, release it if the payment fails or the hold expires. Verify how Medusa counts usage (at cart completion?) and close any race (ADR).
- prepaid saving: applied automatically only when the selected payment method is online; removed when switching to COD; shown as its own line; respects cap
- "coupons you qualify for" endpoint for CT-03/PD-16 (public, no personal data)
- error messages: expired, not started, below minimum (show amount missing), not applicable to items, already used, limit reached (T08)
- OF-03: a countdown is allowed only for promotions with a real end time; expose ends_at only then Tests: T08 cases, T35 concurrency test against real Postgres (two parallel checkouts using one single-use code -> exactly one succeeds), stacking rules (decide with me: one coupon + prepaid saving allowed?).
```

### Task 5.6 · One source of truth for totals

```text
Task 5.6: server-side totals. PRD: CO-08, CO-15, CT-04, CT-05, section 12 (Every rupee row), test T33.

Create computeCheckoutTotals(cartId, {paymentMethod, shippingOptionId}) in one module, used by: the cart API, the "start payment" step (Phase 6), and order confirmation checks. It loads fresh prices, stock, promotions, settings and switches from the database and returns:
{ lines[{variant, qty, unit_price, line_total, discount, taxable, tax_lines}], subtotal, discount_total, prepaid_saving, shipping, cod_fee, gift_wrap, tax_total (cgst/sgst/igst), grand_total, currency: 'INR', rules: evaluateCheckoutRules(...), warnings[] (price changed, item sold out, coupon expired) } All amounts integer paise. Gift wrap + message card as a paid add-on (CT-08), never pre-selected.
- Any client-supplied price/total field on any route is rejected by zod (unknown keys) or ignored, and an attempt with a tampered total is logged as a security event (T33).
- If anything changed since the customer last saw the total (price, stock, coupon), the API returns the new total and a "changed" flag that the storefront must show before payment.
- Property-based tests (fast-check) asserting invariants: grand_total = sum of parts; tax lines sum to tax_total; no negative amounts; discounts never exceed the subtotal; COD fee only with COD.
Document the full formula in docs/pricing.md for the owner and CA, with 3 worked examples.
```

**Phase 5 gate:** run **C.4**.

<div class="pagebreak"></div>


# Phase 6 · Payments and order integrity: the core

<div class="phasehead"><b>Weeks 6–8</b> · <b>PRD:</b> §9 (what happens when a customer pays), §10 (all), §15 Flows C and D, CO-06, CO-10, CO-11, OP-04, OP-05, AD-21 · <b>The most important phase. Do not rush it.</b></div>

**Goal.** The PRD's five promises are proven by tests: no lost orders, no double charges, the same piece never sold twice, no leaked data, and quick recovery.

<div class="callout">
<b>Read this before starting.</b> Medusa already has carts, payment sessions, cart completion and inventory reservations. Its reservations, though, are made when the cart completes, and they have no expiry. The PRD needs stock <b>held for 15 minutes from the moment the customer taps Pay</b>, and the order <b>confirmed by the webhook</b>. Task 6.1 is therefore a design task: Claude studies how the pinned Medusa version really works, then writes the design down for you to approve before any code. Insist on this step.
</div>

**Before you start (owner):** Razorpay **test** keys and a webhook secret (test mode) in Bitwarden. In the Razorpay dashboard: auto-capture on, webhook URL `https://dev-api.<domain>/hooks/...` through the Phase 2A tunnel (Claude will give you the exact path; it moves to `staging-api.` in Phase 2B), events to be listed in Task 6.3.

**Milestone (gate)**

- [ ] ADR-010 "Checkout, hold and confirmation design" approved by you and reviewed by the independent reviewer
- [ ] Razorpay payment module provider: order creation for the server-computed amount, status fetch, refund call, webhook action mapping
- [ ] Stock holds: atomic, with expiry, released every minute, converted to the order without a gap (**T07**, **T42**)
- [ ] Webhook endpoint: raw-body signature check, event log with a unique event ID, 200 within 1–2 s, processing in the queue (**T29**, **T39**)
- [ ] Confirm-order workflow: one transaction for payment link, stock to sale, ledger row and invoice-number reservation; amount and currency checked (**T09**, **T33**)
- [ ] Order ops status machine with allowed moves and history; unpaid orders close at 60 minutes (**T12**)
- [ ] Payment failure, retry and change of method create one order and one payment (**T10**); browser closed mid-payment still confirms (**T11**); crash after payment recovers (**T31**)
- [ ] Two payments for one checkout: the second is auto-refunded (**T30**); a late payment after the hold expired and the piece sold is auto-refunded with an apology (**T32**)
- [ ] COD flow: placed → confirm or cancel → auto-cancel at 24 h (**T14** at API level); cancel before dispatch with auto-refund (**OP-04**)
- [ ] Reconciliation jobs (15-minute payments, double capture, late payment) write to an exceptions table and alert
- [ ] Counter-sale API racing an online payment: only one wins (**T42**)
- [ ] Dev test harness page completes a real Razorpay **test** payment locally, with the webhook arriving through the tunnel

### Task 6.1 · Design first: checkout, hold and confirmation (no code)

```text
Task 6.1: DESIGN ONLY, no production code. PRD: section 9 (10 steps), section 10 (all), section 15 Flow D, CO-10, CO-11, CO-15, tests T07, T09-T12, T29-T33, T39, T42.

Study the pinned Medusa version's source and docs for: cart completion workflow (where it validates inventory, creates reservations, authorizes payment, creates the order), payment sessions and payment collections, the payment provider interface (initiatePayment, authorizePayment, capturePayment, refundPayment, getPaymentStatus, getWebhookActionAndData or current equivalents), the built-in /hooks/payment/:provider route and what it does with webhook actions (does it complete the cart / process payment?), inventory reservations API, the locking module, and workflow compensation.
Then write docs/adr/010-checkout-hold-confirmation.md covering:
1. Sequence diagrams (mermaid) for: prepaid happy path; customer closes browser; payment fails then retries with another method; two tabs pay twice; payment arrives after hold expired (piece still available / piece sold); webhook arrives before/after client callback; process crash at each step; COD path.
2. HOLD: when created (on "Pay"), how stock is reserved atomically with expiry (custom checkout_hold table + Medusa reservation items, or another approach), the lock strategy (locking module keys on inventory item ids, always acquired in sorted order to avoid deadlocks), how holds convert into the order's reservation WITHOUT a window where another buyer can take the unit, and the expiry job. Also the database-level guard: can we add CHECK (reserved_quantity <= stocked_quantity) on Medusa's inventory_level safely? (backorders disabled) - evaluate risk.
3. CONFIRM: single idempotent function confirmOrderFromPayment(provider, providerPaymentId, source: webhook|client_callback|reconciliation) - what it checks (signature already verified, payment status captured, amount and currency equal our computed amount for that checkout, hold still valid), what it does in which transaction, and what it does when the hold has expired.
4. EVENT LOG: payment_event table (provider, event_id unique, type, payload hash, received_at, processed_at, result, attempts) and the "save first, ack fast, process in queue" flow; how we get the event id from Razorpay (x-razorpay-event-id header - verify) and how we handle events without one.
5. ORDER OPS STATUS MACHINE: states and allowed transitions exactly from PRD section 10, how they map to Medusa's own order/payment/fulfillment statuses, and where each transition is triggered.
6. Timers: hold expiry (1 min job), pay-now reminder at 15 min (only if stock available), unpaid close at 60 min, COD call at 12 h, COD cancel at 24 h.
7. Failure matrix table: for every step, "if the process dies right after this step, what state is left and which mechanism repairs it" (webhook retry, reconciliation, expiry job).
8. Which tests prove each promise (T-numbers) and what new tests we add.
List every Medusa API you rely on with links. Mark anything unverified. Ask me questions at the end.
I will review this with our independent reviewer before any code is written.
```

**Owner step:** send ADR-010 to the independent reviewer (prompt **C.5** pointed at the ADR, or a human). Fix the design before going on.

### Task 6.2 · Razorpay payment module provider

```text
Task 6.2: implement the Razorpay payment provider per ADR-010. PRD: section 7 (we own this code), section 9 (Razorpay row), CO-06, section 12 (card data).

Implement src/modules/razorpay as a Medusa payment module provider for the pinned version:
- Use Razorpay's official Node SDK (pin version) or plain HTTPS with our own small client - decide in the ADR (fewer dependencies vs convenience). Keys from env; test vs live chosen by env, never by code.
- initiatePayment: create a Razorpay Order for EXACTLY the amount from computeCheckoutTotals (paise), currency INR, receipt = our checkout id (≤ 40 chars), notes {cart_id, hold_id, env}; store razorpay order id on the payment session. One Razorpay order per hold; re-use it on retry within the hold window if the amount is unchanged; otherwise create a new one and mark the old one superseded.
- getPaymentStatus / authorize / capture: fetch from Razorpay (auto-capture on); map statuses carefully (created, authorized, captured, failed, refunded).
- refundPayment: implemented in Phase 7 with idempotency; leave a typed stub that throws "not yet".
- webhook action mapping per the pinned provider interface, but the heavy lifting goes to our event log + queue (Task 6.3).
- Client-callback verification: verify razorpay_signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret) with timing-safe compare, THEN fetch the payment from Razorpay's API server-side and pass it to confirmOrderFromPayment(source: client_callback). Never trust client fields beyond the ids.
- Strict timeouts, retries only for idempotent GETs, no secrets in errors/logs.
Tests: unit tests with recorded fixtures (msw), signature tests, amount mismatch, superseded orders.
Register the provider in medusa-config for the India region only.
```

### Task 6.3 · Webhook endpoint, event log and queue processing

```text
Task 6.3: webhooks. PRD: section 10 ("Payment webhooks: eight rules"), section 9 (reply within 5 s, 24-hour disable), Appendix B, tests T29, T39.

Implement per ADR-010:
- Route for Razorpay webhooks (use Medusa's /hooks/payment route if ADR-010 chose it, or our own /hooks/razorpay) with the raw body preserved (check the pinned version's middleware option for raw body).
- Rule 1: verify X-Razorpay-Signature = HMAC_SHA256(rawBody, webhook_secret), timing-safe; reject 400 if missing/invalid, log a masked security event.
- Rule 2: insert into payment_event with unique (provider, event_id); on conflict -> 200 and stop.
- Rule 3: respond 200 immediately after the insert; enqueue processing (BullMQ) with the event row id.
- Rules 4-6: the processor is idempotent, ignores stale/out-of-order events via the status machine, checks amount and currency against our checkout before confirming.
- Events to subscribe (give me the exact list to tick in the Razorpay dashboard, verified against their docs): payment.authorized, payment.captured, payment.failed, order.paid, refund.created, refund.processed, refund.failed, payment.dispute.* (for Phase 7).
- Processing failures retry with backoff; after the last attempt -> failed_jobs + owner alert; the event stays queryable for reconciliation.
- Admin: read-only webhook log view (later in Phase 11) - create the API now.
Tests: T29 (same event 3x -> one order, one ledger row, one message), T39 (refund and capture events out of order -> final state correct), invalid signature, unknown event types (stored, ignored), slow downstream (response still fast).
```

### Task 6.4 · Stock holds and the expiry job

```text
Task 6.4: stock holds. PRD: section 10 (stock reservations, counter sales), CT-05, CO-10, tests T07, T12, T42.

Implement the checkout_hold module per ADR-010:
- startPayment(cartId, paymentMethod): runs computeCheckoutTotals, refuses if checkout_paused or the method is switched off, then under locks (sorted inventory item ids) reserves every line atomically (all-or-nothing) with expires_at = now + reservation_minutes, creates/reuses the Razorpay order, and returns what the storefront needs to open Razorpay Checkout. If any unit is unavailable: no partial hold, return "sold out" per line BEFORE the customer pays.
- Database guard so reservations can never exceed stock (constraint or the atomic UPDATE pattern from PRD §10, as decided in ADR-010).
- expireHolds job every minute: releases expired, unconverted holds (idempotent, safe if two workers run).
- convertHoldToOrder: used by confirm; converts without a gap.
- Bestseller buffer (decision 18) respected.
Tests (all against real Postgres, using the concurrency helper):
- T07: 50 concurrent startPayment calls for the last unit -> exactly 1 hold, 49 "sold out"
- T42: counter sale (Task 6.8 API) racing a payment for the last unit -> exactly one succeeds; the other side gets sold out or (if already paid) an automatic refund path
- expiry releases stock; double-run of the job is harmless; hold conversion under concurrent expiry
- T12 part 1: unpaid hold released at 15 minutes (fake clock / adjustable setting)
```

### Task 6.5 · Order confirmation workflow and the ops status machine

```text
Task 6.5: confirm orders. PRD: section 9 step 5 (one transaction), section 10 (order statuses table, every change records who/when/why), section 15 (order lifecycle), section 18 (order fields: UTM source, risk flags), tests T09, T11, T31, T33.

Implement:
- confirmOrderFromPayment(...) per ADR-010 as a Medusa workflow with compensation, guarded by a lock on the checkout/hold and idempotent on provider payment id (DB unique: one provider payment -> one order; one order -> at most one "primary" captured payment).
- In one database transaction where Medusa allows (otherwise steps with compensation, as ADR-010 says): link payment, convert hold to sale/reservation, create order (Medusa cart completion), write ledger "payment captured" row (Phase 7 module: create the table now if needed, append-only), reserve the invoice number (Phase 8: create the counter now), set ops status Confirmed (Paid), copy UTM/source and risk flags from the cart, emit order.confirmed event for messages.
- order_ops module: ops_status enum, ops_status_history (from, to, actor_type user|system|customer|webhook, actor_id, reason, created_at, append-only), OrderOpsService.transition() enforcing the allowed moves from PRD §10 (single map in code + a DB trigger rejecting invalid pairs as defence in depth). Hold flag for the review queue (AD-17 lean) that blocks Packed until cleared by owner.
- Unpaid order close: pending-payment orders/checkouts closed after unpaid_order_close_minutes (T12 part 2); pay-now reminder event at 15 min only if stock still available (CO-10).
Tests: T09 (guest UPI success at API level: order, stock reduced, invoice number reserved, events emitted), T11 (no client callback, webhook only -> confirmed), T31 (kill the process between capture and order creation in a test - simulate by throwing after the payment fetch - then the webhook retry or reconciliation creates exactly one order), T33 (tampered amount -> rejected, logged), every allowed/forbidden transition.
```

### Task 6.6 · Payment failure, retries, double payment and late payment

```text
Task 6.6: the messy cases. PRD: CO-10, section 10 (reconciliation table rows 1-3), Flow D, tests T10, T30, T32.

Implement:
- Retry and change method: a failed payment leaves the order/checkout in Pending payment, hold kept until expiry; retry re-uses or recreates the Razorpay order per ADR-010; changing to COD re-runs totals (prepaid saving removed) and rules. Result: one order, one successful payment (T10).
- Double payment: if a second capture arrives for an already-confirmed checkout (two tabs), auto-refund the extra payment (full) via the refund engine (Phase 7 - create a "system refund request" now; it executes once Phase 7 lands; until then mark it for manual action and alert) and notify the customer (T30).
- Late payment: capture arrives after the hold expired. If the units are still available, re-hold and confirm; if sold, auto-refund in full + apology message + a configurable apology coupon (T32).
- Write each case to an exceptions table (type, refs, state, resolved_by) for the exceptions summary.
Tests for T10, T30, T32 with recorded webhook sequences.
```

### Task 6.7 · Reconciliation jobs

```text
Task 6.7: the safety net. PRD: section 10 (reconciliation table), section 11 (refunds stuck), section 19 (business alerts), Appendix F runbook 4, test T31.

Implement scheduled jobs (Medusa scheduled jobs or BullMQ repeatable jobs; ADR on which, and make sure only one instance runs even after we split server/worker):
- Every 15 min: fetch captured Razorpay payments for the last 2 hours (overlapping window, paginated, verify the API) and match to orders by razorpay order id/payment id. Missing order -> run confirmOrderFromPayment(source: reconciliation) (creates the order if stock is held/available, otherwise refund + message) and alert the owner. Double capture -> Task 6.6 path. Late payment -> Task 6.6 path.
- Hourly placeholders for Shiprocket status sync (Phase 9) and refunds stuck (Phase 7) - register them now as no-ops with TODOs and tests.
- Daily placeholders: COD remittance vs delivered COD orders (Phase 9), ledger vs Razorpay settlement report (Phase 7).
- Each run writes a reconciliation_run row (started, finished, checked, fixed, mismatches) and exceptions.
- Runbook docs/runbooks/04-money-taken-no-order.md: how the owner uses the admin reconciliation tool (Phase 11) - never by editing the database.
Tests: simulated Razorpay list responses with a missing order, a double capture, and a late payment.
```

### Task 6.8 · COD flow, cancellation before dispatch and counter-sale API

```text
Task 6.8: COD and cancellations. PRD: Flow C, OP-04, OP-05, CO-07, AD-21 (API part), section 10 (statuses:
COD placed -> COD confirmed / Cancelled), section 11 (automatic refunds), tests T14, T20 (partial), T24, T42.

Implement:
- COD checkout path: allowed only if evaluateCheckoutRules says so (server-side again at placement); creates the order with status "COD placed", converts the hold, emits cod.placed (Phase 10 sends the WhatsApp Confirm/Cancel template).
- POST /hooks/whatsapp quick-reply handling (wire in Phase 10) -> transition to COD confirmed or Cancelled; for now, an internal service method + admin API to confirm/cancel with reason.
- Timers: call-list flag at cod_confirm_call_after_hours; auto-cancel at cod_auto_cancel_hours (T14 API).
- Customer cancel before dispatch (OP-04): ownership-checked route; allowed only in Confirmed/COD states before Packed; releases stock; prepaid orders get an automatic full system refund request (executes in Phase 7); credit note in Phase 8.
- RTO/refusal counter on customer + phone for COD blocking (used by Task 5.4).
- Counter sale API (AD-21 backend): POST /admin/counter-sales {product_code, qty} -> atomic stock decrement using the same locks as holds; audit entry; returns remaining stock in < 300 ms (T24, T42 race).
Tests: T14 (API), cancellation rules per status, T42 race with counter sale.
```

### Task 6.9 · A bare test harness to pay locally (temporary, not the real storefront)

```text
Task 6.9: until the storefront exists (Phase 13), build a minimal, unstyled internal page to run real Razorpay TEST payments end to end on my computer (webhooks arrive through the Phase 2A tunnel, `pnpm tunnel:up`; later the same page works on staging).
- Route /dev/checkout-harness in the storefront app, enabled only when DEV_HARNESS=true (never in production; add a test that fails the production build if enabled); local only for now, behind Cloudflare Access once staging exists.
- Steps on one page: pick a variant, add to cart, enter a test address/phone (bypass OTP only in development/staging via a flagged test number), choose Standard/COD, show the server totals, "Pay" -> startPayment -> open Razorpay Checkout (official checkout.js) -> on success call the client-callback verify route -> poll order status.
- Show the order, hold, payment event log rows and ledger rows for that order (development/staging only).
Then give me a script of 10 manual scenarios to run with Razorpay test cards/UPI test ids (success, failure, close the popup, pay twice in two tabs, wait > 15 minutes then pay) and what I should see in each.
```

**Phase 6 gate:** run **C.4**. Then **C.5** in a fresh session on payments, holds, webhooks, confirmation and reconciliation. Fix every blocker and critical finding, then run the gate again.

<div class="pagebreak"></div>

# Phase 7 · Refunds, returns and the money ledger

<div class="phasehead"><b>Weeks 8–9</b> · <b>PRD:</b> §11 (all), RX-01..RX-06, AD-06, AD-16, AD-19, AD-20, §21 refund timing, decision 13, decision 14</div>

**Goal.** Money only leaves the business when it should: never twice, never more than was paid, never for a swapped piece. Every rupee can be explained from the ledger.

**Milestone (gate)**

- [ ] Ledger module: append-only (a trigger blocks UPDATE and DELETE), entry types from §11, balances per payment and order, monthly export (CSV)
- [ ] `payment_balance` with database CHECKs (refunded + pending ≤ captured, nothing negative); concurrent refunds can't exceed it (**T36**)
- [ ] Refund requests: lifecycle requested → approved → started → completed / failed → retried; idempotency key reused on every retry; an amount different from the computed one needs the owner and a reason
- [ ] Approval rules: automatic refunds, single approver up to the limit, two different people above it, COD refunds always by the owner
- [ ] Razorpay refunds through the provider; refund webhooks move the status; hourly stuck-refund job, alert after 3 failures
- [ ] COD refunds: store credit first; UPI or bank payout recorded by the owner with the UTR; bank details encrypted and deleted after the refund
- [ ] Store credit: issue and redeem at checkout through the ledger
- [ ] Returns: request within the window (**T18**), reasons, photos and video upload, exchange / credit / refund choice, approve or reject
- [ ] Packing record (tag, weight, photos, video above ₹2,000) and QC check against it (**T19**)
- [ ] Cancel-before-dispatch refund works end to end (**T20**); dispute evidence pack API

### Task 7.1 · The money ledger

```text
Task 7.1: append-only ledger. PRD: section 11 (the money ledger table), section 18 (Ledger entry), section 10 (database health: paise, DB rules).

Build a "ledger" module:
- ledger_entry: id, entry_type (payment_captured, gateway_fee, gateway_fee_gst, cod_receivable, cod_remitted, shipping_charge, cod_charge, refund, store_credit_issued, store_credit_used, adjustment, dispute_debit, dispute_reversal), direction (+/-), amount_paise BIGINT CHECK > 0, order_id, payment_id, refund_id, external_ref (razorpay id / UTR / shiprocket invoice), created_by (user|system), reason (required for adjustment), created_at, correlation_id.
- Append-only enforced by a Postgres trigger raising on UPDATE/DELETE, plus revoke UPDATE/DELETE from the app role if our setup allows (ADR). Corrections = new reversing rows.
- payment_balance (payment_id PK, captured_paise, refunded_paise, refund_pending_paise) with CHECK (refunded_paise + refund_pending_paise <= captured_paise) and non-negativity. Updated only inside LedgerService in the same transaction as the ledger row.
- Uniqueness so the same external event can't post twice (e.g. unique (entry_type, external_ref)).
- Queries: order money summary, customer store-credit balance, daily totals; monthly CSV export for the CA.
- Backfill: Phase 6 already writes payment_captured rows - make sure they go through this service.
Tests: trigger blocks update/delete, CHECK violations, double posting of the same external event is a no-op.
```

### Task 7.2 · Refund engine with approvals and idempotency

```text
Task 7.2: refunds. PRD: section 11 (refund lifecycle, rules that make a double refund impossible, who can approve what), AD-16, decision 13, tests T20, T36.

Build a "refunds" module and workflows:
- refund_request: id, order_id, payment_id, amount_paise, computed_amount_paise, reason_code, note, type (auto_cancel, auto_double_payment, auto_late_payment, return_qc_passed, goodwill, partial, cod_payout), status (requested, approved, rejected, started, completed, failed), idempotency_key UNIQUE (generated at creation, reused on every retry), requested_by, approved_by, attempts, provider_refund_id, utr, last_error, timestamps.
- Amount: computed server-side from order lines (items returned + proportional discount + shipping rules from policy); a different amount only by the owner role with a reason (role check stubbed until Phase 11).
- Approval rules from settings: system auto types need no approval (owner sees a daily list); return after QC up to refund_single_approver_limit_paise -> order manager can approve; above limit, goodwill, partial, without QC -> owner/partner who is NOT the requester (enforced in code + DB check approved_by <> requested_by); COD payouts -> owner always.
- Execution: on approve, in a transaction: lock the payment_balance row, move amount into refund_pending (CHECK protects over-refund), set status started; then call Razorpay refund via the provider with our idempotency safeguards: check Razorpay's current API for an idempotency mechanism (header or receipt); in all cases, before any retry, list existing refunds for the payment and match notes.refund_request_id, so a timeout-then-retry can never create a second refund.
- Refund webhooks refund.processed / refund.failed (Phase 6 event log) -> complete: pending -> refunded, ledger refund row, credit note trigger (Phase 8), customer message event; failed -> status failed, pending released, retry policy.
- Hourly job: refunds started but not finished -> fetch status -> fix; retry failed up to 3 times with the same key; then owner alert (runbook 5).
- The admin "refund" button can only be used once per request (UI later; API is idempotent now).
Tests: T36 (double-click, retry after a simulated timeout, and an over-refund attempt -> exactly one refund; the over-refund rejected by the database), T20 (cancel prepaid before dispatch -> full auto refund), approval matrix, out-of-order refund webhooks (T39 refund part).
```

### Task 7.3 · COD refunds, store credit and payouts

```text
Task 7.3: COD money back. PRD: section 11 (COD refunds), RX-05, section 12 (uploads/secure form), section 19 (bank details deleted after refund).

Build:
- Store credit: issued via ledger (store_credit_issued) linked to customer; balance query; redeem at checkout as a payment-like deduction in computeCheckoutTotals (cannot exceed total; GST treatment per CA
  - record in decisions), with concurrency safety (two checkouts can't spend the same credit). Expiry rule configurable (default none; ask me).
- COD refund choice for the customer: instant store credit (default offered first), or UPI ID, or bank account - collected through a secure form (ownership/OTP protected), never via chat.
- UPI/bank details stored encrypted at rest (application-level encryption key from env), visible masked to the owner, auto-deleted when the refund completes (retention job).
- Account verification: at launch the owner verifies manually (name match) and records it; leave an interface for automated penny-drop (RazorpayX / Cashfree) later.
- Owner records the manual payout with UTR number -> refund completed -> ledger row.
Tests: credit issue/redeem/concurrency, encryption round trip, deletion after completion, masked views.
```

### Task 7.4 · Returns, packing record and QC

```text
Task 7.4: returns that can't be faked. PRD: RX-01..RX-06, AD-06, AD-19, AD-20, section 11 (returns that can't be faked), section 21 (return windows, non-returnable items), Flow E, decision 14, tests T18, T19.

Use Medusa's returns/exchanges/claims capabilities where they fit (check the pinned version) and add:
- packing_record (order_id, per item: tag_number unique, weight_decigrams, photo keys, video key if order > packing_video_above_paise, packed_by, packed_at). Required before the ops status can move to Packed (enforced in OrderOpsService). Tag numbers unique across all orders.
- Return request API (ownership-checked): only for Delivered orders within return_window_days from delivery date (T18: day 6 allowed, day 8 not offered); per item reason (damaged, wrong item, quality issue, didn't like it); damage/wrong item must be within damage_report_hours and requires photos or unboxing video; non-returnable items (earrings, customised, made-to-order, product flag) excluded with a reason; outcome choice allowed by policy (exchange same/other item, store credit, refund for damaged/wrong only, change of mind -> exchange/credit with reverse-pickup fee).
- Uploads: direct-to-R2 presigned uploads with type (jpeg/png/webp/mp4/mov) and size limits, separate uploads domain/bucket, EXIF stripped for images (server-side job), virus/abuse scanning not needed now but file type sniffed, not trusted from the name.
- Staff decision API: approve/reject with reason (customer notified, Phase 10); approve books a reverse pickup (Phase 9 hook).
- QC API (AD-20): staff enter tag number, weight, condition photos; system compares with the packing record (tag present and same number, weight within tolerance from settings ±0.5 g, photos attached); pass -> creates the refund/credit/exchange per outcome (refund goes to the approval flow); fail -> no refund, status QC failed, piece sent back with photos and reason (T19).
- Exchanges: create the replacement order (zero or difference amount) via Medusa's exchange flow.
Tests: T18, T19, upload validation, packing required before Packed, exchange price difference.
```

### Task 7.5 · Disputes, settlement import and the daily money checks

```text
Task 7.5: disputes and settlement. PRD: section 11 (chargebacks and disputes), section 10 (reconciliation:
ledger vs Razorpay settlement report, daily).

- Dispute events (payment.dispute.created/won/lost/closed - verify names) -> dispute record with deadline, owner alert, ledger rows on debit/reversal.
- Evidence pack generator: a zip/PDF bundle for an order with invoice, courier delivery proof and tracking history (Phase 9 data), packing photos/video, customer messages log, order timeline. Admin download API.
- Daily settlement import job: fetch Razorpay settlement/recon data for yesterday (verify the endpoint), post gateway_fee and gateway_fee_gst ledger rows idempotently, and compare settled amounts with our ledger; mismatches -> exceptions list for the accountant.
Tests with recorded fixtures.
```

**Phase 7 gate:** run **C.4**. Then **C.5** in a fresh session on the ledger, refunds, store credit and returns QC.

<div class="pagebreak"></div>

# Phase 8 · GST invoices, credit notes and compliance data

<div class="phasehead"><b>Week 9</b> · <b>PRD:</b> AD-05, OP-03, §20 (GST, e-way bill, Legal Metrology, DPDP), §19 (data retention), T15, T25</div>

**Goal.** Every order gets a correct GST invoice with no gaps in numbering, and every refund or return gets a credit note. The CA gets clean monthly exports, and the data retention rules run on their own.

**Before you start (owner):** the CA confirms the invoice format, the series prefix (for example `SJ/26-27/000123`), and the HSN and rate treatment for shipping, the COD fee and gift wrap.

**Milestone (gate)**

- [ ] Gap-free invoice numbering per financial year (April–March), at most 16 characters, assigned in the confirm transaction; a concurrency test proves no gaps or duplicates
- [ ] Invoice PDF: seller details, GSTIN, buyer, place of supply, HSN, taxable value, CGST/SGST or IGST, totals in words; generated in the queue, stored in R2, emailed, downloadable by the owner of the order only
- [ ] Credit notes with their own gap-free series for refunds and returns, linked to the invoice
- [ ] Monthly GST export (B2C summary by state and rate, HSN summary, credit notes) and an invoice register CSV
- [ ] E-way bill flag above ₹50,000; COD and PAN data on the invoice where needed
- [ ] Retention jobs run daily and are logged; anonymised orders keep their invoice copies (**T25**)

### Task 8.1 · Invoice and credit note numbering and data

```text
Task 8.1: GST invoices. PRD: AD-05, OP-03, section 20 (GST row), section 18 (Invoice, credit note), test T15.
CA instructions recorded in docs/decisions.md.

Build an "invoicing" module:
- document_counter (series, financial_year e.g. '2026-27', last_number) with row-level locking: UPDATE ... SET last_number = last_number + 1 RETURNING last_number, executed INSIDE the same transaction that creates the invoice (from the Phase 6 confirm workflow), so a rollback never leaves a gap. Format per CA (e.g. SJ/26-27/000123), max 16 characters (GST rule; verify), unique per FY. Financial year computed in IST (1 April boundary).
- invoice: number, order_id, issued_at (IST date), seller block (legal name, address, GSTIN, state code 07), buyer block (name, address, state, state code; GSTIN optional for B2B later), place_of_supply, lines (description, product code, HSN, qty, unit price, discount, taxable value, rate, CGST, SGST, IGST, total), shipping/COD/gift-wrap lines with their HSN/SAC per CA, totals, amount in words (Indian system: lakh, crore), payment method, PAN/Form 97 marker if applicable, "e-way bill required" flag above threshold. Data copied from the order's tax lines (Task 5.2) - never recalculated differently.
- credit_note: own series, linked invoice number and date, reason (return, cancellation, refund), lines and tax reversal, created when a refund completes or an order is cancelled after invoicing.
- Immutable once issued (trigger), corrections only via credit notes.
Tests: concurrency (100 parallel confirms -> numbers 1..100, no gaps, no duplicates), FY rollover on 31 March 23:59 IST vs 1 April 00:00, Delhi vs other state (T15), credit note totals, amount in words.
```

### Task 8.2 · Invoice PDFs, delivery and exports

```text
Task 8.2: PDFs and exports. PRD: OP-03, AD-05 (monthly GST export), AD-10 (GST sales report), section 19.

- PDF generation in a queue job (choose a light library that runs in our container; avoid headless Chrome on the 8 GB server unless justified; ADR). Clean A4 layout with logo placeholder, all fields from Task 8.1, QR code optional (B2C dynamic QR is not required for us unless the CA says so - ask).
- Store in a private R2 bucket; serve via short-lived signed URLs only after the ownership check (customer) or role check (staff); never public links.
- Attach to the order confirmation email (Phase 10 picks it up via an invoice.ready event).
- Exports for the CA (CSV, per month): invoice register, credit note register, B2C summary by state and rate (GSTR-1 style tables: confirm column format with the CA), HSN-wise summary, and refunds. Admin download + a monthly email to the accountant (opt-in setting).
Tests: snapshot test of PDF text content, signed URL expiry, ownership.
```

### Task 8.3 · Retention and erasure jobs

```text
Task 8.3: data retention. PRD: section 19 (data retention row), section 20 (DPDP, CERT-In logs 180 days, DPDP logs ≥ 1 year), AC-05, test T25.

Wire the retention jobs scheduled in Task 4.5:
- application logs older than 1 year deleted/rotated (document where logs live and how rotation works)
- return photos/videos deleted 6 months after the return closes
- COD bank/UPI details deleted right after refund completion (verify the Phase 7 hook) and a daily sweep
- abandoned carts and guest data older than N days anonymised (ask me for N)
- invoices and GST records kept 72 months (CA to confirm), then flagged for deletion review (never auto-delete tax records without owner approval)
- every job writes a retention_run log (what was deleted, counts only, no personal data) Re-run T25 end to end including invoice retention, and document the schedule in docs/privacy/retention.md for the owner.
```

**Phase 8 gate:** run **C.4**.

<div class="pagebreak"></div>


# Phase 9 · Shipping and fulfilment

<div class="phasehead"><b>Weeks 9–10</b> · <b>PRD:</b> AD-04, TR-02, TR-03, PD-09, CO-05, §9 (Shiprocket, Porter), §10 (Shiprocket reconciliation, COD remittance), §15 Flow G, §17 packaging, §21</div>

**Goal.** A paid order goes from the packing screen to a Shiprocket label and pickup with a few clicks. Tracking, failed deliveries (NDR), RTO and reverse pickups update on their own, and missed events are caught every hour.

**Before you start (owner):** Shiprocket KYC done, pickup address verified, an API user created (a separate login for the API), and the webhook token chosen. Porter or Borzo business accounts if same-day is on at launch.

**Milestone (gate)**

- [ ] Shiprocket client: auth token caching and refresh, serviceability, create order, assign AWB, label, manifest, pickup, cancel, tracking, return orders, all through the queue with idempotency
- [ ] The pincode check uses real serviceability and COD availability, cached (**T05**)
- [ ] Shipment record and tracking events stored; the tracking webhook is verified and idempotent; status mapped onto the ops status machine (**T16**)
- [ ] NDR: the customer gets reattempt / change address / cancel options; daily NDR list (**T17**); RTO marked, stock restocked after a check, COD refusal counted
- [ ] Reverse pickup booked when a return is approved
- [ ] Hourly status sync for missed webhooks; alert for orders stuck more than 48 h; daily COD remittance check
- [ ] Same-day orders: manual booking flow with a reference recorded; e-way bill flag passed on when needed
- [ ] Shipment protection for parcels worth ₹2,500 or more

### Task 9.1 · Shiprocket client and serviceability

```text
Task 9.1: Shiprocket integration, part 1. PRD: section 9 (Shiprocket row), PD-09, CO-05, test T05.

Check Shiprocket's current API documentation first (base URL, auth token lifetime, endpoints for serviceability, adhoc order creation, AWB assignment, pickup generation, label, manifest, cancel, tracking, return orders, webhook format and how they authenticate webhooks). List every endpoint you'll use with doc links; mark anything unverified.
Build apps/backend/src/modules/shiprocket:
- client with token caching in Redis (refresh before expiry), timeouts, retries with backoff on 5xx/429, error mapping, request/response logging without personal data
- ServiceabilityProvider implementation (replacing the Phase 5 static one behind the same interface): pickup pincode = store, delivery pincode, weight, COD flag -> deliverable, COD available, ETA, cheapest/ fastest courier ids; cached per (pincode, weight band, cod) for 12 hours; falls back to the static rules table if Shiprocket is down (flagged "estimate").
- GET /store/pincode/:pin now returns real deliverable/cod/eta/same-day eligibility (T05: NCR, another state, unserviceable).
Tests with recorded fixtures; fallback behaviour; cache.
```

### Task 9.2 · Shipments, labels, pickups and the packing hand-off

```text
Task 9.2: Shiprocket part 2. PRD: AD-04, AD-19 (packing screen then print label), Flow G, section 17 (packaging standard: insurance for high value), section 20 (e-way bill above ₹50,000).

Build a Medusa fulfillment provider (check the pinned version's interface) or a fulfillment workflow that:
- after the packing record is complete (Phase 7) creates the Shiprocket order (idempotent: our order id as channel order id; never twice), with package dimensions/weight from the packing record, COD amount if COD, invoice number/value, e-way bill number field when total > threshold (admin enters it; block shipment without it)
- courier choice: cheapest or fastest (setting + per-order override), AWB assignment, label PDF stored in R2, bulk label + manifest generation for selected orders, pickup scheduling for today/tomorrow
- shipment protection/insurance for parcels ≥ ₹2,500 if available via API (else a checklist item for the packer) - verify
- shipment record: courier, AWB, label key, pickup date, status, ndr_attempts, rto_flag; linked to order
- cancel shipment before pickup (rollback to Packed)
- same-day NCR: no Shiprocket; a manual "booked on Porter/Borzo" action with reference, fee and rider phone Tests with fixtures: idempotent creation, bulk labels, cancel, e-way bill guard.
```

### Task 9.3 · Tracking webhooks, NDR, RTO and reverse pickups

```text
Task 9.3: Shiprocket part 3. PRD: TR-02, TR-03, section 10 (order statuses: Shipped -> Out for delivery / Delivery failed / RTO; RTO -> RTO received), section 15 (order lifecycle), Flow C step 5, tests T16, T17.

- POST /hooks/shiprocket: authenticate per Shiprocket's method (token header; verify), store raw events in the shared event log with a dedupe key (AWB + status + timestamp), ack fast, process in the queue.
- Map courier statuses to our ops status machine: picked up -> Shipped, out for delivery, delivered (sets delivered_at, starts return window), NDR -> Delivery failed (+ attempt count), RTO initiated / RTO delivered -> RTO / RTO received. Unknown statuses stored and ignored. Out-of-order events can't move status backwards.
- NDR handling (TR-03): emit ndr.raised for the WhatsApp template with options; customer choice API (reattempt tomorrow, change address/phone, cancel) -> Shiprocket NDR action API (verify) ; daily NDR list.
- RTO received: staff check screen hook (Phase 11), restock only after check, increment COD refusal counter for the phone/customer, cancel invoice via credit note if needed.
- Reverse pickup: when a return is approved (Phase 7), create a Shiprocket return order with pickup from the customer; track it; on delivery to us -> "Return received" -> QC.
- Hourly sync job: for shipments not delivered/closed, fetch tracking and repair missed events; alert if an order has had no movement for 48 hours.
- Daily COD remittance job: compare delivered COD orders with Shiprocket remittance data (verify endpoint) -> ledger cod_remitted rows; overdue list for the owner.
Tests: T16, T17, out-of-order events, RTO restock rules, remittance matching.
```

**Phase 9 gate:** run **C.4**. Then send **5 real parcels** through Shiprocket (as PRD §22 says) from your local setup, with tracking webhooks arriving through the tunnel, and check every status. Cancel them before pickup if you only want to test labels.

<div class="pagebreak"></div>

# Phase 10 · Notifications: WhatsApp, email and owner alerts

<div class="phasehead"><b>Week 10</b> · <b>PRD:</b> §14.14 (who gets what), OP-02, OP-05, TR-03, AD-12, §9 (WhatsApp, Resend costs), §19 (business alerts)</div>

**Goal.** Every event in PRD §14.14 sends the right message on the right channel within a minute, through the queue, with a log. The COD Confirm / Cancel buttons and NDR choices come back into the store. The owner gets instant alerts.

**Before you start (owner):** all utility templates approved by Meta, the Resend domain verified, the Telegram bot and chat ID ready.

**Milestone (gate)**

- [ ] Notification dispatcher: a matrix of event → channels, built from §14.14 in code, with marketing messages only for opted-in customers
- [ ] WhatsApp provider (template sends, quick-reply callbacks), email provider (Resend with templates and invoice attachment), Telegram owner alerts
- [ ] Message log with delivery statuses; retries; failures go to failed jobs and alerts; a per-day cost counter
- [ ] COD Confirm / Cancel buttons and NDR choices move the order correctly (**T14**, **T17** end to end)
- [ ] Order confirmation on WhatsApp and email within 1 minute in a local end-to-end test (**OP-02**)

### Task 10.1 · Notification dispatcher and providers

```text
Task 10.1: notifications. PRD: section 14.14 (event/channel table), OP-02, section 9 (WhatsApp Cloud API direct, Resend free plan limits), section 12 (logs), section 20 (WhatsApp policies: opt-in for marketing).

Build on the Phase 4 WhatsApp client:
- A Medusa notification module provider for WhatsApp and one for email (Resend; Brevo as an alternative behind the same interface), per the pinned version's notification provider interface (check docs). Local dev uses console/mailpit providers.
- dispatcher subscribed to our domain events: order.confirmed (prepaid), cod.placed, payment.pending_15m, order.shipped, order.out_for_delivery, order.delivered, ndr.raised, order.cancelled, refund.completed, return.updated (requested/approved/rejected/received/qc_result), invoice.ready, plus owner alerts (new order, high-value order, refund request, failures). Channel matrix from §14.14 in ONE config file.
- templates registry mapping event -> WhatsApp template name/language/variables and email template (React Email or MJML; plain, readable, mobile-friendly; includes legal footer with seller details).
- rules: transactional messages always (they're needed for the order); marketing/abandoned cart/review only with current consent (privacy module); quiet hours for non-urgent messages (21:00-09:00 IST) except OTP/confirmations.
- every send is a queue job with idempotency key (event id + channel) so retries never double-send; message_log row with status updates from WhatsApp status webhooks and Resend webhooks (verify their signature method).
- daily message cost counter (category x count x configured rate) visible to the owner; alert on spikes.
Tests: matrix coverage test (every §14.14 row has a test), consent gating, idempotent sends, status updates.
```

### Task 10.2 · Inbound WhatsApp actions: COD confirm and NDR choices

```text
Task 10.2: inbound actions. PRD: OP-05, Flow C, TR-03, tests T14, T17.

- Extend POST /hooks/whatsapp: parse button replies (quick-reply payloads) from Meta's webhook format (verify), map payload -> signed action token (we put an HMAC-signed payload in the template button, e.g. "cod_confirm:<orderId>:<expiry>:<sig>", so nobody can forge a reply for someone else's order).
- COD Confirm -> OrderOpsService.transition(COD placed -> COD confirmed, actor: customer via WhatsApp); Cancel -> Cancelled + stock release + reason "customer cancelled on WhatsApp"; optional UPI-discount offer to convert to prepaid (sends a payment link; if paid, order becomes prepaid - define the flow and ask me before building it).
- NDR choices -> Shiprocket NDR action (Phase 9) and a confirmation message.
- Free-text replies: auto-reply with support hours and forward to the shop's WhatsApp inbox (document how the team sees conversations: WhatsApp Business app on the same number isn't possible with Cloud API - explain options and costs).
Tests: T14 end to end (template sent -> cancel tapped -> order cancelled, stock released, admin sees reason), forged/expired tokens rejected, T17 choices.
```

**Phase 10 gate:** run **C.4**.

<div class="pagebreak"></div>

# Phase 11 · Admin, staff roles, audit log and operations screens

<div class="phasehead"><b>Weeks 10–11</b> · <b>PRD:</b> §17 (AD-01..AD-22), §5 (internal users), §12 (admin panel row), §15 Flow G, T22, T24, T41 · <b>Completes PRD milestone M3</b></div>

**Goal.** The shop team runs the store from the Medusa admin plus a few phone-friendly custom screens. Each person can do only what their role allows, and every action is recorded for good.

**Milestone (gate)**

- [ ] Staff roles: owner, staff at launch (finer roles ready in config); a deny-by-default check on every `/admin/*` route, including Medusa's built-in ones (**T22**)
- [ ] Audit log: every mutating admin request, plus old/new values for prices, stock, settings, statuses and refunds; append-only; owner can view and export (AD-15)
- [ ] Screens: packing (AD-19), returns QC (AD-20), sold in store (AD-21, 10 seconds on a phone, **T24**), refund approvals (AD-16), COD confirmation and call list, review-hold list (AD-17 lean), exceptions summary (AD-18 lean), switches (AD-22, **T41**), store content (AD-09), reconciliation tool
- [ ] Reports with CSV export (AD-10); low-stock daily email; failed jobs and webhook log views
- [ ] All screens usable in a phone browser; staff can be trained in 2 hours (write the guide)

### Task 11.1 · Staff roles and the admin access layer

```text
Task 11.1: RBAC. PRD: AD-11 (free Medusa has no roles; we add a simple role layer; lean launch: owner + staff), section 5 (internal users table), section 12 (admin panel), test T22.

- staff_role linked to Medusa admin users: owner, partner, order_manager, packer, catalogue, accountant (launch uses owner + staff where staff = order_manager+packer+catalogue capabilities; make the mapping config-driven).
- A permissions map: role -> allowed (method, route pattern) and allowed custom actions (approve_refund, edit_settings, export_customers, adjust_ledger, edit_prices...). DENY BY DEFAULT: a global middleware on /admin/* (including all Medusa built-in admin routes and /admin/users, /admin/api-keys, settings routes, customer export) rejects anything not explicitly allowed for the user's role (403 + audit entry).
- A test that enumerates every registered /admin route and asserts each is covered by the permissions map (fails when a new route appears without a decision) and that the staff role is denied settings, user management, customer export, ledger adjustment and refunds above the limit (T22).
- Owners use the full Medusa dashboard; for staff, hide irrelevant menu items via admin customisations where possible, but security comes from the server check, not hiding.
- Session timeout (idle 30 min, absolute 12 h) for admin sessions; admin login attempts rate-limited and alerted; Cloudflare Access remains the outer gate (second factor). Optional TOTP 2FA inside Medusa admin: evaluate effort and propose (ADR); not required at launch per PRD.
Tests: T22 and the route coverage test.
```

### Task 11.2 · Audit log

```text
Task 11.2: audit log. PRD: AD-15, section 12 (log who changed which price and approved which refund), section 20 (DPDP processing logs ≥ 1 year).

- audit_entry (append-only via trigger): actor (user id, role), action, entity type/id, old values, new values (JSON, with personal data fields masked), request id, ip (from CF-Connecting-IP), user agent hash, created_at.
- Captured automatically for every mutating /admin request by middleware (method, route, status) AND explicitly with before/after values for: prices and price lists, inventory adjustments and counter sales, product publish/unpublish, settings and switches, order status transitions, refunds (request/approve/ execute), store credit, ledger adjustments, role changes, exports, login/logout/failed login.
- Owner-only viewer with filters (actor, entity, date) and CSV export. No delete, no edit, ever.
- Retention 1 year+ (settings), archived to R2 encrypted before deletion.
Tests: entries created for each listed action; trigger blocks update/delete; masking.
```

### Task 11.3 · Phone-friendly operations screens

```text
Task 11.3: operations screens. PRD: AD-16, AD-17, AD-19, AD-20, AD-21, AD-22, Flow G, section 17 (packaging standard), tests T24, T41. Use Medusa admin UI routes/widgets with @medusajs/ui (check the pinned version's admin extension docs); keep them simple, large touch targets, usable at 360 px wide.

Build:
1. Today (home for staff): counts of new orders, COD to confirm, call list (12h+ unconfirmed), on hold, ready to pack, NDR today, returns to QC, refunds awaiting approval.
2. Packing (AD-19): open by order number or scan; checklist (stones, clasps, plating, set completeness); per item: tag number (scan/type, uniqueness checked live), weight to 0.1 g, photos from the phone camera (open parcel + sealed with label), video when order > threshold; "Complete packing" -> Packed -> Shiprocket label (Phase 9) -> print.
3. Returns QC (AD-20): shows the packing record next to the return; enter tag + weight + photos; system shows pass/fail per check; submit result.
4. Sold in store (AD-21): one input for product code (with camera barcode/QR scan if cheap to add), qty, confirm -> done in ~10 seconds; shows remaining stock (T24).
5. Refund approvals (AD-16): list with order, amount, computed amount, reason, QC record link; approve/ reject; the approve button disables after one tap; second-person rule visible.
6. COD: confirm/cancel on behalf of the customer after a call, with reason.
7. Hold list (AD-17 lean): orders flagged by risk rules with reasons; owner clears or cancels.
8. Switches (AD-22): COD on/off, pause checkout with message, hide payment methods; big clear toggles with a confirmation and audit entry (T41: online payment hidden -> clear message, COD within limits still works, switch back restores).
9. Reconciliation tool: search payment by phone/UTR/Razorpay id, see webhook log and match status, and "create order from this payment" (runs confirmOrderFromPayment) or "refund" - never raw DB edits.
10. Exceptions summary (AD-18 lean): open exceptions, failed jobs, failed webhooks, stuck orders, failed refunds, COD remittance overdue - and a daily summary to Telegram at 10:00 IST.
Every screen goes through the role checks and writes audit entries. Add Playwright tests for packing, counter sale (T24) and switches (T41).
```

### Task 11.4 · Store content, reports and exports

```text
Task 11.4: content and reports. PRD: AD-09 (store content slots), AD-10 (reports), AD-07 (customers: tags, notes, block COD), AD-08 (coupons usage), AD-02 (low stock alert), SR-06 (search reports).

- Store content module with fixed slots editable without code: announcement bar, up to 3 hero slides (mobile + desktop image, link, alt text, schedule), home sections order and on/off (HM-01..HM-12), menu links, Watch & Shop video list (video URL + product), About/FAQ/policy rich text (sanitised HTML or markdown; no raw scripts). Public read API cached, with revalidation events for the storefront.
- Customer admin additions: tags (VIP, RTO risk, reseller), notes, "block COD" toggle (used by rules).
- Reports (owner/accountant roles) with summary cards + CSV: daily/weekly sales, orders by status, prepaid vs COD, RTO %, top products and categories, low stock, coupon usage, zero-result searches, monthly GST sales (from Phase 8), refunds, OTP spend, message costs. Queries on read-optimised views; heavy ones computed nightly.
- Low-stock daily email to the owner (threshold per variant).
- Staff training guide docs/guides/staff-guide.md with screenshots placeholders: daily routine Flow G, packing, QC, counter sale, COD calls, what to do when something looks wrong.
Tests for content sanitisation, report numbers on a seeded dataset, CSV export permissions.
```

**Phase 11 gate:** run **C.4**. Then **C.5** in a fresh session on roles, the audit log and the reconciliation tool.

<div class="pagebreak"></div>

# Phase 12 · Security hardening and observability

<div class="phasehead"><b>Weeks 11–12, after Phase 2B</b> (the ZAP scan and header checks need staging) · <b>PRD:</b> §12 (all rows), §19 (monitoring and alerts, logs), §20 (CERT-In, DPDP incident duties), Appendix F runbooks 1–6</div>

**Goal.** The rules in PRD §12 are checked across the whole codebase, not one feature at a time. Problems reach the owner's phone before customers notice, and the incident plan is written and rehearsed.

**Milestone (gate)**

- [ ] A threat model (STRIDE-lite) for checkout, payments, OTP, admin and uploads, each threat with its control and test
- [ ] Browser protections: CSP (with Razorpay, Turnstile, YouTube, analytics allowed), HSTS, frame-ancestors, CORS limited to our domains, cookie flags, CSRF where cookies are used
- [ ] Every route validates input with Zod (a test enforces it); no raw SQL from strings; no `dangerouslySetInnerHTML` with user content
- [ ] Log redaction proven by a test that scans the logs for phone numbers, OTPs and tokens; request IDs everywhere
- [ ] Business alerts: no orders for 3 h (10:00–22:00), payment failures above 20% over 30 min, webhook or job backlog, failed refunds, OTP spend spike, disk above 80%, backup age
- [ ] OWASP ZAP baseline scan of staging in CI; dependency audit and secret scan clean; SSL Labs grade A
- [ ] All 8 runbooks written with real commands; incident plan and contact sheet ready to print

### Task 12.1 · Threat model and security sweep

```text
Task 12.1: whole-system security review and fixes. PRD: section 12 (every row), section 10 promise 4, OWASP Top 10 / API Top 10.

1. Write docs/security/threat-model.md: assets (money, stock, customer data, admin, secrets), entry points (store API, hooks, admin, uploads, OTP, storefront), STRIDE-lite threats per entry point, and for each: control in our code (file path) + the test that proves it. Highlight threats with no control or no test.
2. Enforce with tests/tooling:
   - a test that every API route declares a zod schema for body/query/params (introspect the router or a registry) and rejects unknown keys
   - ESLint rules banning string-built SQL, eval, dangerouslySetInnerHTML with non-sanitised content, and console.log in backend code (use the logger)
   - a test that all /store routes with ids use the ownership guard (extends Task 4.3) and all /admin routes are in the permissions map (extends Task 11.1)
3. Rate limits in the app (Redis) for: OTP (done), login, search suggest, pincode, cart mutations, start payment, return requests, uploads; keyed by CF-Connecting-IP + session; sensible defaults in settings.
4. Velocity/fraud rules (PRD §12 bots and fraud): many COD orders from same phone/address/IP -> hold + alert.
5. Fix everything found; list anything deferred with risk level.
```

### Task 12.2 · Browser security headers, CSP, CORS and cookies

```text
Task 12.2: browser protections. PRD: section 12 (browser protection row).

- Next.js storefront: strict CSP with nonces (App Router compatible), allowing only what we use: our domains, R2/image domain, Razorpay checkout (checkout.razorpay.com, api.razorpay.com and the frames they need - verify current list), Cloudflare Turnstile, YouTube (youtube-nocookie.com embeds after tap), GA4, Meta Pixel, Clarity (only after consent). Start in Report-Only on staging, collect violations, then enforce.
- HSTS (with preload decision explained), X-Content-Type-Options, Referrer-Policy strict-origin-when-cross- origin, Permissions-Policy (camera only on admin packing pages), frame-ancestors 'none'.
- Medusa: CORS STORE_CORS/ADMIN_CORS/AUTH_CORS limited to exact origins per env; cookie flags HttpOnly, Secure, SameSite; CSRF protection on cookie-authenticated state-changing routes (verify what Medusa provides; add double-submit or origin checks if needed).
- Caddy: same headers on api/admin hosts; remove server version headers.
- A CI check (or Playwright test) asserting the headers on key pages, and the SSL Labs/securityheaders manual checklist for me.
```

### Task 12.3 · Logging, Sentry and business alerts

```text
Task 12.3: observability. PRD: section 19 (monitoring and alerts row), section 12 (logs row), section 9.

- Shared logger (pino) with request id propagation (storefront -> backend -> jobs), JSON output, redaction paths for phone, email, address, otp, token, authorization, cookie, pan, bank, upi; phone masking helper. A test that runs the main flows and scans captured logs with regexes for 10-digit numbers, OTP-like codes near "otp", emails and bearer tokens -> must find none.
- Log shipping: keep logs on the server with rotation for 1 year (compressed), plus an encrypted weekly archive to R2 (CERT-In 180 days, DPDP 1 year). Document how to search them.
- Sentry: confirm both apps report with release + environment; alert rules (new issue, spike) to email and Telegram.
- Business alert jobs (every 5-15 min) posting to Telegram with de-duplication: no orders in 3 hours between 10:00-22:00 IST; payment failure rate > 20% over 30 minutes (from payment events); queue backlog or oldest job age above thresholds; failed webhooks; failed refunds; OTP sends above the daily cap or a sudden spike; disk > 80%; backup age (Phase 2B); reconciliation mismatches.
- A weekly server report (CPU, memory, disk, slow queries top 10, p95 latency for checkout) to compare with the growth triggers in PRD section 8.
Tests: each alert rule with synthetic data; de-duplication.
```

### Task 12.4 · Automated security scans in CI

```text
Task 12.4: scans. PRD: section 12 (security testing before launch: automated, free), section 22.

- OWASP ZAP baseline scan against staging after each staging deploy (GitHub Action), with a rules file for accepted findings (each with a reason). Fail on high.
- pnpm audit (done) + Renovate grouping; container image scan (Trivy) on built images, fail on critical with a fix available.
- gitleaks on full history once, then on diffs.
- Pin GitHub Actions to commit SHAs; least-privilege GITHUB_TOKEN permissions.
- Document how to read the reports and who fixes what.
```

### Task 12.5 · Runbooks and incident plan

```text
Task 12.5: bad-day documentation. PRD: section 12 (incident plan table, contact sheet), Appendix F (8 runbooks), section 20 (CERT-In 6 hours, DPDP Board and customers, 72-hour detailed report).

Write docs/runbooks/01..08 (payments down, site down, suspicious orders, money taken no order, refund failed, data breach suspected, restore/move, disk full) as short, calm, numbered steps with: signs, first 5 minutes, exact commands or admin clicks, who does what (owner vs developer), how to switch things off (AD-22), how to confirm it's fixed, what to write down. Each runbook ends with "test this by: ..." (a drill).
Write docs/runbooks/incident-plan.md (the 5 steps with deadlines), and a one-page contact sheet template (developer, owner, Razorpay, Shiprocket, Hostinger, Cloudflare, Meta support links, CERT-In reporting address/email/form - verify current details, lawyer). Produce printable PDF versions.
Then run a tabletop drill with me for runbooks 1 and 4: you play the incident, I answer what I'd do.
```

**Phase 12 gate:** run **C.4**.

<div class="pagebreak"></div>


# Phase 13 · Storefront (frontend)

<div class="phasehead"><b>Weeks 11–14</b> · <b>PRD:</b> §13 sitemap, §14 (all customer IDs), §15 flows, §16 UI/UX, §19 speed, SEO, analytics and accessibility · <b>Lowest priority by design, but launch can't happen without it</b></div>

**Goal.** The customer-facing site goes on top of a backend that already works. Everything in §14 marked Must/P1 is built, fast on a ₹10,000 Android phone, free of dark patterns, and with SEO and consent-gated analytics. Start from Medusa's Next.js starter and restyle it, not from scratch (PRD §26).

**Before you start (owner):** the designer's mobile and desktop designs for the six key screens, signed off (PRD M2: due in week 4, so it happens in parallel). Logo files, brand colours (or the PRD palette), and at least 50 products with photos (locally, then copied to staging with the Task 2B.2 catalogue script).

**Milestone (gate)**

- [ ] Design tokens and components follow PRD §16 (palette, type, 48 px buttons, skeletons, no pop-ups in the first 15 s, never on checkout)
- [ ] All P1 pages: home, category and listing with bottom-sheet filters, search, product page, cart, checkout, thank-you, account, order tracking, returns, content and policy pages, Watch & Shop, 404
- [ ] Checkout matches CO-01..CO-16, with Razorpay Checkout; it only shows server totals and the "price changed" state
- [ ] SEO: metadata, canonical tags, structured data (Product, Breadcrumb, Organization, LocalBusiness), sitemap, robots, 301s from the redirect table (**T26**); staging noindex
- [ ] Consent banner; GA4, Meta Pixel + CAPI and Clarity load only after consent; e-commerce events fire once (**T27**)
- [ ] Lighthouse mobile ≥ 80 (performance) and ≥ 90 (accessibility) on home, listing and product; LCP ≤ 2.5 s; checkout ≤ 2 s (**T06**)
- [ ] Playwright journeys on mobile and desktop: T01–T06, T08–T10, T13, T18, T21 (UI parts)

### Task 13.1 · Design system on top of the starter

```text
Task 13.1: design foundation. PRD: section 16 (principles, palette, typography, components and interaction, accessibility, banned dark patterns), GL-07. Designs from the designer are in docs/design/ (screenshots or Figma export).

- Tailwind theme tokens: colours (Sindoor maroon #6E1A27, antique gold #B08A4E accents only, ivory #FBF7F0, charcoal #231C19, leaf green #2E7D4F, alert red #B3261E) or the brand's own if provided; fonts via next/font (serif headings e.g. Cormorant Garamond/Playfair Display, sans body e.g. Inter/Manrope; body 16 px minimum on mobile); spacing, radii, shadows.
- Components (accessible, keyboard and screen-reader friendly, 44-48 px targets): Button (one primary per screen, disabled while pending - no double submit), Input with label above + inline error, Select, Radio cards, Bottom sheet, Drawer, Accordion, Price (₹ Indian grouping, MRP struck, % off, prior price line), Badge (max 1 per card), ProductCard (4:5 image), Skeletons, Toast, Breadcrumbs, Empty state.
- Contrast ≥ 4.5:1 checked; motion 150-250 ms, prefers-reduced-motion respected; no autoplay carousels.
- A /dev/components page (dev/staging only) showing every component state.
- Lint rule / review checklist entry: no fake urgency, no pre-ticked boxes, no hidden fees.
Restyle the starter's layout (header GL-01, announcement bar GL-02, mobile drawer + desktop mega menu GL-03, floating WhatsApp button GL-04 with pre-filled message including page/product code, footer GL-05 with seller details, GSTIN, grievance officer).
```

### Task 13.2 · Home, listing, search and product pages

```text
Task 13.2: browsing pages. PRD: HM-01..HM-12, PL-01..PL-07, SR-01..SR-05, PD-01..PD-17, CP-05, GL-08, section 15 Flow A and B, tests T01-T06.

Build with server components and caching per PRD §10 (anonymous pages cached, revalidated on content/price/ stock events via tags; never cache personalised data):
- Home: sections from the content API in admin-defined order; hero first image not lazy (priority), others lazy; Watch & Shop row of 9:16 thumbnails that open the video only on tap.
- Category/listing: grid 2/4 columns, filters in a bottom sheet with live "Apply (37 results)" on mobile and a sidebar on desktop, removable chips, sort, "Load more" with count, scroll position restored on back (T04), empty state, out of stock last, SEO description collapsed.
- Search: overlay with popular/recent searches, suggestions after 2 letters (debounced), code search jumps straight to the product (T01), Hinglish works (T02), no-results page with WhatsApp screenshot prompt.
- Product page: gallery (swipe, pinch-zoom, first image priority), video as second gallery item with a lite YouTube facade (youtube-nocookie, player loads on tap, T06), title + code, price block with prior price, variant selectors with size guide link, spec table (PD-06) + disclosure line (PD-07), stock status from real counts only, pincode check (remembers pincode for the session; T05), sticky Add to cart/Buy now bar on mobile, Ask on WhatsApp, share, trust badges, accordions, offers box, complete the look / you may also like, recently viewed (local storage, no personal data).
- Content pages: About, Contact (with map link, not a heavy embed above the fold), FAQ, size guides (Appendix D tables), care guide, policy pages, grievance, Watch & Shop page, 404 with search and bestsellers.
Playwright: T01-T06 on mobile and desktop projects.
```

### Task 13.3 · Cart, checkout, account, tracking and returns UI

```text
Task 13.3: transactional pages. PRD: CT-01..CT-08, CO-01..CO-16, OP-01, AC-01..AC-05, TR-01..TR-03, RX-01..RX-05, section 15 flows A-E, section 11 (show the policy before payment), tests T08-T14, T18, T21.

Rules: these pages are NEVER cached; the browser never computes a price - it only renders what the server returns from computeCheckoutTotals; every button disables while its request is pending.
- Mini cart + cart page: stepper, remove, coupon field + "coupons you qualify for", free-shipping bar, gift wrap add-on (unticked), stock re-check messages.
- Checkout (menu hidden, no pop-ups): step 1 contact & address - WhatsApp OTP login (Turnstile widget, copy-code friendly input with autocomplete="one-time-code", resend timer per server limits) or guest with phone; pincode first -> city/state auto-filled; numeric keypads; saved addresses. Step 2 delivery options with dates and prices. Step 3 payment: UPI first with prepaid saving shown, cards/netbanking/wallets/EMI via Razorpay Checkout, COD with fee or the server's reason why it's unavailable; PAN field when required; full price breakdown; return policy summary next to Pay; terms acceptance + separate unticked marketing consent; "price changed" interstitial when the server says so.
- Pay: call startPayment -> open Razorpay Checkout (official script, prefill name/phone, theme colour) -> on success call the verify route -> thank-you page polls order status (confirmed by webhook/server) with a friendly "confirming your payment" state; on failure show Retry / Change method (hold still active, timer shown only as real remaining time).
- Thank-you page (OP-01) with one-tap "save your details" for guests.
- Account: orders list/detail, invoice download (signed URL), track, reorder, cancel before dispatch, addresses, preferences/consents, delete my data (OTP confirm), store credit balance.
- Track order page (no login): order number + phone shows the timeline; address/invoice only after OTP. NDR options when relevant.
- Return/exchange request: item selection, reasons, photo/video upload (presigned, progress, size limits), outcome choice per policy, status view.
Playwright: T08, T09 (Razorpay test mode on staging), T10, T12 (UI part), T13, T14 (status shown), T18, T21.
```

### Task 13.4 · SEO, analytics with consent, performance and accessibility

```text
Task 13.4: findability and speed. PRD: section 19 (speed, SEO, analytics, accessibility, compatibility rows), GL-06, PD-15, tests T06, T26, T27, plus Lighthouse targets.

- SEO: generateMetadata per page (unique titles/descriptions from product/category data), canonical tags (variants and filter URLs canonicalise to the base page), JSON-LD Product (price, availability, priceValidUntil for sales, brand, sku = product code; aggregateRating only when real reviews exist), BreadcrumbList, Organization, LocalBusiness (store address, hours, geo), XML sitemap(s) generated from the catalogue with lastmod, robots.txt (staging disallow + X-Robots-Tag noindex), middleware that looks up the redirect table and returns 301 (T26), hreflang placeholder for Hindi P2. Validate templates with Google's Rich Results Test (give me the list of URLs to test).
- Consent banner (open-source, e.g. CookieConsent by Orestbida or Klaro, self-hosted): small, non-blocking, accept/reject equally easy, records the choice via the privacy API. GA4, Meta Pixel and Clarity scripts load ONLY after consent; Meta Conversions API sends server-side purchase events from the backend after consent (deduplicated with the pixel event id).
- GA4 e-commerce events: view_item_list, view_item, add_to_cart, begin_checkout, add_payment_info, purchase
  - purchase fires once per order (server-confirmed, deduplicated with transaction_id; T27). UTM parameters captured on landing and stored on the cart/order.
- Performance budget: LCP ≤ 2.5 s on mid-range Android 4G, INP ≤ 200 ms, CLS ≤ 0.1; images via next/image from R2 (AVIF/WebP, sizes per breakpoint, each ≤ 150 KB), minimal client JS on product/listing pages, fonts preloaded and subset, third-party scripts deferred. Lighthouse CI in GitHub Actions against staging for home, listing, product, checkout with thresholds (performance ≥ 80, accessibility ≥ 90).
- Accessibility: axe checks in Playwright on key pages; keyboard paths through checkout; alt text required in admin for hero and product images.
- Device matrix from PRD §22: give me a manual test checklist for budget Android Chrome, Samsung Internet, iPhone Safari, desktop browsers.
```

**Phase 13 gate:** run **C.4**, then do the manual device checks yourself on real phones.

<div class="pagebreak"></div>

# Phase 14 · Launch gate: full testing

<div class="phasehead"><b>Weeks 13–14</b> · <b>PRD:</b> §22 (all), §19, §10 capacity, §12 security testing, §23 pre-launch checklist · <b>= PRD milestone M4</b></div>

**Goal.** Prove the store is ready, with evidence, against PRD §22's "ready to launch when" list.

**Milestone (gate) = the PRD's launch criteria**

- [ ] No blocker or critical bugs open; **T01–T42 all pass** (automated where possible, manual sheet for the rest)
- [ ] 20+ real test orders on staging and then production with a ₹1 product: UPI, card, netbanking, COD, one refund, one exchange
- [ ] k6 at 100 shoppers at once with 10 orders a minute: errors under 1%, checkout p95 under 1.5 s; breaking point recorded (**T40**)
- [ ] Restore drill under 4 hours with data within 5 minutes (**T28**, repeated on production data)
- [ ] Independent human review of the payment, refund, stock, auth and admin code done; no high or critical findings open; ZAP clean; VAPT done if the budget allows (decision 5)
- [ ] Alerts reach both phones; runbooks walked through once; policy pages live; owner and partner sign off

### Task 14.1 · The full test matrix

```text
Task 14.1: launch test matrix. PRD: section 22 (types of testing, key test cases T01-T42, launch criteria).

1. Build docs/testing/test-matrix.md: every T01-T42 row with: automated test file(s) or manual procedure, environment (CI / staging / production ₹1), last run date, result, evidence link.
2. Fill the gaps: write any missing automated tests (Vitest integration or Playwright), especially the bad cases T29-T42, so they run in CI against real Postgres/Redis and on staging nightly.
3. Add a "chaos" suite on staging: kill the medusa container mid-payment (T31), replay webhooks out of order and duplicated (T29, T39), expire holds under load, pause Redis briefly and check jobs recover, simulate Razorpay timeouts on refund (T36).
4. Functional sheet for every requirement ID in sections 14 and 17 marked P1 (generated from docs/requirements-trace.md) for a human tester: steps, expected result, pass/fail column. Export as CSV.
5. Run everything, fix failures, re-run. Report a table of results.
```

### Task 14.2 · Load test with k6

```text
Task 14.2: capacity. PRD: section 10 (capacity and load tests: 80% browse/search, 15% add to cart, 5% checkout to a Razorpay test payment), section 19 (capacity row), test T40, section 8 growth triggers.

- k6 scripts in tests/load/: realistic scenarios using staging data (product ids/handles from the API), ramp to 100 virtual shoppers with think times, 10 orders/minute through to Razorpay TEST order creation (do not hammer Razorpay beyond their test limits - mock the final capture via a test-only fake webhook sender if needed, and say so), measure errors, p95 per endpoint, checkout p95.
- Run with staging sized like production (stop other workloads) and Cloudflare caching behaving like production; also run once directly against origin (via an allowlisted test IP or from the server itself) to see uncached capacity.
- Step up 2x, 3x, 5x to find the breaking point; record CPU, memory, DB connections, slow queries, Redis, queue backlog during each step.
- Report: pass/fail at 100 (errors < 1%, checkout p95 < 1.5 s), the breaking point, the first bottleneck and the cheapest fix (query/index, cache, worker split, or KVM 4 upgrade), written into docs/capacity.md with the date. Re-run before each festive sale (PRD §24 calendar).
```

### Task 14.3 · Pre-review hardening and the reviewer's brief

```text
Task 14.3: prepare for the independent human review and (optional) VAPT.
- Generate docs/review/brief.md for the reviewer: architecture overview (diagram), the five promises and where each is enforced, list of money/stock/auth/admin files with line counts, ADR index, test matrix link, known limitations, how to run everything locally in one command, staging access steps.
- Run a final self-review (prompt C.5 style) over the whole codebase and fix what you can before the human sees it.
- For VAPT (if decision 5 = before launch): scope document (hosts, roles, test accounts, out-of-scope actions like real payments), test accounts for each role, a safe test window, and how findings are tracked.
After the review: turn every finding into a GitHub issue with severity; fix blockers/critical; re-test.
```

### Task 14.4 · Production readiness checklist

```text
Task 14.4: production go/no-go. PRD: section 23 (pre-launch checklist: business/legal, content, technology, operations), section 22 (launch criteria), Appendix E step 14 (handover).

Create docs/launch/go-no-go.md combining PRD §22 launch criteria and §23 checklist, with an owner column (owner/partner/developer) and evidence column. For each technical item, verify and paste evidence:
Cloudflare in front + origin locked, Access on admin/staging, live Razorpay keys and webhook secret set on production only (owner enters them), ₹1 live payment + refund done, continuous backup running, latest restore drill time, Sentry/uptime/business alerts tested to phones, GA4/Pixel/Search Console connected, sitemap submitted, staging noindex verified, live indexable, coming-soon to storefront cutover plan (docs/launch/cutover.md) rehearsed on staging, DEV_HARNESS off in production (build check), seed/test data removed from production, stock counted and matching the website.
Handover: README, architecture notes, runbooks in repo; all credentials in the business's Bitwarden; owner logged in to every service once. Output the list of items still open.
```

**Phase 14 gate:** run **C.4**. Owner and partner sign off on `go-no-go.md`.

<div class="pagebreak"></div>

# Phase 15 · Soft launch, public launch and hypercare

<div class="phasehead"><b>Weeks 15–18</b> · <b>PRD:</b> §23 (launch sequence), §22 (hypercare), §24 (growth) · <b>= PRD milestones M5 and M6</b></div>

**Milestone**

- [ ] **M5:** soft launch to 50–100 loyal customers; 20+ real orders; everything they found is fixed
- [ ] **M6:** public launch on YouTube, Instagram and WhatsApp; links in the top 100 video descriptions; QR code in the shop
- [ ] Hypercare: 14 days of daily checks logged; developer on call for blockers within 2 hours; Phase 2 backlog prioritised from real data

### Task 15.1 · Soft-launch operations kit

```text
Task 15.1: soft launch. PRD: section 23 (week 15 soft launch), section 24 (UTM tags), section 3 (KPIs).
- Create a one-time thank-you coupon (limited, per-customer, expiry) and the WhatsApp message text inviting 50-100 loyal customers (opted-in contacts only), with a UTM-tagged link.
- A daily soft-launch report (Telegram + email at 21:00 IST): orders, revenue, prepaid share, failed payments, checkout drop-off by step (GA4), errors (Sentry), exceptions, top searches with no results, customer questions logged by the team.
- A feedback form (3 questions) linked from the thank-you page and the delivered message.
- A bug triage routine: how the owner reports a problem to me (template: what, where, screenshot, time, order number), severity rules from PRD §22, fix-time targets.
```

### Task 15.2 · Public launch and hypercare checks

```text
Task 15.2: public launch day and the 2-week hypercare. PRD: section 23 (week 16 public launch, launch day), section 22 (hypercare), Appendix F.
- Launch-day checklist, starting with the DNS cutover from the coming-soon site in docs/launch/cutover.md (Task 2B.6), then with times (every 2 hours: uptime, payments, errors, exceptions, WhatsApp queue, server CPU/memory), and the conditions for using the switches (pause checkout, COD off) with message texts.
- Generate UTM-tagged links for: YouTube description first line, pinned comments, community post, Instagram bio/stories, WhatsApp broadcast, Google Business Profile, in-store QR code (also generate the QR image pointing to a short URL we control that redirects with UTM).
- A script that lists the top 100 most-viewed videos' product codes (from a CSV I export from YouTube Studio) and outputs the matching product URLs with UTM for pasting into descriptions.
- Daily hypercare checklist (14 days) as a markdown table to fill: exceptions dashboard, failed payments, error logs, 404s (add redirects), uptime, checkout drop-off, complaints; plus the weekly review template feeding the Phase 2 backlog.
```

<div class="pagebreak"></div>

# Phase 16 · Phase 2 features (months 1–4 after launch)

<div class="phasehead"><b>PRD:</b> §6 Phase 2 column, RV-01..RV-03, WL-01, PD-18, Flow F, CO-14, OF-04, AC-06, AC-07, GL-09, §8 growth step 1</div>

Build these **one at a time, in this order**, each only when its trigger is met. Each one is its own mini-phase with the same method: session opener → task prompt → closer → gate. Every one must pass the full regression suite (T01–T42) before going live.

| Order | Feature | Trigger |
|---|---|---|
| 16.1 | Verified reviews with photos | Month 1, as soon as first orders are delivered |
| 16.2 | Wishlist and back-in-stock alerts | Month 1–2 |
| 16.3 | Abandoned-cart reminders | Month 2, once enough opted-in carts exist |
| 16.4 | Cashfree as backup gateway with a switch | Phase 2, or right after a Razorpay outage costs sales |
| 16.5 | Full review queue and exceptions dashboard | Orders above about 15 a day |
| 16.6 | SMS OTP fallback (MSG91, DLT) | WhatsApp OTP fails for more than about 5% of logins |
| 16.7 | Server step 1: KVM 4 + Medusa server/worker split | Section 8 triggers fire |
| 16.8 | Referral and loyalty, Google sign-in, Hindi pages, blog, Merchant Center | Data shows the need |

### Task 16.1 · Verified reviews

```text
Phase 2 feature: verified reviews. PRD: RV-01, RV-02, RV-03, PD-14, HM-09, section 20 (no fake reviews, negative reviews stay), test T23.
Build a reviews module: only customers with a delivered order line for the product can review it (T23); rating 1-5, text, up to 5 photos (presigned upload, EXIF stripped, size limits); verified buyer badge; moderation only to hide abuse/personal data (genuine negative reviews stay visible; every hide is audited with a reason); review request 3 days after delivery via WhatsApp/email (consent rules), one-tap signed link; optional reward coupon for photo reviews regardless of rating (RV-03); product rating aggregates cached and exposed for listing cards and JSON-LD aggregateRating; storefront components (star breakdown, photo reviews first, sort newest/with photos). Tests: T23, moderation audit, aggregate correctness.
```

### Task 16.2 · Wishlist and back-in-stock

```text
Phase 2 feature: wishlist + back-in-stock. PRD: WL-01, PD-18, GL-01 (wishlist icon), PL-01 (heart).
Wishlist for guests on the device (local storage) merged into the account after OTP login; ownership-guarded API; move to cart. Back-in-stock subscriptions per variant (phone/email with explicit consent for this purpose only), notified once when available stock goes from 0 to >0 (respecting the bestseller buffer), rate-limited, via the notification dispatcher with an approved template; unsubscribe link.
Tests: merge logic, ownership, notification fires once, consent gating.
```

### Task 16.3 · Abandoned-cart reminders

```text
Phase 2 feature: abandoned cart. PRD: Flow F, section 14.14 (opted-in only), section 20 (WhatsApp marketing opt-in), section 16 (no dark patterns).
A job detects carts with a phone (and marketing consent) and no order after 1 hour and 24 hours; max 2 reminders; stops immediately on purchase, opt-out or cart emptied; restore link signed and expiring; the 24h message may include a small prepaid offer only if configured; marketing template category; cost tracked; report: reminders sent, recovered orders, revenue, cost. Tests: timing, stop conditions, consent, no duplicate sends.
```

### Task 16.4 · Cashfree as the backup gateway

```text
Phase 2 feature: Cashfree failover. PRD: section 7 (payments row), section 9 (Cashfree), decision 6, AD-22 (switch to backup gateway), Appendix F runbook 1, test T41 (extended).
Implement a Cashfree payment module provider with the same guarantees as Razorpay: server-created orders for computed amounts, webhook signature verification on raw body (verify Cashfree's current scheme), event log dedupe, idempotent confirm through the SAME confirmOrderFromPayment, refunds with idempotency, reconciliation job, settlement import. The active_gateway switch decides which provider new payments use; in-flight payments on the other gateway still complete and reconcile. Update runbook 1. Run T07, T09-T12, T29-T33, T36, T39 against Cashfree test mode, plus a failover drill.
```

### Task 16.5 · Full review queue and exceptions dashboard

```text
Phase 2 feature: full AD-17 and AD-18 screens. Replace the lean hold flag and daily summary with: a review queue screen (filters by reason, risk details, actions with reasons: approve, call, cancel, block phone/ address), configurable risk rules with a test-mode "what would have been flagged last 30 days" preview; an exceptions dashboard with live counts and drill-down for reconciliation mismatches, failed jobs/webhooks, stuck orders, failed refunds, COD remittance due, each with an owner, status and resolution note.
```

### Task 16.6 · SMS OTP fallback

```text
Phase 2 feature: SMS OTP fallback via MSG91. PRD: section 7 (messages), section 20 (DLT registration), decision 24. Only after DLT entity, header (sender id) and OTP template are approved (owner task).
Add an SMS sender behind the same OTP interface; offer "send by SMS instead" after WhatsApp delivery fails or after 30 seconds; same limits and caps apply across both channels combined; costs tracked; delivery reports via MSG91 webhook (verify signature/auth). Tests: channel fallback, combined rate limits.
```

### Task 16.7 · Growth step 1: KVM 4 and the server/worker split

```text
Growth step 1. PRD: section 8 ("Growing: one step at a time", step 1 triggers and changes), section 10 (PgBouncer once more than one app container talks to the DB).
Prepare and rehearse on staging first: Medusa as two containers (MEDUSA_WORKER_MODE=server and worker), make sure scheduled jobs and BullMQ consumers run only in the worker, add PgBouncer (transaction pooling; verify Medusa/MikroORM compatibility settings), retune Postgres for 16 GB, update memory limits, update the load test. Write the exact upgrade-day runbook: hPanel upgrade (~10 min downtime) at night, checks after, rollback plan. Re-run T40 after the upgrade and update docs/capacity.md.
```

<div class="pagebreak"></div>

# Phase 17 · Phase 3 features (month 5 onwards)

Build these only when the data and the money justify them (PRD §6, §26 "Spend later"). One prompt each, using the same method.

### Task 17.1 · Meilisearch (catalogue past about 2,000 products, or weak search)

```text
Phase 3: Meilisearch. PRD: section 7 (search row: official Medusa guide deprecated, custom module needed), section 8 step 2. Implement a MeilisearchProvider behind the SearchProvider interface from Task 3.6: a container on the same VPS (memory-limited, internal network only, master key from env), index sync via subscribers + a full reindex job, synonyms and typo tolerance configured from our synonym table, filterable attributes for all listing filters, code-search shortcut kept in our API. Shadow mode first (log both result sets and compare), then switch with a setting; keep Postgres search as fallback. Tests: T01, T02, parity checks, reindex idempotency.
```

### Task 17.2 · Real gold or silver module

```text
Phase 3: real-metal module. PRD: section 13 (jewellery-specific rules: real gold/silver column), AD-23, section 20 (BIS hallmarking, HUID), Appendix B (metal-rate pricing). Only if the owners decide to sell real metal and the business is BIS-registered.
Use the real_metal_details fields created in Task 3.1. Build: daily metal-rate panel (per purity, owner role, audited); price = net weight x rate + making + stone value, GST per CA (HSN 7113 at 3% on full value when selling our own jewellery), stored as parts; a background job reprices affected variants when the rate changes (and records price history); price held for the 10-15 minute checkout window and re-verified on the server before creating payment; price breakup on the product page and invoice; per-piece records (HUID, weights, purity, certificate number/lab, photos) with quantity 1 per piece; HUID shown on page and invoice with a "verify in BIS CARE app" note; insured shipping with a valuables courier; PAN/COD rules re-checked for higher values. Full regression + new tests for repricing races during checkout.
```

### Task 17.3 · Multi-server setup (growth step 3)

```text
Phase 3: multi-server. PRD: section 8 step 3 (managed database with standby, two or more app servers behind a load balancer, Indian data centre), "Built to move" rules.
Produce a migration plan, not code first: target architecture options with monthly cost quotes (managed Postgres in an Indian region from 2-3 providers including AWS Mumbai), what changes in compose/deploy (stateless containers already), session/cache/queue considerations, zero-data-loss cutover using our restore + WAL catch-up procedure or logical replication, DNS switch on Cloudflare, rollback plan, and a rehearsal on a copy. Only after the owner approves the cost, implement it step by step with the restore drill as the rehearsal.
```

### Task 17.4 · PWA, reseller portal, in-store POS and other ideas

```text
Phase 3 backlog item: <PWA | reseller/wholesale portal | in-store POS linked to stock | live-sale page | 360° views | AR try-on | international shipping and payments>. PRD: section 6 Phase 3 column, decisions 16 and 17.
First write a one-page proposal: the problem it solves (with our data from reports/GA4), scope, what it touches in the existing money/stock/order logic, risks, cost (build + monthly), and how we'll measure success. Wait for the owner's approval. Then plan and build it with tests, without weakening any of the five promises, and run the full regression suite before release.
```

<div class="pagebreak"></div>


# Appendix D1 · Test traceability: which phase proves which test

| Test | Scenario (short) | Built and first proven in | Re-proven in |
|---|---|---|---|
| T01 | Search "0142" opens the product | 3.6 (API) | 13.2 (UI), 14 |
| T02 | "kde", "mojonight" find the right products | 3.6 | 13.2, 14 |
| T03 | Three filters on mobile, remove a chip | 3.5 (API facets) | 13.2, 14 |
| T04 | Back from product returns to the same position | 13.2 | 14 |
| T05 | Pincode check: NCR, other state, unserviceable | 5.3 (rules), 9.1 (real) | 13.2, 14 |
| T06 | Product video plays within 3 s on 4G | 13.2 | 13.4, 14 |
| T07 | 50 checkouts for the last unit, exactly 1 order | 6.4 | 14 (chaos) |
| T08 | Expired, valid, below-minimum coupons | 5.5 | 13.3, 14 |
| T09 | Guest UPI success: order, stock, invoice, messages | 6.5 (API), 10.1 (messages) | 13.3, 14 |
| T10 | UPI fails, retry with card: one order, one payment | 6.6 | 13.3, 14 |
| T11 | Browser closed during payment, webhook confirms | 6.5 | 14 |
| T12 | Unpaid: stock released at 15 min, closed at 60 | 6.4, 6.5 | 13.3, 14 |
| T13 | COD above limit hidden; PAN above ₹2 lakh | 5.4 | 13.3, 14 |
| T14 | COD cancelled on WhatsApp | 6.8 (API), 10.2 (buttons) | 14 |
| T15 | Delhi CGST+SGST vs Maharashtra IGST | 5.2 (tax), 8.1 (invoice) | 14 |
| T16 | Shiprocket label, scan, status Shipped | 9.3 | 14 |
| T17 | NDR options and daily list | 9.3, 10.2 | 14 |
| T18 | Return on day 6 allowed, day 8 not | 7.4 | 13.3, 14 |
| T19 | Wrong tag or weight, QC fails, no refund | 7.4 | 11.3, 14 |
| T20 | Prepaid cancel before dispatch, auto refund | 6.8, 7.2 | 14 |
| T21 | 4th OTP in 5 minutes blocked | 4.2 | 13.3, 14 |
| T22 | Staff denied settings, exports, admin API | 11.1 | 14 |
| T23 | Non-buyer can't review (P2) | 16.1 | — |
| T24 | Counter sale drops online stock, audited | 6.8 (API), 11.3 (screen) | 14 |
| T25 | Delete my data, invoices kept | 4.5 | 8.3, 14 |
| T26 | Old URL redirects 301 | 3.2 (API) | 13.4, 14 |
| T27 | GA4 purchase fires once with right values | 13.4 | 14 |
| T28 | Timed restore onto a fresh VPS | 2B.5 | 14, monthly × 3, then quarterly |
| T29 | Same webhook 3 times: one of everything | 6.3 | 14 (chaos) |
| T30 | Paid twice in two tabs: second refunded | 6.6 (+7.2 executes) | 14 |
| T31 | Crash after payment, before order | 6.5, 6.7 | 14 (chaos) |
| T32 | Late payment, piece sold: auto refund | 6.6 | 14 |
| T33 | Browser sends a lower price: ignored, logged | 5.6, 6.5 | 14 |
| T34 | Changing an ID in the URL gives 404 | 4.3 | 12.1, 14 |
| T35 | Single-use coupon from two tabs: one succeeds | 5.5 | 14 |
| T36 | Double-click, retry, over-refund: one refund | 7.2 | 14 (chaos) |
| T37 | 50 OTP requests from one IP: blocked and alerted | 4.2 | 14 |
| T38 | Admin and staging blocked without Access | 2B.3 | 14 |
| T39 | Refund and shipping webhooks out of order | 6.3, 7.2, 9.3 | 14 |
| T40 | k6: 100 shoppers, breaking point recorded | 14.2 | Before every festive sale |
| T41 | Payment outage switch | 5.1, 11.3 | 14, 16.4 |
| T42 | Counter sale vs online payment for last unit | 6.4, 6.8 | 14 |

# Appendix D2 · Requirement IDs by phase (where each is built)

| Phase | Requirement IDs |
|---|---|
| 3 · Catalogue | AD-01, AD-02 (stock data), PD-04 (prior price data), PD-06, PD-07, PD-08 (data), PL-01..PL-07 (API), SR-01..SR-06 (API), section 13 taxonomy, section 18 product fields |
| 4 · Identity and privacy | AC-01, AC-04, AC-05, CO-02, CO-03, CO-04, TR-01 (token), GL-06 (API), HM-11 (consent API), CO-09 (consent API) |
| 5 · Cart and pricing | CT-03, CT-04, CT-05 (re-check), CT-06, CT-08, CO-05, CO-07, CO-08, CO-13, CO-15, CO-16, OF-01, OF-02, OF-03, PD-16, AD-08, AD-13, AD-22 (settings) |
| 6 · Payments and integrity | CO-06, CO-10, CO-11, OP-04, OP-05, AD-03 (status layer), AD-17 (lean hold), AD-21 (API) |
| 7 · Refunds and returns | RX-01..RX-06, AD-06, AD-16, AD-19, AD-20 (APIs) |
| 8 · Invoices | AD-05, OP-03 |
| 9 · Shipping | AD-04, TR-02, TR-03, PD-09 (real data) |
| 10 · Notifications | OP-02, OP-05 (buttons), section 14.14, AD-12 (alerts) |
| 11 · Admin | AD-07, AD-09, AD-10, AD-11, AD-12, AD-15, AD-16..AD-22 (screens) |
| 12 · Security | Section 12 (all rows), section 19 (monitoring) |
| 13 · Storefront | GL-01..GL-08, HM-01..HM-12, PL-*, SR-* (UI), PD-01..PD-17 (UI), CT-01..CT-08 (UI), CO-* (UI), OP-01, AC-02, AC-03, TR-* (UI), CP-01..CP-07 |
| 16 · Phase 2 | RV-01..RV-03, WL-01, PD-14, PD-18, HM-09, CO-14, OF-04, AC-06, AC-07, GL-09, CP-08, PL-08 |
| 17 · Phase 3 | AD-14, AD-23, real-metal rules, Meilisearch, multi-server |

# Appendix D3 · Environment variables (the `.env.example` skeleton)

Claude creates and maintains the real list. This skeleton shows the shape, so you know what secrets the store will need. **Real values go only in Bitwarden and on the server.**

| Group | Variables (examples) | Secret? |
|---|---|---|
| Core | `NODE_ENV`, `APP_ENV` (dev/staging/production), `STORE_URL`, `API_URL`, `ADMIN_URL`, `MEDUSA_WORKER_MODE` | No |
| Database / cache | `DATABASE_URL`, `REDIS_URL` | Yes |
| Medusa security | `JWT_SECRET`, `COOKIE_SECRET`, `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS` | Secrets yes, CORS no |
| Encryption | `APP_ENCRYPTION_KEY` (PAN, bank/UPI details), `OTP_HMAC_KEY`, `ACTION_TOKEN_KEY` | Yes |
| Razorpay | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (test on staging, live on production) | Yes (key id is public) |
| Cashfree (P2) | `CASHFREE_APP_ID`, `CASHFREE_SECRET`, `CASHFREE_WEBHOOK_SECRET` | Yes |
| Shiprocket | `SHIPROCKET_API_EMAIL`, `SHIPROCKET_API_PASSWORD`, `SHIPROCKET_WEBHOOK_TOKEN`, `SHIPROCKET_PICKUP_LOCATION` | Yes |
| WhatsApp | `WHATSAPP_PROVIDER`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `META_GRAPH_VERSION` | Yes |
| Email | `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET` | Yes |
| Cloudflare | `TURNSTILE_SITE_KEY` (public), `TURNSTILE_SECRET_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_MEDIA`, `R2_BUCKET_PRIVATE`, `R2_PUBLIC_MEDIA_URL` | Mostly yes |
| Backups | `WALG_S3_PREFIX`, `AWS_ENDPOINT`, `WALG_LIBSODIUM_KEY` (or GPG), `DUMP_AGE_RECIPIENT` | Yes |
| Alerts / monitoring | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `SENTRY_DSN_BACKEND`, `SENTRY_DSN_STOREFRONT`, `SENTRY_AUTH_TOKEN` (CI only) | Yes |
| Analytics | `NEXT_PUBLIC_GA4_ID`, `NEXT_PUBLIC_META_PIXEL_ID`, `META_CAPI_TOKEN`, `NEXT_PUBLIC_CLARITY_ID` | CAPI token yes |
| Flags | `DEV_HARNESS` (must be false in production) | No |
| Dev tunnel | `CLOUDFLARE_TUNNEL_TOKEN` (local only) | Yes |

# Appendix D4 · Warning signs: when to stop and get human help

Stop and call your technical reviewer if Claude, or anyone, ever:

- suggests **turning off a test**, "skipping it for now", or changing a test's expected result just to make it pass
- writes code that **edits order, payment, stock or ledger rows directly** instead of going through the services and workflows
- wants to **trust a price, total or "success" flag sent by the browser**
- puts a **key, password or token** in a file that gets committed, or prints one in a log
- proposes **disabling Cloudflare Access**, opening database ports, or allowing SSH from anywhere "temporarily"
- says an API "probably works like this" and can't show the documentation page (use prompt **C.7**)
- makes a **large change across many files** without a plan you approved
- upgrades **Medusa, Next.js or the database version** outside a planned quarterly upgrade on staging
- adds a **paid service** or changes a plan without asking you

# Appendix D5 · Quarterly and recurring maintenance prompts

### Monthly patch window

```text
Monthly maintenance (PRD section 12 dependencies, section 7 upgrade policy). On a new branch:
1. Review open Renovate/Dependabot PRs: security fixes first. Apply patch/minor updates EXCEPT Medusa and Next.js major/minor (those wait for the quarterly upgrade unless a security advisory says otherwise).
2. Update pinned Docker base images to the latest patch; rebuild; run Trivy.
3. Run the full test suite + E2E on staging + ZAP baseline. Run a k6 smoke at 20 shoppers.
4. Summarise: what changed, risks, test results. Deploy to production only after my approval, at a quiet hour.
5. Check: backup ages, last restore drill date (schedule the next), disk usage trend, Sentry top issues, alert noise, free-plan usage (Resend, Sentry, R2, Actions minutes) vs limits.
```

### Quarterly Medusa upgrade

```text
Quarterly Medusa upgrade (PRD section 7: pin one version, upgrade once a quarter on staging first).
1. Read the release notes and migration guides for every Medusa version between ours and the target; list breaking changes that touch our modules (payment provider, tax provider, fulfillment, notification, auth provider, admin extensions, workflows we hook into, raw body/webhook route, inventory reservations).
2. Upgrade on a branch; fix; run all tests including T07, T29-T42 concurrency/bad-case tests.
3. Restore a copy of production data (masked) to staging, run migrations, time them, and run the E2E suite and a k6 test.
4. Write the upgrade runbook with rollback (database backup point + previous image tags).
5. Update ADR-001 with the new version. Deploy after my approval.
```

### Before every festive sale (3 weeks ahead)

```text
Festive readiness for <Dhanteras/Diwali | Akshaya Tritiya | Valentine's | wedding season>, sale starting <date>. PRD sections 8, 10, 24.
1. Re-run the k6 load test (T40) with the expected crowd (I expect <N> people at once at peak); compare with docs/capacity.md. If above the breaking point: recommend the cheapest fix (query/cache work vs KVM 4 upgrade) with cost and a date to do it BEFORE the sale.
2. Check promotions are set up as real, time-bound discounts with correct prior prices (PD-04) and no dark patterns; scheduled start/end tested on staging.
3. Verify stock counts, bestseller buffers, COD limits, courier pickup capacity with Shiprocket.
4. Run restore drill if the last one is older than 3 months; check alerts reach both phones; re-read runbooks 1-3 with the owner.
5. Produce a sale-day checklist with switch conditions (pause checkout, COD off) and message texts.
```

<div class="endnote">
<b>End of the prompt book.</b> Keep this file next to PRD v2.1. When a decision in PRD §28 changes, update <code>docs/decisions.md</code> and CLAUDE.md first, then continue with the next task. Every prompt reads those files, so every later session picks up the change.
</div>
