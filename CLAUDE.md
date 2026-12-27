# Shiva Jewel store: rules for Claude

## Project
- Custom e-commerce store for Shiva Jewel (imitation / fashion jewellery, Najafgarh, New Delhi).
- Source of truth for requirements: docs/prd/PRD-v2.1.pdf and its text copy in docs/prd/*.md.
  Requirement IDs (GL-, HM-, PL-, SR-, PD-, CT-, CO-, OP-, AC-, TR-, RX-, RV-, WL-, OF-, CP-, AD-)
  and tests (T01-T42) come from the PRD. Always cite the IDs you implement.
- Progress log: PROGRESS.md. Requirement tracker: docs/requirements-trace.md. Decisions: docs/adr/.
- What was postponed, sorted by the task that must do it, and what the owner has already answered: docs/later.md.
  Every task runs in a new chat; this list is its memory.
- Business decisions and setting defaults agreed by the owner: docs/decisions.md. Read it whenever a task
  touches settings, policies, prices, COD, refunds or hosting.
- The owner builds this store with Claude, following the Prompt Book. The owner is not a developer.

## Stack (pinned; never upgrade unless the task says so)
- TypeScript strict everywhere. Node.js 22 LTS. pnpm workspaces.
- apps/backend: Medusa v2 (exact version pinned in package.json; check it before using any API). Docs for the
  installed version: apps/backend/node_modules/@medusajs/<package>/AGENTS.md. Versions and why: docs/adr/0002.
- apps/storefront: Next.js App Router + Tailwind, from Medusa's Next.js starter.
- PostgreSQL (major version pinned in docker-compose), Redis, BullMQ for our own jobs.
- Payments: Razorpay via our own Medusa payment module provider. Shipping: Shiprocket.
- Messages: Meta WhatsApp Cloud API (direct), email via Resend (or Brevo). Owner alerts: Telegram bot.
- Files: Cloudflare R2 (S3 API). Hosting: one Hostinger KVM VPS, Docker Compose, Caddy, behind Cloudflare.
- Tests: Vitest (our unit tests), Medusa's official test runner on Jest (integration tests against real
  Postgres/Redis in Docker; Medusa's test tools need Jest, docs/adr/0004), Playwright (E2E), k6 (load).
- Until Phase 2B everything runs locally (decision 4). Use test keys only. Webhooks reach the local
  backend through the dev tunnel, which forwards /hooks/* only.

## Non-negotiable rules
1. MONEY: all amounts in our own tables are integer paise (BIGINT). Medusa core stores amounts in its own
   format (check the pinned version; v2 uses decimal major units). Convert ONLY through
   apps/backend/src/lib/money.ts, which is fully unit tested. Never use JS floating point for money
   arithmetic. GST-inclusive prices: tax = round(price * rate / (100 + rate)) at line level, rounding rule
   documented in an ADR.
2. NEVER TRUST THE BROWSER: the server recalculates price, discount, tax, shipping, COD fee and total
   before creating any payment. Client-sent totals are ignored and the attempt is logged.
3. ORDERS ARE CONFIRMED ONLY by a verified Razorpay webhook or by a server-side fetch of the payment from
   Razorpay's API. Both paths call the same idempotent confirm function.
4. IDEMPOTENCY: every webhook event is stored with a unique (provider, event_id) before processing.
   Every handler and job can run twice with no second effect. Every refund has an idempotency key.
5. DATABASE ENFORCES INVARIANTS: stock never negative, reservations never exceed stock, refunds never exceed
   captured amount, ledger rows never updated or deleted (trigger), invoice numbers gap-free. Code checks
   are not enough; add constraints/triggers in migrations and test them.
6. STATUS MACHINE: operational order status changes only through OrderOpsService.transition(), which
   validates the allowed moves from PRD section 10 and records who/when/why. No free-form status setting.
7. OWNERSHIP: every store route that returns or changes an order, address, invoice, return, review or
   payment must check it belongs to the authenticated customer (or verified guest token). Use the shared
   guard in src/api/_guards. Unknown or foreign IDs return 404, and the attempt is logged.
8. VALIDATION: every API route validates input with Zod (body, query, params). Reject unknown fields.
9. SLOW OR UNRELIABLE WORK GOES TO THE QUEUE: messages, emails, PDFs, Shiprocket calls, search indexing,
   reconciliation. Jobs are idempotent, retry with exponential backoff, and land in a failed-jobs list
   with an owner alert after the last attempt.
10. LOGS: structured JSON with request id. Never log OTPs, tokens, secrets, card/bank/UPI details or full
    addresses. Mask phone numbers (98******10). Use the shared logger with redaction.
11. SECRETS: never in Git. THE REPO IS PUBLIC (owner's choice): never commit keys, .env files, customer
    data, order/DB exports, invoices, KYC or bank details; seed and test data must be fake. Every new setting is added to .env.example with a fake value and a comment.
    Test keys locally and on staging, live keys only on production.
12. TIME: store UTC (timestamptz). Display IST (Asia/Kolkata). Dates like "23 Dec 2026". INR format ₹1,24,999.
13. SWITCHES: features that may need turning off in an emergency (COD, online payment, checkout, gateway)
    read from the settings/switches module, enforced on the server, not just hidden in the UI.
14. EXTERNAL APIs (Medusa, Razorpay, Shiprocket, Meta WhatsApp, Resend, Cloudflare): before using any
    method, endpoint, event name or field, check the official documentation for the version we use.
    If you cannot verify it, say so explicitly and write the code behind an interface with a TODO and a
    test double. Never invent an API.
15. DEPENDENCIES: ask before adding any new dependency that isn't tiny and well-known, any paid service,
    or any change to Medusa core tables. Prefer what Medusa already provides.
16. MIGRATIONS: every schema change is a migration, reviewed, run on staging before production. Never edit
    production data by hand; build an admin tool or a one-off script that is reviewed and logged.
17. TESTS: every change ships with tests. Money, stock, payment, refund and auth logic needs unit tests AND
    integration tests against real Postgres, including concurrency tests where races are possible.
    Never skip, weaken or delete a test to make the suite pass; fix the code or explain why the test is wrong.
18. DARK PATTERNS ARE BANNED (PRD section 16): no fake urgency, no pre-ticked boxes, no hidden fees.
19. HONEST LABELS: never describe a product as "gold" or "silver"; imitation pieces carry the disclosure line.

## How to work
- Start every task by reading CLAUDE.md, PROGRESS.md, docs/later.md (parts 1 and 2, and your task in part 3), the PRD
  sections named in the task, and the existing code you will touch. What docs/later.md lists for your task belongs to the
  task: name each line in your plan, also when the task's own text doesn't mention it. Then present a short plan (files, data changes, tests, risks, open questions)
  and WAIT for approval before writing code, unless the prompt says "no plan needed".
- Work in small steps. Run typecheck, lint and tests after each step. Show the real output.
- If something in the PRD is ambiguous or seems wrong, stop and ask; record the answer in PROGRESS.md.
- Never ask the owner what docs/later.md part 1 or docs/decisions.md already answers, even if the task's text says "ask me".
  Open questions are in docs/later.md part 2. Ask one only when it is due for the current task; otherwise use the
  placeholder and carry on. Don't ask early. Write every answer in docs/decisions.md the same day.
- Write an ADR for every non-obvious technical decision (one page: context, decision, alternatives, consequences).
- After every push, look at the CI run of that commit (`gh api repos/<owner>/<repo>/actions/runs?branch=<branch>`). A task isn't done
  while it is red. Locally `apps/backend/.medusa/types` can hide a type error that CI finds: move it away to check.
- Anything postponed to a later task goes into docs/later.md under that task, before the task is closed. A TODO in the code
  names its task, `TODO(Task 6.5): …`. Never leave it only in the chat, PROGRESS.md or an ADR: the next chat won't look there.
- End every task by updating PROGRESS.md, docs/requirements-trace.md, docs/build-checklist.md and docs/later.md (remove what is
  done, add what is postponed, move answered questions to part 1), then commit with a
  conventional commit message (feat:, fix:, test:, chore:, docs:) that lists the requirement IDs.
- Explain things to the owner in plain language when asked; the owner is not a developer.

## Commands (keep this section up to date)
- Start everything locally: `pnpm dev:up` (Docker: Postgres 17, Redis 7.4, Mailpit, backend, storefront; runs
  migrations + base seed + local admin, writes apps/storefront/.env.local). Storefront :8000, admin :9000/app
  (admin@example.com / devpassword123, fake), emails :8025. Stop: `pnpm dev:down`. Wipe data: `pnpm dev:reset`
  (asks; `--yes` skips the question). Also `pnpm db:migrate`, `pnpm db:seed`, `pnpm logs [service]`.
  Machine-only Docker changes go in the gitignored docker-compose.dev.override.yml.
- Tests: `pnpm test` (Vitest unit + coverage; money.ts must stay at 100%), `pnpm test:integration` (needs
  `pnpm dev:up`: our DB tests on Vitest + Medusa's runner on Jest), `pnpm test:e2e` (Playwright, needs the app
  running; first time: `pnpm --filter @shiva/storefront exec playwright install chromium`), `pnpm test:all`.
  Helpers: apps/backend/tests/helpers (runConcurrently for races, mswServer for fake HTTP, createTestSchema).
- Typecheck and lint: `pnpm check` (Turborepo runs it in every package); format: `pnpm format`, `pnpm format:check`
- Version pins: `pnpm pins:check` (CI and Docker images, `.nvmrc` and the ADR 0002 majors must agree; run in CI)
- Dependency audit: `pnpm audit:check` (fails on high/critical not in audit-allowlist.json, or past its reviewBy);
  tests of repo scripts: `pnpm test:scripts`
- CI: .github/workflows/ci.yml (actions pinned by SHA; E2E on main or PRs labelled "e2e"). The big tests run in 7 parts at the same time, and one job
  stands for them all; another number of parts means the list and `--shard` together (a test checks). Owner settings: docs/github-setup.md
- Build both apps: `pnpm build` (the storefront build needs the backend running)
- Phase 2A tools (need `pnpm dev:up`): `pnpm email:test you@example.com` (Mailpit, or Gmail per infra/email/README.md),
  `pnpm alert:test` (Telegram owner alert), `pnpm storage:test` (photo storage: local, or R2 with FILE_STORAGE=s3 in .env), `pnpm tunnel:up` / `tunnel:down` / `tunnel:check` (quick tunnel behind
  the /hooks-only gate, APP_ENV=development only). Health: backend /health and /health/ready, storefront /api/health.
- Catalogue (Phase 3, need `pnpm dev:up`): `pnpm catalogue:import <sheet.csv> <photos.zip | folder | incoming>` checks
  only; add the words `confirm` (import) and `publish` (show in the shop). `pnpm catalogue:export <file.csv>`. Admin
  pages: Import catalogue, Search words, Redirects, and "Jewellery details" on each product. ADRs 0007–0011.
- Pincode list: `pnpm pincodes:import <pincode.csv>` (docs/pincode-list.md; a new database has a sample of 10). Address rules: edit
  packages/shared/src/address.ts (or phone.ts), then copy it to apps/backend/src/lib/ (a test checks). ADR 0016.
- Catalogue rules: edit packages/shared/src/catalogue.ts, then copy it to apps/backend/src/lib/ (a test checks)
- Messages to customers: always `queueMessage()` (`apps/backend/src/messaging/queue.ts`, ADR 0013), never a channel directly.
  Locally email and WhatsApp land in the test inbox, http://localhost:8025. Real WhatsApp comes in Phase 10.
- Customer login (ADR 0014): `src/auth`. Customers never use Medusa's `/auth` routes. Admin page Login codes. In tests: `integration-tests/helpers/login.ts`.
- Shop settings (ADR 0018): `src/settings`; admin page Shop settings. To decide something use `getSetting()` (database), never
  `cachedSettings()` (Redis, only for showing). A new value needs a field in `src/admin/lib/settings-form.ts` or `login-numbers.ts`, and a
  new line in `docs/decisions.md` Part 3 needs a setting (tests check both).
- GST (ADR 0019): amounts only from `gstBreakdown()` in `src/tax/gst.ts` (whole paise). Never show, charge or print Medusa's
  own tax totals: they aren't rounded. The provider `src/modules/gst` only gives Medusa the rates.
- Delivery (ADR 0020): fees, dates and which options are possible only from `src/shipping`. Medusa's shipping options have no
  prices of their own. Couriers only through `serviceabilityFrom()` (our own estimate until Shiprocket, Phase 9).
- COD, PAN and order checks (ADR 0021): `src/checkout`; decide with `checkCart()`, never from what the browser says. PANs only
  through `tax-identity.ts`; `DATA_ENCRYPTION_KEY` must never change (docs/secret-keys.md). Admin page COD blocks.
- Coupons (ADR 0022): `src/offers`; admin page Promotions → Coupons. Medusa only works out the discount; whether a coupon fits comes
  from `couponProblem()`. A payment that starts must call `holdCoupon()`. Amounts per line only from `cartLines()`. We check every discount ourselves:
  a new kind of coupon needs its line in `discountIsRight()` (ADR 0032), and `discount-check.spec.ts` compares it with Medusa on random carts.
  A payment that comes after its 15 minutes must claim its coupon again (`claimCoupon()`, ADR 0033).
- Totals (ADR 0023, `docs/pricing.md`): what a cart costs comes only from `computeCheckoutTotals()` in `src/checkout/totals.ts`, never
  from Medusa's cart. A payment starts only with the `version` of the total that the customer has seen (`x-total-version`).
  Storefront: coupon, totals, payment and order calls send `callerHeaders()` (login + visitor's address).
- Razorpay (ADR 0025): only through `src/lib/razorpay` (`pnpm razorpay:check` tries the test keys). What is paid for is an attempt from `openAttempt()`
  (`src/checkout/attempts.ts`); what a payment means says `judgePayment()`.
- Webhooks (ADR 0026): `/hooks/razorpay` only checks and saves; the work is in `src/checkout/process-event.ts` and may run twice. Every payment goes through
  `confirmOrderFromPayment()`, which asks Razorpay. `pnpm razorpay:events` shows what arrived. Things that are due every minute: `src/jobs/checkout-timers.ts`.
- Errors in logs: `errorNote(error)` (`src/lib/error-note.ts`), never `String(error)`: the database's text has names and addresses in it.
- Regular checks (ADR 0029): `src/reconciliation`; a new one goes through `recordRun()`. `pnpm razorpay:reconcile [hours | pay_…]` makes missing orders now. Runbooks: `docs/runbooks`.
- Stock holds (ADR 0027): a payment starts only through `startPayment()`; pieces are reserved, freed and counted only through `src/checkout/stock.ts` and `holds.ts`. Order of locks: cart
  (`withCartLock`), pieces (`withStockLocks`), database. Never a Medusa workflow inside a lock on pieces. Whoever writes a stock number writes
  the difference (`changeStockStep`, ADR 0033).
- Orders (ADR 0028): a paid order is made only by `confirmOrderFromPayment()`; our own status is in `order_ops` and changes only through `OrderOpsService.transition()` (`src/orders`). The list of moves is in
  `moves.ts` **and** in a trigger of the module `order-ops`. Amounts of an order come from its snapshot (`src/orders/summary.ts`), never from Medusa. Money goes back only through `src/refunds` (next line).
- Refunds (ADR 0035): ask with `addRequest()` or, for the shop's own rules, `requestRefund()`; only `src/refunds/send.ts` sends, from the minute job. In tests: `workOnRefunds()`. How much a piece is worth: `valueOfPieces()`.
- Store credit and cash refunds (ADR 0036): used only through `src/checkout/store-credit.ts`, given only as a refund with `way = 'store_credit'`. What is left to pay is `to_pay_paise`, never the total. A refund for an order goes through
  `addOrderRefund()`, which splits it. Bank details: only `src/refunds/payout-account.ts`. In tests: `giveCredit()` (`integration-tests/helpers/credit.ts`).
- Corrections of Phase 7 (ADR 0039): how much can still go back says `leftOfOrder()`; each part of a return (money, credit) is decided by itself, in rounds; order of locks: `order_ops`, `payment_balance`, then the refund, return or dispute. `/admin` is for logins only, never for API keys.
- Returns and packing (ADR 0037): `src/returns`. An order gets "packed" only through `packOrder()`; what may come back says `ruleFor()`, what it brings `shareReturn()`. Private photos only through `src/lib/private-files`, shown only from their final place (`filesOf()`).
  A cart of an exchange is locked (`src/api/_guards/exchange-carts.ts`). In tests: `integration-tests/helpers/returns.ts`; `moveTo()` writes a packing record by itself.
- Disputes and payouts (ADR 0038): `src/disputes`, `src/reconciliation/settlements.ts`. A dispute is only taken over through `syncDispute()`, which asks Razorpay; disputed money is set aside in `payment_balance`, so ask `leftOf()` or `leftToRefund()`, never the ledger.
  The evidence pack holds personal data: new data about an order goes into `evidence-page.ts` too. Runbooks 1 to 8 are the PRD's numbers, ours begin at 9.
- Invoices and credit notes (ADR 0040): `src/invoicing`; written only by `issueInvoice()` and `writeCreditNotes()`, never changed. Read them with `invoiceById()`, `creditNoteById()`, `taxDocumentsOf()`. An order can't be packed without its invoice.
  A number gets its date from `inTurn()`; as money a credit note counts `total_paise - goodwill_before_paise`; e-way bill: `needsEwayBill()` (ADR 0043). Only after a restored backup: `pnpm invoices:continue <last numbers>` (runbook 13). In tests: `documentsOf()` (`integration-tests/helpers/invoices.ts`).
- PDFs and monthly files (ADR 0041): `src/invoicing/files.ts`, `exports.ts`; admin page GST invoices. A PDF is only opened through `documentLink()` (10 minutes). `KEEP_PDFS=<folder>` with the unit test `pdf.test.ts` keeps the PDFs to look at. Load `pdfkit` only with `import()`.
- Migrations need a name of their own over **all** modules: Medusa runs a name only once (a test checks).
- Cash orders, cancelling, counter sales (ADR 0030): confirm and cancel only through `confirmCashOrder()` and `cancelOrder()` (`src/orders/cancel.ts`), a sale in the shop only through `sellAtCounter()`. Times: `src/orders/cod-calls.ts`.
- Ledger (ADR 0034): every movement of money goes through `LedgerService` (`src/ledger`) in the caller's transaction; what a payment still holds is in `payment_balance`, never add up rows yourself. A mistake gets a row the other way.
- Test page for payments (ADR 0031): `/dev/checkout-harness` with `DEV_HARNESS=true`, never in production. The owner's scenarios: `docs/payment-test-script.md`. Paying from the storefront: `src/lib/data/payment.ts`.
- Checkout, stock hold, payment and order status (Phase 6): ADR 0024. Read it before any code there; where a task text differs,
  the ADR wins. Medusa's `completeCartWorkflow` isn't used.
- New `/store` route (ADR 0015): add it to `src/api/_guards/access.ts`, or it answers 404 and `ownership.spec.ts` fails.
  New kind of personal data: add its check to `ownership.ts` in the same folder. `odd-input.ts` there refuses broken characters before every route.
- Personal data (ADR 0017): `src/privacy`. A new table with personal data must be handled in `erase.ts` (T25 searches every table) and
  `export.ts`; data that expires gets a rule in `retention.ts` and a line in `docs/privacy/retention.md` (a test compares them; ADR 0042). When the privacy notice changes, add its date to `notice.ts`.
  Marketing messages: only after `preferencesOf()` says "allowed". Messages about an order: pass `orderId` to `queueMessage()`.
- One integration spec alone: `cd apps/backend && pnpm test:integration:http <name>`
- Coming-soon site: `pnpm --filter @shiva/coming-soon build` (preview), `... preview` (http://localhost:8788),
  `... build:live` (refuses [DUMMY] values in content/site.json). Owner set-up guide: infra/cloudflare/README-2A.md
- Sentry scrubber: edit packages/shared/src/scrub.ts, then copy it to apps/backend/src/lib/scrub.ts (a test checks)
- Catalogue sheet check (Phase 0, Python stdlib, see docs/adr/0001):
  `python3 catalogue/tools/validate_catalogue.py <sheet.csv> --images <photo folder>`;
  its tests: `python3 -m unittest discover -s catalogue/tools`
- Requirement trace check (every PRD ID and T01-T42 listed once): `python3 docs/tools/check_trace.py`;
  its tests: `python3 -m unittest discover -s docs/tools`
- Postponed work check (every TODO in the code is in docs/later.md under its task): `python3 docs/tools/check_later.py`
- PRD text copies for searching: `grep -rn "<ID or words>" docs/prd` (the PDF is the source of truth)
