# Progress log

**New chat? Read `docs/later.md` too:** what earlier tasks left for your task, and what the owner has already answered.

## Current phase
**Phase 8 · GST invoices, credit notes and compliance data.** Started on 28 Dec 2026. The owner approved the plan for all three tasks in one go, with the packages `pdfkit`, `@types/pdfkit` and `unpdf` and the font Noto Sans.
- [x] 8.1 Invoices and credit notes (28 Dec 2026): ADR 0040, runbook 12. Every paid order gets its GST invoice in the same step in which it is confirmed, a cash order when it is packed. Numbers have no gaps, also when 100 orders come at the same moment; the database refuses any change. Every refund gets a credit
  note for exactly what goes back, linked to its invoice, and so does a cash parcel that was refused at the door. Goodwill doesn't lower the GST (a setting). Money paid twice or too late has neither. Without a known state nobody can pay. Name, address and GSTIN of the shop are in Shop settings.
  Orders from before this task get their invoice by the job that runs every minute. Found on the way: Medusa runs two migrations with the same name only once; a test now refuses that.
- [x] 8.2 PDFs and files for the accountant (28 Dec 2026): ADR 0041. An A4 page for each invoice and credit note, made by a job without a browser and kept in a private storage. Customers open it from the order page, staff in admin, with a link that ends after 10 minutes. New admin page **GST invoices**: every month, seven sheets
  (CSV) without any names, one by one or as a ZIP. The email to the accountant is built and switched off. The evidence for a bank dispute has the invoice too. Not yet: with the order email (10.1), the real logo (13.4), Cloudflare's real bucket (2B.2).
- [x] 8.3 Old data (28 Dec 2026): ADR 0042, `docs/privacy/retention.md` for the owner. Carts of visitors lose name, address, phone and email after 90 days; cookie choices of unknown browsers end after 12 months. Invoices stay 72 months, then the owner is told; nothing deletes them by itself. Server logs: one year, the settings are ready for 2B.2.
  T25 runs again with invoices: after "Delete my data" the person is found in the invoice only.
- **There is no CA yet.** What was chosen without one stands in `docs/later.md` under Task 14.4 (22 points) and must be looked at before the first real order, because an invoice can't be changed.
- **The owner's computer crashed on 28 Dec 2026 at about 2:00 (blue screen) while the tests ran.** Nothing was lost. Since then the big tests run on GitHub only.
- **Review C.5 (28 Dec 2026):** 15 findings, none critical (`docs/reviews/phase-8-review.md`): 3 major, 12 small ones. The owner decided to correct all of them; done the same day (ADR 0043, runbook 13). 19 new tests stay in `review-phase8.spec.ts`.
- **Gate C.4 (28 Dec 2026): PASSED** at the second run (`docs/reviews/phase-8-gate.md`): 1,177 unit tests, 610 database tests and 26 browser tests green. The owner merged pull request 25 into `main` the same day.
- Can only be proven later: real storage and server logs (2B.2), invoices by email (10.1), numbers after a real backup (2B.5). **Before the first real order:** the CA's 22 points (`docs/later.md`, Task 14.4).
- Milestone checklist (from the Prompt Book):
  - [x] Gap-free invoice numbering per financial year (April–March), at most 16 characters, assigned in the confirm transaction; a concurrency test proves no gaps or duplicates
  - [~] Invoice PDF: seller details, GSTIN, buyer, place of supply, HSN, taxable value, CGST/SGST or IGST, totals in words; generated in the queue, stored in R2, emailed, downloadable by the owner of the order only *(R2: 2B.2, email: 10.1)*
  - [x] Credit notes with their own gap-free series for refunds and returns, linked to the invoice
  - [x] Monthly GST export (B2C summary by state and rate, HSN summary, credit notes) and an invoice register CSV
  - [x] E-way bill flag above ₹50,000; COD and PAN data on the invoice where needed
  - [x] Retention jobs run daily and are logged; anonymised orders keep their invoice copies (T25)

**Phase 7 · Refunds, returns and the money ledger.** Started on 27 Dec 2026. The owner approved the plan for all five tasks in one go (`docs/decisions.md` Part 0, item 11).
- [x] 7.1 Money ledger (27 Dec 2026): ADR 0034. Every payment is now in the ledger as soon as it is saved, also double, late and unknown ones, and cash that a courier has collected. What a payment still holds is kept next to it, and the
  database refuses to give back more. New for the owner (API, pages in Phase 11): the month's sheet for the accountant, sums per day, adjustments, cash from couriers with an alert after 10 days. What happened before is added once by itself;
  tried on a copy of the owner's local database.
- [x] 7.2 Refunds (27 Dec 2026): ADR 0035, runbook 5. The shop now sends money back itself: paid twice, too late or cancelled without asking anybody, everything else after an approval (two people above ₹2,500, for goodwill and own amounts).
  A refund can't go out twice: one key, Razorpay is asked first, and the database refuses more than was paid. Failed ones are tried again after 30 minutes and 6 hours. Every hour the shop compares its refunds with Razorpay's and finds
  those that somebody made in the dashboard. The owner gets a list every morning, the customer a message when the money is on its way. Pages for the staff come in Phase 11, the credit note in 8.1.
- [x] 7.3 Money back for cash orders, and store credit (27 Dec 2026): ADR 0036, runbook 9. A customer who paid in cash chooses store credit (there at once), UPI or a bank account in our own form. The account is encrypted, only the owner can open it, and it is
  deleted in the same step in which the owner enters the bank's number. Store credit pays for all or a part of the next order, online or in cash; it can't be used twice, never expires (a setting), and ends with the account. An order that was paid in two ways gives
  the credit back first. Pages: customers in Phase 13, staff in Phase 11.
- [x] 7.4 Returns and packing proof (27 Dec 2026): ADR 0037. An order can only be packed with the tag number, the weight and photos of every piece (a video above ₹2,000). Customers ask for a return within 7 days, for damage within 48 hours with a photo; the
  shop works out what is possible and what each piece is worth. What comes back is compared with the packing record; a piece that doesn't fit brings no money, no credit, and goes back. Only then come the refund, the store credit or the replacement, which is an order of
  its own. Photos go straight to a private storage and lose the place and phone model that phones hide in them. Every night orders are closed whose days are over; every Monday the owner hears of forgotten ones. The pickup is booked by hand until 9.3. Pages: staff 11.2 and 11.3,
  customers 13.3. Not tried yet: Cloudflare's real private bucket (2B.2).
- [x] 7.5 Disputes and daily payouts (27 Dec 2026): ADR 0038, runbooks 10 and 11. When a customer's bank wants a payment back, the owner hears of it at once and again every morning before the last day. Until the bank has decided, no refund of
  that payment can go out, so nobody gets the money twice. One download gives the evidence for the bank: a page with the whole story of the order, and the photos of its parcel. Every night the shop reads what Razorpay has paid into the bank account, writes the
  fees and the GST on them into the ledger, and compares line by line; what doesn't match goes to the list of open points. Built from Razorpay's documentation: the test account has no disputes and no payouts (2B.2, 14.4). The runbook for cash refunds is now
  number 9, because the PRD keeps 1 to 8 for others.
- **All five tasks are built, and checked together (27 Dec 2026):** `docs/reviews/phase-7-check.md`. Not proven yet: real messages, disputes and payouts (2B.2, 14.4),
  Cloudflare's private bucket (2B.2).
- **Review C.5 (27 Dec 2026, the owner: "Review it first"): 22 faults found, proven and corrected** (`docs/reviews/phase-7-review.md`, ADR 0039): 1 critical (one person could approve their own refund with a secret API key), 19 major (most: a return, a refund or a
  dispute that met another one in the same order and then stood still, or gave the customer too little), 2 minor. New: `review-phase7.spec.ts`, 29 tests, and one small change in the database. Two questions for the owner wait in `docs/later.md` part 2.
- **Gate C.4 (27 Dec 2026): PASSED** (`docs/reviews/phase-7-gate.md`). The chat that built the phase did the review and the gate. In `main` since 28 Dec 2026 (pull request 24).
- **First refunds that Razorpay really sent (28 Dec 2026, test money): both right.** The two that had waited since Phase 6 went out by themselves when the owner started the new version: ₹478 (order SJ7, paid and then cancelled) and ₹949 (paid too late, the piece was sold).
  The owner reported that both went through at Razorpay. The shop's own books say the same: completed at 00:51 IST at the first try, one line each in the ledger, and nothing left of these two payments.

**Phase 6 · Payments and order integrity.** Started on 24 Dec 2026.
- [x] 6.1 Design (no code): `docs/adr/0024-checkout-hold-confirmation.md`, accepted. The owner agreed to its three
  questions on 24 Dec 2026 (`docs/decisions.md` Part 0, item 9). The owner skipped the independent review before
  the code; the review after the phase (C.5) reads the design too.
  A review of our own at the end of the task found and corrected 8 gaps in the design (list in the ADR).
- [x] 6.2 Razorpay provider (24 Dec 2026): ADR 0025. Own small client, the table `checkout_attempt`, the provider for India, the check of the browser's callback,
  `pnpm razorpay:check`. Trials with the owner's test account found that the same receipt with another amount silently gives the old order, and that calls at the
  same moment can make two; both are covered. The starter's Stripe and Adyen code and its 3 packages are gone; the checkout page says that online payment
  isn't open yet. See below for 6.3.
- [x] 6.3 Webhooks (24 Dec 2026): ADR 0026. `/hooks/razorpay` checks the signature, saves the event once and answers; the work comes afterwards, with 9 tries and an alert.
  Table `payment_event` without personal data, read-only admin API, `pnpm razorpay:events`. T29 and T39 are proven as far as orders and refunds don't exist yet.
  Owner's trial (25 Dec 2026): test payments and a refund work, but Razorpay delivers nothing to the `trycloudflare.com` tunnel (ADR 0026). Again in 2B.2.
- [x] 6.4 Stock holds (24 Dec 2026): ADR 0027. `POST /store/carts/:id/pay` sets the pieces aside for 15 minutes, all or none, and only then asks Razorpay. What the customer saw is kept as a
  snapshot. A job gives unpaid pieces back every minute, after asking Razorpay whether somebody paid. The database itself refuses to promise more than there is. T07 (50 at once), T42 (counter
  against website) and T12 part 1 are proven. Tried with the owner's Razorpay test account: tapping Pay twice gives one order there.
- [x] 6.5 Order confirmation (24 Dec 2026): ADR 0028. A payment that Razorpay confirms becomes exactly one order, through the webhook or the browser's callback. If the server stops at any step, the
  minute job finishes it. New: our own order status with a history, the ledger, invoice numbers without gaps, orders on hold for the owner, reminder after 15 minutes and closing after 60. Medusa's own
  checkout and order buttons are closed. **One more move than in the PRD:** "Pending payment" → "COD placed", because a customer may change to cash after a failed payment (CO-10).
- [x] 6.6 Double and late payments (24 Dec 2026): ADR 0028. Second payment or sold piece: no second order, a request for a refund, an alert to the owner, a message to the customer (with an apology coupon when
  the piece was sold). Until Task 7.2 the owner sends that money back in Razorpay's dashboard.
- [x] 6.7 Regular checks (24 Dec 2026): ADR 0029. Every 15 minutes the shop reads Razorpay's list of payments and makes every order that is missing; every night for 7 days. It also compares the count of reserved
  pieces and corrects it. Each run is written down. New for the owner: `pnpm razorpay:reconcile` and runbook 4 "Money taken, but no order" (`docs/runbooks/`).
- [x] 6.8 Cash orders, cancelling and counter sales (24 Dec 2026): ADR 0030. Cash on delivery works on the server from the tap to "confirmed"; without an answer the order is on the call list after 12 hours and cancelled
  after 24. Customers can cancel until an order is packed (button on the order page); a paid order then asks for its refund by itself. `POST /admin/counter-sales` records a sale in the shop. Pages for staff: Phase 11.
- [x] 6.9 Test page for payments (25 Dec 2026): ADR 0031. http://localhost:8000/dev/checkout-harness goes from an empty cart to the customer's order page and shows what the shop writes down. It can't get into
  the real shop: a build with it stops. **The owner's part:** `docs/payment-test-script.md`, 10 scenarios with test cards. Not proven before that: a payment in Razorpay's real window. No real webhook yet (2B.2).
  Not built: a test number without a login code, because a guest needs no code. The list of payments of Razorpay's real test account was read with our own client.
- On 24 Dec 2026 the owner gave Tasks 6.4 to 6.9 in one go, to be built without a stop for approval between them.
- **Closing review of 6.4 to 6.9 (25 Dec 2026).** Two things found and corrected, each with a test: a payment that was partly sent back by hand would still have made an order that counts as fully
  paid; five new routes ignored unknown fields instead of refusing them (rule 8). Three more findings wait in `docs/later.md` (7.1 ledger without double and late payments, 7.2 refund id,
  11.1 who may do what). Scheduled jobs no longer start by themselves in integration tests (ADR 0004).
- **Gate of Phase 6:** first run (25 Dec 2026) not passed: nobody has paid in Razorpay's real window yet (`docs/reviews/phase-6-gate.md`). No failing test and no known fault in the code.
- **Independent review C.5 and second gate run (25 Dec 2026): not passed.** 15 faults, each proven (`docs/reviews/phase-6-review.md`): 1 blocker (a changed quantity or coupon in the moment of Pay
  gives a total that is far too low), 1 critical (a once-only coupon used twice), 7 major, 6 minor. Corrected since, see below.
  New tests: `review-phase6.spec.ts`, `phase6-edges.spec.ts`, and `phase6-mixed.spec.ts` (random actions; `MIX_SEED`, `MIX_ROUNDS`).
- **All 15 faults corrected (25 Dec 2026, the owner: "Fix all 15 faults"):** ADR 0032; what changed for each fault is in the last table of `docs/reviews/phase-6-review.md`. The most important: the shop works out every discount a second
  time by itself, and nobody can pay while it differs from Medusa's. New for customers: a payment that is started after the order has closed goes back; at most 3 cash orders per phone number wait for their confirmation.
  New tests: `discount-check.spec.ts` (random carts, our discount against Medusa's) and 11 cases more in `review-phase6.spec.ts`. No test is marked "known to fail" any more.
- **Third gate run:** only the owner's payments in Razorpay's real window are missing (item 12).
- **Fourth gate run (26 Dec 2026): PASSED.** Scenarios 1 to 10 are right in Razorpay's real window, with test money (`docs/reviews/phase-6-gate.md`). Not proven yet: a real webhook (2B.2), sending refunds (7.2), UPI (14.4).
  Two tests that failed by chance on GitHub are corrected, and one is new; the shop's own code didn't change. The owner's answers (direct settlement off, no cashback offers): `docs/decisions.md` Part 0, item 10.
- In `main` since 26 Dec 2026 (pull request 20). Next: Task 7.1, when the owner says so.
- Found by trying Medusa 2.25.1 on a temporary database: its own order completion can make two orders after a crash and refunds a paid
  customer after a short database error, so we build our own from its parts. A CHECK on the stock table would stop the last piece from being
  shipped; a trigger on the reservations is proposed instead. The trial code isn't in the repository.

**Phase 5 · Cart, pricing, GST, promotions, shipping and COD.** Started on 23 Dec 2026.
- [x] 5.1 Settings and switches · [x] 5.2 GST · [x] 5.3 Shipping · [x] 5.4 COD and PAN · [x] 5.5 Offers · [x] 5.6 Totals
- **Gate:** first run failed on one point, second run PASSED (`docs/reviews/phase-5-gate.md`)
- Next: Phase 6, see below

Placeholders until the owner answers: GST 3% everywhere (CA, Q13) · same-day pincodes empty, so same-day isn't offered ·
no gift wrap price, so it isn't offered · the prepaid saving doesn't count against the free-shipping amount (told to the owner, ADR 0020).

**Hand-over for new chats (23 Dec 2026, asked for by the owner).** Everything postponed was collected from the code, the ADRs, the
gate reports and this file into `docs/later.md`, sorted by task. CLAUDE.md and the prompts C.2, C.3 and C.4 now use it, and
`docs/tools/check_later.py` (also on GitHub) fails when a TODO in the code isn't listed there. Outdated open questions
(Q6, Q7, Q11, already answered) are gone.

**GitHub's test run crashed once (23 Dec 2026, run 51423863543), fixed.** All tests ran in one process, which ran out of memory in the
last file; just before that, the speed test was slow for the same reason. The pull request's own run passed with the same code. The
tests now run in a process that starts anew before its memory fills up (ADR 0004). No test and no limit was changed.
The full run after it found a second, older flaw: at some lengths of the email address, a link for offers by email (CO-09) with an
extra character at the end still opened. Nobody could forge a link with it. `src/lib/seal.ts` now refuses it; unit tests cover every length.

**Phase 4 · Customer identity and privacy.** Plan approved by the owner on 22 Dec 2026, with email login first and
WhatsApp from Phase 10 (`docs/decisions.md` Part 0, item 8).
- [x] 4.1 Message sender · [x] 4.2 Login with a code · [x] 4.3 Ownership · [x] 4.4 Addresses · [x] 4.5 Privacy

**First gate run on 23 Dec 2026: GATE FAILED** (1 critical, 7 major, 8 minor findings). All 16 are fixed, see "Fixes after the
gate" below. **Second run the same day (commit `bfeed66`): GATE PASSED.** Real WhatsApp and kept invoices can be tested only in
Phases 10 and 8. Evidence and debt: `docs/reviews/phase-4-gate.md`.

**Must be done before launch (moved out of Phase 4):** real WhatsApp sending and Meta's delivery reports (Phase 10), a
working email account for the shop (the Gmail app password is on hold), and India Post's full pincode list loaded
(`docs/pincode-list.md`; until then only 10 sample pincodes work).

**Phase 3 · Catalogue and data model.** Code, tests and records done on 22 Dec 2026 (Tasks 3.1–3.6). Checked by the
owner on their own laptop the same day; the open gate items are settled (see "Owner's check" below). Real products
replace the 20 dummy ones before Phase 13.

Phase 3 milestone:
- [x] All Appendix D fields stored, in admin and through the API
- [~] 20 products imported by CSV: done with the **dummy** products (owner, 21 Dec 2026); the real ones follow
- [x] Product codes, addresses and 301s work (T26, API level)
- [x] Price history records changes from admin, import and scheduled sales
- [x] Code and Hinglish search work through the API (T01, T02)

**Phase 2A** still needs owner set-up on websites (`infra/cloudflare/README-2A.md`).

**Phase 2A gate run on 22 Dec 2026: GATE FAILED** against the Prompt Book milestone. The owner chose to **keep the
original gate** (not the adapted one), so Phase 2A stays open until every item below passes:
1. Domain on Cloudflare (nameservers), DNS for apex, www and `dev-api`, SSL settings ready (guide part 10).
2. Coming-soon site live on the real domain: real Q6/Q7/Q11 details and the lawyer's terms §10, `SITE_MODE`
   removed, URLs sent to Razorpay, Cashfree and Meta.
3. Email domain verified at Resend with SPF, DKIM, DMARC (`p=none` a week, then quarantine); staff mailboxes.
   (Gmail SMTP stays the local stand-in until then.)
4. R2: scoped tokens for media, private and backups in Bitwarden; a local upload to the dev bucket proven.
5. Fixed tunnel `dev-api.<domain>` reaching `/hooks/*` only, started and stopped with one command.
6. On the owner's computer: a Sentry test error received, `pnpm alert:test` delivered on Telegram.
Gate evidence and debt list: the gate report in the conversation of 22 Dec 2026 (summarised in "Done" below).

Phase 2A milestone (adapted: no domain until the end, owner decision 21 Dec 2026):
- [~] ~~Domain on Cloudflare~~ → moved to the last step before launch (guide part 10)
- [~] Coming-soon site with policy pages on Cloudflare Pages: built and tested; goes live once Q6, Q7 and Q11
  replace the `[DUMMY]` values (the live build refuses them on purpose). Owner connects Pages (guide part 4)
- [x] ~~Email domain verified~~ → Gmail SMTP works; `pnpm email:test` (domain sender before launch)
- [~] R2 and Turnstile ready: guide parts 2 and 3 (owner); test keys in `.env.example`
- [x] Webhook tunnel to your computer, `/hooks/*` only: gate tested; the public quick-tunnel URL could not be
  reached from the build sandbox (DNS blocked), so the owner runs `pnpm tunnel:up` once on their computer
- [~] Sentry and Telegram alerts working: code and tests done; owner creates the Sentry projects and the bot
  (guide parts 6 and 7) and runs `pnpm alert:test`

## Done

### Phase 5 · Fixes after the gate (23 Dec 2026)
AD-13, AC-01, TR-01, T32 (coupon part). ADRs 0014, 0015, 0018, 0022.
- **Now in admin → Login codes:** how long a code works (5 minutes), tries per code (5), days logged in (30), how long a guest
  sees an order (30 minutes). Each has a safe lowest and highest value.
- **Now in admin → Shop settings → Online payment:** the apology coupon (₹100; 0 = none). The coupon itself is ready: secret code,
  works once, never two for one payment. **Nobody gets one yet:** late payments are recognised in Task 6.6, which sends it.
- A new test compares the settings with `docs/decisions.md` Part 3, so no value can be forgotten again.
- Found in the review and fixed: the text "5 minutes" on the login page, and the lifetimes of the login and order cookies, now
  follow the settings. **For Phase 10:** Meta's WhatsApp template names 5 minutes as fixed text; admin says so.
- One new column (`coupon_terms.given_for`), migration tried forward, back and forward. No new packages.

### Corrections after the second audit (26 Dec 2026)
The owner said: "Yes, fix them". All findings of `docs/reviews/phase-1-5-second-audit.md` except 22, which can only be measured on the real server (Task 14.2). ADR 0033; table "Corrections" in the report.
- **A coupon for one use gives its discount once,** also when several payment windows are paid late (T35). A late payment whose coupon was used up goes back, with a message to the customer.
- **An old total ends with its own window** (T33, decision 9). Tapping Pay again no longer keeps it alive.
- **The last pieces:** after 45 minutes without paying, the same person waits 15 minutes, so that others get a chance.
- Login during a payment, stock while importing, odd requests (400 instead of 500), metal words in all texts of a product (rule 19).
- Shop: refusals are shown when adding and changing pieces, prices as ₹1,24,999, honest text about delivery and returns, the cart fits on a phone, leftovers of the starter removed.
- Admin: gift wrap and PAN say when they can't be loaded, all redirects with a search, plain words on the page Coupons.
- GitHub runs the browser tests of the payment test page too. The one that opens Razorpay's window needs test keys and is left out there, with a note.
- Two new migrations: run `pnpm db:migrate` (or `pnpm dev:up`).
- **GitHub's big tests in 7 parts** (26 Dec 2026, asked for by the owner): 45 groups over 6 machines, the builds and browser tests on a seventh. The job "Integration tests, builds, E2E" that `main` requires is
  green only if all seven are. Every group still runs, each in exactly one part (`scripts/ci-parts.test.mjs`). Before: 36 minutes.

### Second audit of Phases 1 to 5 (26 Dec 2026)
Gate C.4 for each phase and review C.5 once more, on `main` (`7f7c64b`, Phase 6 included): `docs/reviews/phase-1-5-second-audit.md`. No shop code was changed; the owner wants the corrections afterwards.
- **Verdicts:** 1, 3 and 4 passed. 2A failed as before (domain and owner steps). 5 failed on T35.
- **One critical fault** (a once-only coupon can be used again after 15 minutes) and **one major** (an old, lower total stays payable for as long as somebody goes on tapping Pay). 20 minor ones.
- New tests that failed on purpose until the corrections: `audit-coupon-once`, `audit-old-price`, `audit-login-cart`, `audit-odd-input` (two each).

### Corrections after the audit (25 Dec 2026)
Findings 4, 5, 7, 10, 11 and 12 of `docs/reviews/phase-1-5-audit.md` (table "Corrections"). The owner said: "Fix the new faults". ADRs 0006, 0007 and 0021 extended.
- **A price below ₹1 is refused** on every way in, and the nightly check reports one (CO-08, ADR 0007).
- **No customer's name, email or street reaches the log or Sentry** when the database refuses something: Medusa now writes through our filter, `src/lib/safe-logger.ts` (rule 10).
- Only invited people can register as staff · the fourth letter of a PAN is checked (CO-16) · weak secrets are refused on staging too · `docs/secret-keys.md` says what `COOKIE_SECRET` really holds.
- Findings 1 to 3 came into `main` with Phase 6. `review-phase1-5.spec.ts` starts its payments on Phase 6's route now and is green; it guards the corrections.
- Both together, before the merge: 447 of 448 integration tests (the one was that test on the old route), and the attacks of the audit once more on the running shop: all stopped.

### Audit of Phases 1 to 5 (25 Dec 2026)
Gate C.4 for each phase and review C.5, on `main` (`41f6ba7`): `docs/reviews/phase-1-5-audit.md`. No shop code was changed.
- **Verdicts:** Phase 1 passed. 2A failed as before (domain and owner steps). 3, 4 and 5 failed on new points.
- **Two blockers and one critical fault** in coupons and totals (T33, T35), found in the Phase 6 review too and corrected on its branch. `review-phase1-5.spec.ts` showed them until
  that was merged (see above).
- **New, corrected afterwards (see above):** a price of ₹0 or below is accepted in admin; names, emails and streets reach the log when the database refuses something.
- Never run two test runs at the same time: they share one Redis queue and take each other's messages.

### Phase 5 gate (23 Dec 2026): first run FAILED on one point
`docs/reviews/phase-5-gate.md`. Everything that decides a rupee passes. Open: five values of `docs/decisions.md` Part 3 aren't settings
(four login values, the apology coupon). The owner asked to build them: see "Fixes after the gate" above.

### Phase 5, Task 5.6 · One correct total (23 Dec 2026)
ADR 0023, formula with three examples for the owner and CA: `docs/pricing.md`. CO-08, CO-15, CT-04, CT-05, CT-08, T33 at API level.
- **One calculation on the server** for pieces, coupon, online saving, delivery, gift wrap, COD fee and the GST inside. The cart, the
  checkout, the COD and PAN rules and the start of a payment use it. It adds up in two ways; if they ever differ, nobody is charged.
- **If something changes, the customer sees it before paying:** "The price of … changed from ₹449 to ₹459." The payment is refused
  until the new total was on the page. Sold out, less stock or no longer sold: said by name, and nobody can pay for it.
- **A price or total sent by the browser is refused and noted** (names of the fields only). The owner gets an alert if one
  visitor does it often.
- **Gift wrap with a card** (up to 200 characters) works, but isn't offered until the owner sets a price in Shop settings. Staff
  see the card at the order. The export, "Delete my data" and the 30-day clean-up cover it. The button comes in Phase 13.
- Coupons: one that ends while a customer is paying still counts for them. Trying again doesn't make it last longer.
- **For Phase 6:** the Razorpay order is made for `grand_total_paise`, not Medusa's own total; list in ADR 0023.
- Test helper repaired: it could read an older login code when a message arrived exactly on a whole second. The login was right.
- **Found and fixed when closing the task:** (1) the small cart in the header showed Medusa's amount without GST; now ours,
  inclusive of GST. (2) The shop didn't pass on the visitor's address for coupons, totals and orders, so on the live server all
  customers would have shared one limit and looked like one buyer to the order checks. (3) A piece whose price was just deleted
  could still be paid at the old price for a moment; now it can't be bought. (4) Several looks at a cart at
  the same moment (two tabs) could answer with an error on a busy server, because Medusa waits only 2 seconds for its lock; now
  we look again. Each fix has a test, except (1) and (2), which were tried in a browser.
- **GitHub's check was red from Task 5.2 to here and wasn't noticed:** one missing type in `seed-base.ts`, hidden on machines where
  Medusa has run. The shop itself worked. Fixed; looking at GitHub after every push is now a rule in CLAUDE.md.
- One small test tool added (fast-check, approved), two new tables. Test results: backend unit 650 passed · shared 186 ·
  coming-soon 72 · database 3 · all 24 backend test files (256) · shop browser tests 22 (Cloudflare's robot check imitated) ·
  scripts, pins, audit, format OK · backend build OK · price changed during a checkout in a real browser: refused, shown, then paid.

### Phase 5, Task 5.5 · Coupons and the saving for paying online (23 Dec 2026)
ADR 0022. OF-01, OF-02, OF-03 (API), CT-03, CO-13, PD-16 (API), AD-08 (coupons), T08 and T35 at API level.
- **New admin page Promotions → Coupons:** % off, ₹ off, free delivery, buy some get some free; with minimum order, categories,
  first order, online payment only, uses per customer and in total, start and end. Shows how often each one was used.
  Differs from the plan: Medusa's own "create promotion" form is closed, because it doesn't know these conditions.
- **One coupon per order,** plus the saving for paying online. That saving is only given for online payment.
- **The last use of a coupon can't be paid for twice.** It is held when the payment starts. Six customers at the same moment:
  exactly one got it (without the lock three did, tried on purpose). A payment that fails gives it back (called from Phase 6).
- **Clear messages:** ended, not started, how much is missing, wrong pieces, already used, used up. If a coupon stops fitting,
  the customer sees the new total before paying.
- **No false urgency:** the end of a coupon can only be moved to earlier. The shop only gets an end time if there is one.
- The simple coupon box in the shop uses this. The list of offers and the countdown come with the design in Phase 13.
- "Delete my data" and the export cover coupons. Unused choices go after 30 days.
- **For Phase 6:** `holdCoupon` where the stock is held, `releaseCoupon` after a failed payment, never refuse a paid order.
- No new packages; two new tables. Test results: backend unit 629 passed · shared 186 · coming-soon 72 · all 23 backend test files ·
  shop browser tests 22 (Cloudflare's robot check imitated) · scripts, pins, audit, format OK · backend build OK · coupon made in admin and used in the shop's cart in a
  real browser.

### Phase 5, Task 5.4 · Cash on delivery, PAN and orders to check (23 Dec 2026)
ADR 0021. CO-07, CO-16, AD-17 (reasons), PD-09 (COD), T13 at API level.
- **COD is offered** up to ₹5,000 (pieces + delivery, before the COD fee), where the pincode isn't blocked and the customer has
  fewer than 2 refused parcels. **Never at ₹2,00,000 or more**, even with a wrong setting. Each "no" has a sentence for the customer.
- **New admin page "COD blocks":** staff block a mobile number or an account, with a reason, and can allow it again.
- **PAN above ₹2,00,000:** payment waits for it. Stored encrypted; staff see `AB*******F` on the order.
- **No PAN:** the customer says so and the order gets a reason to be held. **Form 97 itself isn't built:** the official text
  couldn't be opened from the build environment. Question Q16 for the CA.
- **Reasons to check an order** are worked out (high value, first cash order, third order in a day, blocked pincode, no PAN).
  Holding the order and the alert follow in Phase 6, counting refused parcels in Phase 9.
- "Delete my data" removes it all, except the PAN of an order (tax records). Hashes go after 2 days, unused PANs after 7.
- **New secret `DATA_ENCRYPTION_KEY`:** nothing to do locally; for the live server read `docs/secret-keys.md`.
- **Until Phase 13** the checkout page has no PAN field, so an order above ₹2,00,000 can't be paid there.
- No new packages; five new tables. Test results: backend unit 556 passed · shared 186 · coming-soon 72 · all 22 backend test
  files · scripts, pins, audit, format OK · backend build OK · COD blocks page tried in a real browser.

### Phase 5, Task 5.3 · Delivery options, fees and dates (23 Dec 2026)
ADR 0020. CO-05, CT-06 (data), PD-09 (dates and same-day), AD-13 (delivery times, holidays).
- **Standard delivery:** ₹79, free from ₹999 after coupons; the fee in the cart changes at once when pieces or coupons change.
- **Same-day delivery in NCR:** ₹149, for listed pincodes and pieces on the shelf; next-day after 1 pm. Hidden until the owner
  enters pincodes in Shop settings.
- **"Delivery by …":** the later end of 3–7 working days, without Sundays and holidays; made-to-order days come on top.
- **New in Shop settings:** dispatch and courier days, holidays (26 Jan, 15 Aug, 2 Oct to start with; add Diwali and others),
  pincodes we can't deliver to.
- **Our own estimate, not a courier's answer,** until Shiprocket in Phase 9. For the shop's pages: `GET /store/carts/:id/delivery`,
  and dates in `GET /store/pincode/:pin` (no longer cached). The design follows in Phase 13.
- **Existing databases:** `pnpm db:seed` once (`pnpm dev:up` does it) creates the two delivery options.
- A mistake found by the tests and fixed before the commit: text that isn't an amount was read as ₹0 in the new rounding helper.
- No new packages, no new tables. Test results: backend unit 527 passed · shared 186 · coming-soon 72 · all 21 backend test
  files (5 new tests) · scripts, pins, audit, format OK · backend build OK. Not tried by hand in a browser this time.

### Phase 5, Task 5.2 · GST (23 Dec 2026)
ADR 0019. AD-05 (tax part), AD-13 (tax settings), T15 (tax part; the invoice in 8.1).
- **GST per line in whole paise,** after the discount: taxable value, tax, and CGST + SGST in Delhi or IGST elsewhere. The
  lines always add up to the total. The delivery pincode decides the state. Prices for customers don't change.
- Each product uses its own rate and HSN code. **New in Shop settings: "GST on extra charges"** for shipping, COD fee and
  gift wrap (3% and 7117 until the CA confirms, Q4/Q13).
- Medusa's carts and orders now show the right kind of tax through our provider (`tp_gst_india`). Its own tax totals have parts
  of a paisa, so they are never used for charging or printing. The amounts reach the customer in 5.6.
- **Existing databases:** run `pnpm db:seed` once (`pnpm dev:up` does it). It moves India's tax region to the new provider.
- For the CA as well: when a line's tax is an odd number of paise, CGST gets the extra one.
- No new packages, no new tables. Test results: backend unit 473 passed · shared 186 · coming-soon 72 · all 20 backend test
  files (7 new tests) · scripts, pins, audit, format OK · backend build OK · settings page tried in a real browser.

### Phase 5, Task 5.1 · Shop settings and emergency switches (23 Dec 2026)
ADR 0018. AD-13, AD-22, GL-02 (API); T41 follows in Phase 11.
- **New admin page Shop settings:** emergency switches, announcement bar, shipping, COD, online payment, returns, order
  checks, catalogue. Defaults from `docs/decisions.md` Part 3. "Last changes" shows who changed what, old → new.
- **Works on the server now:** closing checkout or online payment refuses new payments at once, with a plain message.
  **Saved, but not used yet:** COD and its rules (5.4), shipping fees (5.3), prepaid saving (5.5), hidden ways to pay (6),
  return and order-check values (their own phases).
- **The law can't be switched off:** COD stays below ₹2,00,000, PAN above ₹2,00,000 is fixed. Two people can't overwrite
  each other's changes.
- `GET /store/settings` for the shop's pages (from Redis, dropped at once after a change). Pincode lists and fraud limits
  are not shown. The Phase 3 catalogue values (stock buffer, "Only N left", New, Bestselling) are now changed here too.
- Every staff login can use the page until roles exist (Phase 11).
- Test changed on purpose: `listing.spec.ts` counts 4 queries instead of 3 (the settings), still the same for 1 and 48 pieces.
- Migration tried forward, back and forward. Page tried in a real browser, also at phone width. No new packages.
- Test results: backend unit 442 passed · shared 186 · coming-soon 72 · all 19 integration files (9 new tests) · scripts,
  pins, audit OK · backend build OK. Not run: the storefront's browser tests (no storefront change).

### Phase 4 · Fixes after the gate (23 Dec 2026)
All 16 findings of `docs/reviews/phase-4-gate.md`. AC-01, AC-04, AC-05, CO-02, CO-09, TR-01, T21, T25, T34, T37. ADRs 0002, 0014, 0017.
- **Links can't open a stranger's cart any more.** The starter's pages for shopping robots (UCP) are gone. The storefront no
  longer keeps customer or cart data in its shared cache, and logging out also forgets the last order and the pincode.
- **Changing the login email or number** needs a code from the present one first. The earlier one gets a message, and all
  other devices are logged out. A crash in the first login, or while changing, no longer leaves a broken account.
- **Offers by email for guests** count only after a yes in an email we send; the same link stops them (new page `/offers`).
  Offers on WhatsApp need a login. **Owner's rule:** a guest order is a customer's own only if they proved its email and
  its phone number. Others don't block a deletion, and the data copy shows only number, date and status.
- **Deleting an account** now also covers payment records, earlier emails and guest orders still on their way (emptied
  once delivered). Messages to other people stay.
- **Code limits** count per purpose, treat "name+word" addresses as one person, and keep a tenth of the day for customers
  who are logged in. The order-tracking limit works for IPv6.
- Self-review found 3 more problems in these fixes, all fixed: two email changes at the same moment could remove both logins
  (now one at a time, with a test); one failing clean-up could hold up the others; an unusual email at checkout gave a
  server error.
- **Tests changed on purpose, because the rule changed:** guest consent (needs the emailed yes), a guest order with the
  same email (no longer blocks), changing the email (two codes), the shape of the data copy. C1 and C2 look for *any* storefront
  page that opens a cart from a link; browser tests check it from outside. Made-up phone numbers no longer repeat in a test file.
- New setting `STOREFRONT_URL` (`.env.example`). Three migrations, tried forward, back and forward. One more WhatsApp text
  for Meta (`docs/whatsapp-templates.md`, 19).
- If the shop ran on your computer before: delete the folder `apps/storefront/.next` once; it can hold old test data.

### Phase 4, Task 4.5 · Consent, preferences and account deletion (22 Dec 2026)
ADR 0017. AC-04, AC-05, GL-06, HM-11, CO-09 (APIs), PRD §18, §19, §20, T25 (API level).
- **Consent:** every yes and no is kept with time, place and version of the privacy notice, and can't be changed later.
  Nothing on record means no. Agreeing needs the notice that was shown; withdrawing needs nothing.
- **Marketing by email and WhatsApp** is switched per customer; cookie choices belong to the browser; the box at checkout
  also works for guests. The screens and the cookie banner come in Phase 13.
- **Delete my account and data:** confirmed with a code, logged out everywhere, then done in the queue. An order that is
  still open stops it, and the customer is told which one and why. A confirmation follows.
- **What stays on an order:** number, date, items, amounts, state and GST state code. Name, phone, email and address go.
- **Copy of my data** as a JSON file. **Nightly clean-up** with one list of keeping times: the message log works now, server
  logs, return photos and bank details follow in Phases 7 and 8.
- The T25 test searches **every table**. It found three places where Medusa kept the address (corrected addresses, the list
  of order changes, parcel addresses); all are emptied now.
- **Assumptions made while the owner was away (please confirm):**
  1. Deletion starts at once; there is no waiting period to change one's mind.
  2. ~~Guest purchases with the same email count as open orders~~: changed on 23 Dec 2026, see above.
  3. An unticked marketing box at checkout is not a withdrawal of an earlier yes.
  4. The privacy notice has the version 2026-12-22, the day the owner approved it.
  5. The sign-up for new arrivals uses a login code, so nobody can sign up somebody else.
- **For later phases:** the invoice needs its own copy of name and address (8), and deletion must wait for it. Open refunds
  and returns must also stop a deletion (7, 8). After restoring a backup, newer deletions must be repeated (14). Medusa's log
  of finished checkouts holds the address up to 3 days, then empties itself.
- The privacy policy says the identity code goes to the "registered phone number"; it now also goes to the email. The
  wording is owner-approved, so it was not changed: please confirm or have the lawyer adjust it.
- Two more WhatsApp texts to submit to Meta in Phase 10 (`docs/whatsapp-templates.md`, 17 and 18).
- Test results: backend unit 378 passed · shared 186 · coming-soon 72 · integration 3 + 173 (26 new) ·
  scripts, pins, audit OK · migrations rolled back and forward · both builds OK.

### Phase 4, Task 4.4 · Addresses and pincodes (22 Dec 2026)
ADR 0016. CO-03, CO-04, PD-09 (lookup and remembered pincode), PRD §18, §19.
- **Pincode first:** it fills in city and state from India Post's list in our own database; no outside service. The
  state always comes from the pincode, the city can be changed. The pincode is remembered for the visit.
- **Only a sample of 10 pincodes is loaded.** The owner downloads the full list by hand (data.gov.in asks robots to stay
  away). The import was tried with a made-up file of 152,000 post offices: 13 seconds.
- **Address rules** are the same in browser and server, with one plain sentence per field. They apply to saved addresses
  and to delivery and billing addresses of a cart. India only; the last name is optional; landmark is kept too.
- **One default address** per customer; checkout starts with it. **An order keeps its own copy:** changing or deleting the
  saved address later changes nothing on the order (tested).
- Delivery possible, COD and same-day answer "not known" until Phases 9 and 5.
- The storefront's five address forms are now one (plain look; design in Phase 13). Trying it in a real browser found and
  fixed one bug: a new pincode on a saved address kept the old city.
- Test changes: phone tests moved to `packages/shared`; test addresses got an area, which is now required.
- Not checked against the source: GST state codes (CA, Q13), the licence text and the real pincode file.
- For Phase 6: the checkout must refuse an order without an address (Medusa doesn't).
- Test results: backend unit 367 passed · shared 186 · coming-soon 72 · integration 3 + 147 (12 new) · browser smoke 6 ·
  scripts, pins, audit OK · both builds OK.

### Phase 4, Task 4.3 · Ownership checks (22 Dec 2026)
ADR 0015. PRD §12, §10 promise 4, TR-01 (API), T34.
- **Every shop route is closed unless it is in one table** (`src/api/_guards/access.ts`), also Medusa's own. Ids are
  checked before the route runs; "not yours" and "doesn't exist" get the same 404.
- **Holes found in Medusa and closed** (each tried first): orders and carts opened by id alone; a stranger's address
  could be read and changed by its id; order transfer showed the whole order; the returns route let the browser set the
  price. Order transfer (also its storefront pages) and Medusa's returns are off; our own returns come in Phase 8.
- **Guests** open their order for 30 minutes after buying, or after a tracking code. "Track order" shows only the status
  with order number and phone. The code goes to the order's email until WhatsApp login is on.
- **Attempts are logged** without ids or personal data; 20 in an hour from one network alert the owner.
- **Sweep test** reads the route list from the running shop, so new routes are covered by themselves.
- Tried in a real browser: guest checkout, thank-you page, and the same link in a second browser (nothing personal).
- Until Phase 5 the order number is Medusa's own (1, 2, 3 …) and the status is placed, shipped, delivered or cancelled.
- Test results: backend unit 371 passed · shared 142 · coming-soon 72 · integration 3 + 135 (21 new) · scripts, pins,
  audit OK. The sweep test was also proven by breaking the guard on purpose: it failed at once.

### Phase 4, Task 4.2 · Login with a code (22 Dec 2026)
ADR 0014. AC-01, CO-02, T21, T37. Customers log in with a 6-digit code instead of a password.
- **Email login works.** WhatsApp login is built and tested, but switched off until Phase 10 (admin, Login codes).
- **Limits** as decided: 3 codes in 10 minutes and 10 a day per person, 20 an hour per internet address, 300 emails and
  500 WhatsApp codes a day. The owner gets one alert when an address or a day's limit is used up.
- **Logged in for 30 days.** Logging out, on one device or all, works at once. Password sign-up is closed for customers;
  staff log in as before.
- The guest cart comes along. A phone or email is added to an account only after a code.
- New admin page **Login codes**; new settings module that keeps every change. No new packages.
- The storefront has a plain working login page. "Log out of all devices", adding a phone and the design: Phase 13.
- Limits are counted in PostgreSQL, not Redis as the task said: a Redis client would have been a new package.
- Tried in a real browser with Cloudflare's real test service. Test results: backend unit 365 passed · shared 142 · coming-soon 72 ·
  integration 3 + 114 (42 new) · scripts, pins, audit OK.
- Accepted one new audit warning (axios, published today, only in Medusa's statistics and test tools), re-check by
  31 Jan 2027: `audit-allowlist.json`.
- Cloud sessions for this repository now use the environment "shiwa-website", which also allows Cloudflare's Turnstile
  and documentation and data.gov.in.

### Phase 4, Task 4.1 · Message sender (22 Dec 2026)
ADR 0013. Messages to customers go through the queue: `queueMessage()` in `src/messaging/queue.ts`.
- **Email** is real (SMTP settings). **WhatsApp** messages go to the test inbox (http://localhost:8025) until Phase 10.
- Sent once, also when queued 10 times at the same moment. 3 tries for a temporary problem. If nobody can tell whether a
  message went out, it is not sent again. The owner gets a Telegram alert when a message fails.
- New table `message_log`: never the text or code, and only masked receivers (a database rule). What waits in Redis is
  encrypted.
- The live shop refuses to start while messages go to the test inbox (tried by hand with `APP_ENV=production`).
- New settings: `WHATSAPP_PROVIDER` (`console` or `off`), `TEST_INBOX_HOST`, `TEST_INBOX_PORT`. No new packages.
- Test results: backend unit 313 passed · shared 142 · coming-soon 72 · integration 3 + 72 (21 new) · scripts, pins, audit OK.
- Found in Medusa 2.25.1 while planning: no phone-code login; `GET /store/orders/:id` answers anyone who knows the id
  (Task 4.3); customers can sign up with email and password (closed in Task 4.2).

### Phase 3 · Tasks 3.1–3.6 (22 Dec 2026)
Branch `claude/blissful-ride-dgmyzm`, commits `0dd7f8c` and `17368c3`, then the records. ADRs 0007–0011. The owner was
away, so plans and choices are in the ADRs instead of waiting for approval.
- **3.1** Module `jewellery` with database checks; selling price ≤ MRP on every way in; admin box "Jewellery details".
- **3.2** 8 categories with 33 sub-categories, 19 rule-based collections, code counter, automatic 301s, admin page Redirects.
- **3.3** Import (CSV + ZIP, storage folder or local folder) with dry run, one undoable workflow per product, progress,
  export, "Duplicate product", admin page Import catalogue, `pnpm catalogue:import` / `catalogue:export`.
- **3.4** Price history that compares instead of listening, prior price, warning for an MRP raised before a sale.
- **3.5** `GET /store/catalog/products` (filters, counts, sorting, badges), product page data, menu, collections.
- **3.6** `GET /store/search`, `/suggest`, `/popular`, `/clicks`, admin page Search words.

Import of `catalogue/sample/products-dummy.csv`: check "Create 20, errors 0" with no product written, then
"created 20", then a second run "unchanged 20". All 20 warnings are "no video link".

**Self-review (22 Dec 2026, commit `1edd5ef`)**, faults 1–3 and 5 proven by a failing test before the fix:
1. An import could put back stock sold between the check and the confirmation. Now the live count stays; a real
   conflict refuses the row.
2. Two workers on one import reported saved pieces as "failed". Now one worker at a time.
3. Two imports could be confirmed at the same moment. Now one.
4. An ended sale could be opened again above a lowered MRP. Now refused, and a nightly alert reports such prices.
5. A sheet over 5 MB was read into memory before it was refused.

Accepted for now: replaced photos stay in the storage as unused files; an unconfirmed import can't be started after 7
days; the export doesn't protect against formulas typed into product texts by an admin; the search limit counts per
server process.

Test results: backend unit 267 passed · shared 138 · integration 3 + 51 · scripts 21 · storefront smoke 6 (with the
machine's own Chromium). Speed with 2,000 products (p95): listing 65–137 ms, search 51–87 ms, suggest
49–112 ms (targets 300 / 300 / 150), depending on how busy the machine was. The admin
screens were clicked through in a real browser.

**Phase gate, first run (22 Dec 2026, commit `a8c7f09`): failed on one item.** Checked on an empty database with the real server:
- [x] `jewellery` module with all §18 fields, linked to products and variants; real-metal fields exist, 0 rows
- [x] Categories, styles, occasions and filter values from §13 seeded idempotently
- [x] Product code generator and validator, URL handles, 301 table
- [x] CSV import: report, dry run, idempotent re-import, photos to S3 storage (stand-in; real R2 not yet)
- [x] Price history on every change; `prior_price_30d` with any discount
- [x] Store API: all §13 filters and sorts, sold out last, real stock, disclosure line
- [x] Search API: T01, T02, suggestions, zero-result log (SR-06)
- [x] 20 products (dummy ones, accepted by the owner) imported locally, photos in R2 under the dev prefix (23 Dec 2026)

**GATE PASSED on 23 Dec 2026 (IST)**, once the last item was proven on the owner's laptop (see below). Dummy products count
until Phase 13 (decision 0-g).

**Owner's steps rehearsed (22 Dec 2026):** fresh download of `main`, `.env`, `pnpm dev:up` (under 2 minutes in the cloud),
`pnpm storage:test` (local and S3 stand-in), `pnpm catalogue:import` twice through Docker (created 20, unchanged 20,
100 photos under `dev/products/`).

To look at: Dependabot reports `cron-parser` 4.9.0 (moderate, through Medusa's `node-schedule`; older than Phase 3).

**Owner's check (22 Dec 2026, on the owner's Windows laptop, reported by the owner):** all three points are settled.
1. Real R2, **corrected on 23 Dec 2026**: the first note said this had passed, but `.env` still had `FILE_STORAGE=local`
   and all 100 photos were on the laptop. The owner then added the R2 keys and pasted the output: `pnpm storage:test` said
   "Photo storage works … the bucket shiva-jewel-dev, folder /dev/" (save, open, delete); after `pnpm dev:reset` and a
   new import, the database has 100 photos, all at the bucket's `r2.dev` address.
2. The owner accepts the dummy products until Phase 13.
3. Low-stock alert and stock change history (AD-02) go to Phase 11; category banner and texts (PL-06) to Phase 13.

The owner also confirmed the admin checks: Jewellery details, price change, price above MRP refused, import check,
Search words and Redirects.

**Local setup, learned on that laptop and on a clean copy:**
- Update in this order: `pnpm dev:down`, `git pull`, `pnpm install`, `pnpm dev:up`. With the shop still running,
  `dev:up` failed after an update (new migrations had not run), and `pnpm install` broke the shop and admin pages.
- Windows (WSL2, about 8 GB of memory): `.wslconfig` has `memory=5GB`, `swap=8GB` and `networkingMode=mirrored`.
  Without the last one Ubuntu had no internet.
- The shop's container came close to its 1.5 GB limit in normal browsing (1.31 GB). Raise it if the shop restarts.

**R2 test prepared (22 Dec 2026, ADR 0012):** `.env` can now switch local Docker to R2 (it was fixed to local), no ACL
header, `S3_PREFIX`, `pnpm storage:test`, corrected owner guide (part 2, steps 6–9).

Not verified: photos from R2's `incoming/` (tested with a stand-in). `pnpm catalogue:import` through Docker works
(clean copy and the owner's laptop, 22 Dec 2026). GitHub CI passed on this branch (run 50924442041).

Left for later phases, on purpose:
- Phase 11: AD-02 low-stock alert (11.4) and stock change history (11.2). Phases 11.4 and 13: PL-06 banner and texts.
- Phase 5 and 6: cart and reservations must apply the bestseller stock buffer; `src/catalogue/settings.ts` moves to
  the settings module.
- Phase 13: storefront uses these routes, answers old addresses with the 301, and listens to `catalogue.revalidate`.
- Phase 2B: set `CATALOGUE_IMPORT_DIR` and `TRUSTED_IP_HEADER` on the server (also for the storefront, same name; our
  proxy must overwrite it on both), and the real Turnstile keys. The live shop refuses to start without them.
- Phase 11: only the owner role may import, export and change prices.

### Phase 2A · Task closer and self-review (22 Dec 2026)
Fixes from the strict review (each with tests or a hand check):
- `/health/ready` failure logs now go through the scrubber (driver errors can name hosts, users or addresses).
- Scrubber also removes user:password inside URLs, Telegram bot tokens and IPv4 addresses (62 tests, 100%).
- Owner-facing times (test alert, test email) shown in IST, "23 Dec 2026, 14:05 IST" (`src/lib/time.ts`, rule 12).
- Alert rate limiter forgets expired incidents (memory can't grow with order-number keys).
- Webhook gate refuses bodies over 1 MB (413), checked by hand; gate probe still passes.
- Tunnel output lists Cashfree too, matching the guide.
Checks: `pnpm check` 8/8; unit backend 194, shared 62, coming-soon 72; integration Vitest 3 + Jest 7; E2E 6/6;
scripts 21; format, pins, trace, audit OK; gitleaks: no leaks in the Phase 2A commits.

### Phase 2A · Tasks 2A.1–2A.5 (21 Dec 2026)
Commits `604c985` (live-key guard, coming-soon site), `6f6fa80` (Gmail SMTP, tunnel gate, readiness),
`1dc7179` (Sentry, Telegram, storefront health), then the guides and records. ADR 0006.
- **2A.1** `infra/cloudflare/README-2A.md`: Cloudflare account without a domain, free-plan limits (⚑ = verify),
  R2 buckets `shiva-jewel-{dev,media,private,backups}` with bucket-scoped keys, Turnstile (test keys), Pages,
  Sentry, Telegram, UptimeRobot, final checks, and "Connect the domain (do this last)".
- **2A.2** `apps/coming-soon`: static site from `content/site.json` + `content/policies/*.md`; LAWYER/owner notes
  removed; footer with seller details; CSP/HSTS `_headers`; robots and sitemap; preview builds mark dummies and
  are `noindex`; the live build refuses `[DUMMY]` values. 72 tests. The Pages build command was tested from a
  clean copy.
- **2A.3** Email via nodemailer: Mailpit locally, Gmail SMTP when configured; `pnpm email:test`;
  `infra/email/README.md` (app password, SPF/DKIM/DMARC check, later domain records).
- **2A.4** `APP_ENV` + live-key guard (backend won't start on development/staging with a live key); quick tunnel
  behind a Caddy gate that forwards only `^/hooks/[a-z0-9-]+$`; `pnpm tunnel:up` probes 11 paths and stops the
  tunnel on any leak; `/hooks/ping`.
- **2A.5** `/health/ready` (DB, Redis, migration scripts; 503 without error details); storefront `/api/health`;
  Sentry on both apps (off in dev, all automatic data collection off, scrubber on every event, 5xx only on the
  backend, release = git SHA); Telegram owner alerts (levels, per-incident rate limit, hourly cap); `pnpm alert:test`.
- Also: Next.js 16.5 `agentRules`/`agentUpgrade` turned off so `next dev` stops writing AGENTS.md/CLAUDE.md into
  the storefront folder.
- Checks at the end: `pnpm check` 8/8; unit tests backend 191, shared 58 (100% coverage), coming-soon 72;
  integration Vitest 3 + Jest 7; E2E 6/6; scripts 21; format, pins and trace checks OK.

**Launch replacement plan (when the domain is connected, guide part 10):** the bare domain becomes the main
address with a `www` → bare 301; until the server exists it points at Pages, then moves to the server in Phase 2B
(Pages stays as a backup copy of the policy pages); `media.<domain>` for R2; fixed `dev-api.<domain>` tunnel;
webhook WAF skip rule; KYC dashboards updated to the domain.

**Reminder · DMARC:** when the domain is connected, publish DMARC at `p=none`, read the reports for 2–4 weeks,
then move to `p=quarantine` (`infra/email/README.md`).

**Notes**
- The terms policy section "10. Limitation of liability" has no text yet, so the build leaves it out (warning in
  every build). The lawyer should supply it.
- Sentry source maps for browser errors are deferred to Phase 12 (needs an auth token in the build).
- Alert rate limits are per process until the BullMQ queue exists (Phase 5).


### Phase 1 · Task closer review of Tasks 1.2–1.5 (21 Dec 2026)
- Full check from a fresh `git clone` of the pushed branch: install, `pnpm check` 6/6, `format:check`, `pnpm test`
  (shared 5, backend 118), script tests 6/6, trace + Python 46 tests, `audit:check` 0 blocking; `dev:reset` +
  `dev:up` in 1 min 28 s; `test:integration` (2 Vitest + 2 Jest) and `test:e2e` (4) all passed.
- Review findings fixed:
  1. **High: unpaid orders were possible.** The seed gave the India region Medusa's `pp_system_default` provider,
     which approves payments by itself. The region now has no payment provider until Razorpay (Phase 2A); the seed
     also removes it from older databases. Test: `seed-base.spec.ts` "leaves the region with no payment provider"
     (shown failing without the fix). Until Phase 2A, checkout can't be completed locally; that is intended.
  2. **Medium: weak secrets accepted in production.** `secretEnv` now refuses short or fake `JWT_SECRET` /
     `COOKIE_SECRET` when `NODE_ENV=production` (8 tests; a production start with dev values is refused). CI makes
     random secrets per run.
  3. **Medium: two starter demo routes** (`/store/custom`, `/admin/custom`) with no input validation (rule 8): deleted.
  4. **Low: missing assertion** that the stock location is linked to manual fulfilment: added.
- Reviewed, nothing to fix: money (BigInt maths, no float, all edge cases tested), race helper and demo, msw
  blocking, logging (no secrets printed; the seed prints only the publishable key, which is public by design),
  SQL in `scripts/dev.mjs` (only a validated email is interpolated), Docker ports (all 127.0.0.1).
- Ownership checks and Razorpay/Shiprocket/Meta: none of this code yet (Phases 2A+).
- **Owner decision (21 Dec 2026): no branch protection on `main` for now.** `docs/github-setup.md` stays ready.

### Phase 1, Task 1.5 · CI on GitHub (21 Dec 2026)
- `.github/workflows/ci.yml`, three jobs: (1) check, formatting, unit tests with coverage, script tests, trace and
  Python checks, dependency audit; (2) gitleaks 8.30.1 secret scan of the new commits (checksum-checked download);
  (3) integration tests with Postgres 17 and Redis 7.4 service containers, both builds (backend started for the
  storefront build), and the Playwright smoke test on `main` or pull requests labelled `e2e`.
  Frozen lockfile, pnpm cache, cancel-in-progress, read-only token, every action pinned by SHA. Passes actionlint.
- `pnpm audit:check` (`scripts/audit-check.mjs`, 6 tests): fails on high/critical advisories not in
  `audit-allowlist.json` or past their review date. Two patched versions are forced with pnpm overrides
  (brace-expansion 1.1.20, follow-redirects 1.16.3). **21 tar advisories accepted until 21 Mar 2027**: tar is
  only used by Medusa's build tooling, and the fix needs tar 8, which that tooling doesn't support. To review
  when Medusa is upgraded.
- gitleaks over the whole history (8 commits): no leaks.
- `.github/dependabot.yml`: weekly on Mondays, grouped; Medusa packages in their own group; never auto-merged.
  `.github/pull_request_template.md` (checklist), `.github/CODEOWNERS`, `docs/github-setup.md` (owner's clicks).
- Medusa telemetry: the env flag only stops new events; `medusa telemetry --disable` once per laptop (README, ADR 0002).
- **Proof on GitHub:** CI run 50807466007 on this branch, all green: checks 48 s, secret scan 5 s, integration +
  builds 77 s (about 2 minutes of the monthly budget per push). E2E was skipped as designed (not `main`, no label);
  it first runs in CI on `main` or a PR labelled `e2e`. The first run (50806989478) caught a real bug: typecheck
  failed on a fresh checkout because the starter's config demanded the storefront key; fixed.

### Phase 1, Task 1.4 · Testing foundation (21 Dec 2026)
- **Money** (`apps/backend/src/lib/money.ts`, written test-first, ADR 0003): whole paise everywhere in our code;
  `toPaise`, `fromPaise`, `formatINR` (₹1,24,999), `gstFromInclusive` (round(price × rate ÷ (100 + rate)), halves
  away from zero, BigInt maths), `splitInclusive`, and converters for Medusa's decimal-rupee `BigNumber`.
  Anything that is not a whole paisa throws. 92 tests, **100% coverage** (lines, branches, functions), enforced.
- **Runners** (ADR 0004): Vitest 5.1.2 for unit tests (backend + `packages/shared`), Jest 29 with Medusa's
  official `@medusajs/test-utils` for Medusa integration tests, Playwright 1.66.1 for the browser.
  `pnpm test`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm test:all`.
- **Integration tests on real Postgres/Redis**: the base seed run twice creates everything once (idempotent) and
  the store API returns the India region in INR. Medusa's runner uses a throwaway database per file (dropped after);
  Redis database 1 keeps tests away from dev data.
- **Concurrency helper** (`tests/helpers/concurrency.ts`): N operations released together, plus a `checkpoint()` to
  force an interleaving. Demo on real Postgres: without a lock 10 buyers move the counter once; with
  `SELECT … FOR UPDATE` it reaches 10. Ran 5 times, stable. Ready for T07, T35, T36, T42.
- **Fake services**: msw 3 server; unit tests fail on any real network call. `tests/fixtures/razorpay/` and
  `shiprocket/` hold READMEs only: no payload is written from memory.
- **Playwright** smoke test: home page on Pixel 7 and desktop, trace off. 4 passed.
- Unit tests for `env.ts` (settings) and `resolveBackendUrl` (`packages/shared`, 100% coverage).
- Results: `pnpm check` 6/6; `pnpm test` 123 passed; `pnpm test:integration` 4 passed; `pnpm test:e2e` 4 passed;
  backend build OK (test files are kept out of it via `tsconfig.test.json`).
- Things learned and recorded: msw 3 renamed `onUnhandledRequest` to `onUnhandledFrame`; Medusa's test runner turns
  on SSL unless the database host is `localhost`; the storefront shows the India pages at `/` without redirecting.

### Phase 1, Task 1.3 · Local Docker environment (21 Dec 2026)
- `docker-compose.dev.yml` + `scripts/dev.mjs`: `pnpm dev:up`, `dev:down`, `dev:reset` (asks for "yes"),
  `db:migrate`, `db:seed`, `logs`. Postgres 17.12 (main + `medusa_test` database), Redis 7.4.12 (appendonly),
  Mailpit 1.35.1, backend with hot reload and migrations on start, storefront with `next dev`. ADR 0005.
- Images pinned by digest; all ports on 127.0.0.1 only; nothing runs as root; memory limits fit 6 GB.
- `pnpm dev:up` also seeds the base data, creates a fake local admin (`admin@example.com`) and writes the
  storefront's key into the gitignored `apps/storefront/.env.local`.
- Root `.env.example` (fake values, every line explained). README "How to start" and CLAUDE.md commands updated.
- **Proof** (from a clean copy with no packages and no `.env`): `pnpm dev:up` ready in 1 min 23 s; admin login and
  the India region shown; storefront home page loads (desktop and mobile); backend and storefront hot reload work;
  a second seed changes nothing; `dev:reset` deletes nothing without "yes". Screenshots: `docs/evidence/task-1.3/`.
- Fixes found while proving it: the storefront's server now reaches the backend by its Docker name
  (`packages/shared` `resolveBackendUrl`, unit tests come with Vitest in Task 1.4); admin hot reload on a fixed port;
  `next-env.d.ts` is no longer committed (Next rewrites it), and `typecheck` creates it with `next typegen`.
- Claude's cloud machine needs its proxy certificate inside Docker; that lives in a gitignored
  `docker-compose.dev.override.yml` and is not needed on the owner's computer.

### Phase 1, Task 1.2 · Monorepo (21 Dec 2026)
- Generated with the official `create-medusa-app@2.25.1` (Medusa backend + Next.js starter), copied in without its
  demo data (the Europe demo seed and demo products are deleted), packages renamed `@shiva/*`.
- **Versions** (all pinned exactly, ADR 0002): Medusa 2.25.1, Next.js 16.5.1, React 19.3.1, TypeScript 6.0.3,
  pnpm 10.28.0, Turborepo 2.10.12, Node ≥ 22.23.4, PostgreSQL 17, Redis 7.4.
  **Change from the approved plan:** the plan said Next 15.3.9; the official starter ships 16.5.1, and the approval
  said to keep the starter's version, so 16.5.1 is used.
- `pnpm check` runs typecheck + lint in all three packages (`apps/backend`, `apps/storefront`, `packages/shared`).
  Strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`) everywhere, no exceptions; the
  starter needed 20 small type fixes and 10 lint fixes. Storefront lint shows 28 warnings from the starter's own rules.
- `medusa-config.ts`: every setting from environment variables (`src/lib/env.ts`), Redis event bus / workflow
  engine / locking / caching (caching needs a beta flag, off), worker mode (default shared), files on R2 or local.
  Medusa's cloud plugin is off; telemetry is off.
- `src/scripts/seed-base.ts`: India region (INR, tax-inclusive prices, placeholder 3% GST until Task 5.2),
  "Website" sales channel and "Website storefront" publishable key (Medusa's defaults are renamed, not duplicated),
  "Najafgarh store" stock location linked to the channel and to manual fulfilment. Run twice on a fresh database:
  the second run changed nothing.
- `apps/backend/.env.example`, `apps/storefront/.env.example` with fake values and comments.
- Both apps build (`pnpm build`). The storefront build needs the backend running, because the sitemap is made at
  build time; CI will start the backend first (Task 1.5).
- Known debt (each fixed in the task that touches it): the storefront still has the starter's look, placeholder
  text and "Medusa" links (Phase 3); Stripe/Adyen UI code (Razorpay replaces it in Phase 2A); the starter's UCP routes;
  Next 16 asks to rename `middleware.ts` to `proxy.ts`.

### Phase 1, Task 1.1 · Repository skeleton (21 Dec 2026)
- `docs/prd/`: PRD v2.1 copied into 35 searchable files (cover, sections 01–28, appendices A–F) plus an index
  (`docs/prd/README.md`). Tables are markdown tables; diagrams, wireframes and the timeline are written out as lists.
  Checked: all 137 requirement IDs and T01–T42 are present; a word count against the PDF found nothing missing
  except repeated table headers, callout-title capitals and page footers.
- `docs/requirements-trace.md`: one row for each of the 137 requirement IDs (§14, §17) and T01–T42, with priority,
  PRD phase and build phase (from Prompt Book appendices D1/D2). The Phase 0 table is kept below them.
- `docs/tools/check_trace.py` (+17 tests): fails if the trace misses or duplicates an ID or a test, or has an unknown status.
- Task closer review (21 Dec 2026): fixed the status check, which accepted any word starting with an allowed status
  (for example "todone"); added tests for that and for an empty status. Secret-pattern scan of all 170 tracked files: 0 hits.
- `docs/adr/0000-template.md`, `docs/adr/0002-stack-and-versions.md` (placeholder for Task 1.2), ADR index.
- Root files: `.gitignore` (Node, Next, env files, coverage, Playwright reports), `.editorconfig`, `.nvmrc` (22),
  `README.md`, `LICENSE` ("Proprietary - owned by Shiva Jewel").
- `CLAUDE.md` kept as it is: it already contains all of Prompt Book C.1 plus the Phase 0 owner rules (checked line by line).
- Choices made in this task (no PRD ambiguity was found):
  - ADRs keep the 4-digit numbering of ADR 0001, so the Prompt Book's "ADR-001 stack" is **0002** and its
    "ADR-002 money" (Task 1.4) will be **0003**.
  - The §17 admin table has no phase column: its Must rows are shown as P1 in the trace. Tests have no priority in
    the PRD: they are shown as "Launch gate" because §22 makes "T01–T42 pass" a launch criterion (T23 is P2).
  - LICENSE uses "Shiva Jewel" until the legal name is known (Q6, Phase 2A).

### Phase 0 · Groundwork (PRD milestone M1): complete, 21 Dec 2026

#### Milestone checklist (from the Prompt Book)
- [x] Decisions 1–24 recorded in `docs/decisions.md` (Task 0.1). Partner signature still pending.
- [x] All accounts exist in the business's name; credentials in Bitwarden; 2FA on every account. *(Owner-reported. GitHub stays on the personal account by owner choice.)*
- [x] Razorpay, Shiprocket and Meta/WhatsApp applications submitted. *(Owner-reported. Razorpay may wait for the Phase 2A coming-soon site.)*
- [~] Policy drafts sent to the lawyer; ~12 WhatsApp templates plus the OTP template ready to submit. *(Drafts and 16 templates are ready. The lawyer is booked; the owner should confirm the drafts were sent.)*
- [x] Appendix D sheet filled for the first 20 products, with photos named by code. *(**Dummy** products 9001–9020 by owner choice; real products come later.)*

#### Done
- `docs/decisions.md` (+PDF): all 24 decisions agreed. 3: owner builds; 4: local-first until Phase 2B; 19: owner runs operations.
- `CLAUDE.md`: project rules for Claude.
- `content/policies/`: 8 policy drafts (DRAFT, with LAWYER: notes) and a placeholder list.
- `docs/whatsapp-templates.md`: 16 Meta templates (13 auth/utility for launch, 3 marketing for P2).
- `catalogue/`: CSV template, instructions, "ready" checklist, 20 dummy products with placeholder photos.
- `catalogue/tools/validate_catalogue.py`: sheet checker, with 29 tests (stdlib `unittest`). Review fixes on 21 Dec: no crash on a short row or a missing `--images` value; rejects a weight of `inf`/`nan` and a size listed twice in `stock_qty`.
- `docs/requirements-trace.md` and `docs/adr/0001` started.

#### Fix after the merge: Dependabot major upgrades undone (21 Dec 2026)
- After pull request #1, Dependabot pull requests #2–#4 were merged: Postgres 17.12→19.0, Redis 7.4.12→8.12.2,
  Node 22.23.5→26.15.1 (dev Dockerfile). Their CI was green but meaningless: CI still used Postgres 17, Redis 7.4
  and Node 22 from `.nvmrc`. Postgres 19 cannot open a database made by 17, so `pnpm dev:up` would have failed on
  existing data, and Node 26 is outside the `engines` range (`<23`). Cause: Task 1.5's Dependabot setup did not
  ignore major versions (a gap in Claude's work, not the owner's).
- Fix: the three merges reverted; Dependabot ignores semver-major for npm, docker and docker-compose; new
  `pnpm pins:check` (`scripts/check-pins.mjs`, 9 tests in `scripts/check-pins.test.mjs`) runs in CI and fails when
  CI images differ from `docker-compose.dev.yml`, the Dockerfile's Node differs from `.nvmrc` (now exact 22.23.5),
  or a major leaves 17/7/22. Shown failing with 6 problems on the merged `main`, passing after the fix.
- CI run 50838276917 on `main` was green on all 3 jobs, and the E2E smoke tests ran on GitHub for the first time (passed).
- Rule for the owner (also in `docs/github-setup.md`): ask Claude to review any Dependabot pull request before merging.

#### Owner choices (21 Dec 2026, after the gate)
- The repo stays **public**, so nothing private is ever committed (CLAUDE.md rule 11).
- GitHub stays on the owner's **personal account**. There is no organisation.
- Open questions are asked **only when the phase that needs them starts**.

## Next
Policy pages (22 Dec 2026): Claude drafted terms §10 "Limitation of liability" and answers to the 18 open policy points;
the owner approved them all. Applied to `content/policies/` (terms, cancellation, COD, contact, grievance, returns,
shipping, privacy; details in `docs/decisions.md` Part 0). Five points stay as hidden `LAWYER:` notes for a lawyer's
check. The coming-soon build has no empty sections now; its test checks section 10 is on the terms page (72 pass).
The live build now waits only for the domain.

Shop details filled in `content/site.json` (22 Dec 2026, owner's answers to Q6, Q7, Q11): legal name, Proprietorship,
GSTIN (check digit verified), full address, phone and WhatsApp, hours, map, Instagram and YouTube (tracking parts of the
shared links removed), consumer-care contact and grievance officer. Then support and grievance email (shivawebsite07@gmail.com),
open every day, and the GST legal name confirmed. Only `siteUrl` is still `[DUMMY]` (the domain is not chosen or bought
yet); the live build stops naming just that field. Coming-soon tests updated to the real details (72 pass). Terms §10
and the 18 open policy points: Claude's drafts approved by the owner (see below).

Dev-tool security updates (22 Dec 2026, after Dependabot alerts were turned on and listed 43 alerts; none in code the
running shop uses): pnpm overrides in the root `package.json` move cross-spawn 7.0.6→7.1.1 (1 critical, 2 high, Windows
only, via ESLint), js-yaml 3.15.1/4.3.1→3.15.2/4.3.2 (2 high), semver, ajv, terser, protobufjs, postcss-selector-parser
and brace-expansion to their patched versions; storefront `qs` 6.15.3→6.16.1. Only those packages changed in the
lockfile (checked); Medusa, Next.js and Sentry unchanged. Not done: minimatch 10.x (2 moderate) needs a major jump to 11,
left until its users move. The 22 `tar` alerts stay accepted in `audit-allowlist.json` (build tooling only).
`pnpm check`, unit tests (72/62/194), scripts 21, audit, pins and format pass locally; integration tests and builds
run in CI (Docker was not running in the session).

Dependabot pull request #6 (Node 22.24 in `docker/dev` only, which would fail `pnpm pins:check`) closed unmerged on 22 Dec 2026 at the owner's request. Node moves to a newer 22.x later in one change across `.nvmrc`, CI and every Dockerfile.

Full phase-by-phase checklist (done, paused, left, and the information needed from the owner): `docs/build-checklist.md`.

1. Owner: follow `infra/cloudflare/README-2A.md` parts 1–7 (and part 8 for the Pages site).
2. Owner: run `pnpm tunnel:up` and `pnpm alert:test` once on your computer (they can't run from the build sandbox).
3. Owner: try the import and the admin pages (`pnpm dev:up`, then admin → Import catalogue).
4. Owner: download the pincode file and load it once (`docs/pincode-list.md`).
5. Owner: new Razorpay test key into `.env` on your computer (`docs/owner-setup.md`, step 6), then `pnpm razorpay:check`.
6. Task 6.3 (webhooks).

## Open questions for the owner
They are in **`docs/later.md` part 2**, with the task that needs each one and the placeholder until then. Asked only when due
(owner instruction, 21 Dec 2026). What is already answered is in part 1 there and in `docs/decisions.md`: don't ask it again.

## Owner actions outside code
| Action | When | Status |
|---|---|---|
| Install Git, Node 22, pnpm, Docker (≥ 6 GB memory), GitHub CLI and Claude Code on your computer (Prompt Book Task 1.0) | Before Task 1.3 runs locally | Git, Node 22.23.5, pnpm and Docker done 22 Dec 2026 (Ubuntu in WSL2, 5 GB memory); GitHub CLI and Claude Code not confirmed |
| Branch protection on `main`, Dependabot alerts, `e2e` label: `docs/github-setup.md` | Owner chose "not now" (21 Dec 2026); before Phase 2B (first deploy) at the latest | Done 22 Dec 2026: ruleset `main` (active, default branch, no bypass): no deletion, no force push, pull request with 0 approvals, the 3 CI checks required and branch up to date. Dependabot security updates on (so alerts on). Actions settings (workflow permissions, fork approval) set by the owner; Claude can't read them from the session to confirm |
| Approve the accepted `tar` audit exception (build tooling only, `audit-allowlist.json`) | Before 21 Mar 2027 review date | Open |
| Lawyer: wording next to the prior price ("lowest price in the 30 days before the sale") | Before launch | Open |
| Confirm the policy drafts reached the lawyer | Start of Phase 2A | Done (21 Dec 2026) |
| Lawyer: text for terms §10 "Limitation of liability" | Before the coming-soon site goes live | Owner approved Claude's draft (22 Dec 2026); lawyer's check of 5 points recommended before launch |
| Phase 2A set-up on websites: Cloudflare, R2, Turnstile, Pages, Sentry, Telegram bot, UptimeRobot (`infra/cloudflare/README-2A.md`) | Now (Phase 2A) | In progress: Bitwarden + 2FA, Cloudflare + 2FA, R2 done (22 Dec 2026). Backups bucket: lifecycle delete after **36** days, bucket lock **9** days (lock shorter than delete, OK). Dev bucket key saved in Bitwarden. Telegram bot created, token rotated (the first one was shown in a chat), chat id found, both in Bitwarden. Sentry: org `shiva-website`, projects `shiva-backend` (Express) and `shiwa-website` (Next.js storefront), 2FA, data scrubber and no IP storage, both DSNs in Bitwarden. Pages: project `shivajewel`, **https://shivajewel.pages.dev** live as a preview (`SITE_MODE=preview` until Q6/Q7/Q11 are real). Turnstile widget for `shivajewel.pages.dev` + `localhost`, keys in Bitwarden. UptimeRobot terms read: business use allowed (section 3, since 26 May 2026). Gmail app password **on hold** until the owner can pass Google's verification (22 Dec 2026). UptimeRobot: account (Google sign-in), free plan shows 50 monitors, monitor `Coming-soon site` on https://shivajewel.pages.dev/ every 5 min, email alerts: **Up**. Left: Gmail app password (on hold), Pages build watch paths (not confirmed), `pnpm alert:test` and `pnpm tunnel:up` on the owner's computer |
| Gmail app password for the shop's email (`infra/email/README.md`) | Now (Phase 2A) | Open |
| CA confirmation of GSTIN, HSN 7117 at 3% (Q13), and the GST rounding rule in ADR 0003 (line level, to the paisa, halves up). All points for the CA: `docs/later.md`, Task 14.4 | Before launch | There is no CA yet (owner, 28 Dec 2026). Claude chooses until then (`docs/decisions.md` Part 0, item 12) |
| Pay with test cards: scenarios 1 to 10 of `docs/payment-test-script.md` (45 minutes; 11 to 16 are 30 more), and read the order messages in the test inbox meanwhile | Gate of Phase 6 | 1 to 10 done 26 Dec 2026, all right; messages read, better wording waits for a yes (`docs/later.md`, 10.1). 11 to 16: optional |
| Until Task 7.2: send refunds by hand in Razorpay's dashboard when the shop asks for it (alert with payment and amount) | Whenever an alert comes | Over: the shop sends them itself since Task 7.2. The two that waited went through on 28 Dec 2026 |
| Domain on Cloudflare (decision 4, only a nameserver change; guide part 10) | Last step before launch | Deferred by owner |
| Submit WhatsApp templates to Meta | When Meta verifies the business (by Phase 10) | Waiting on Meta; owner works on this in Phase 10 |
| Partner signature on `docs/decisions.md` (Q14) | Before Phase 15 | Open |

## Phase map (from the Prompt Book, Part B)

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
