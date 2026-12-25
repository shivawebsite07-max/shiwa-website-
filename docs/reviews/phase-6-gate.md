# Phase 6 gate: payments and order integrity

# Fourth run (26 Dec 2026, after the owner's payments in Razorpay's real window)

**Verdict: GATE PASSED.** The last open point, item 12, is done: all ten scenarios of `docs/payment-test-script.md` are right, with test money. What is still not proven stands under "Not proven yet".
The shop's own code is the one of the third run (`241eb93`): nothing under `src` of any app or package has changed since. Two tests that failed by chance were corrected (below), so the other checks were run again as well.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Design ADR approved and read by the independent reviewer | PASS | As in the third run |
| 2 | Razorpay provider | PASS / NOT TESTABLE YET: refund (7.2) | `razorpay.spec.ts`; new: 9 payments taken in the real window, by card and netbanking |
| 3 | Stock holds: atomic, expire, every minute, no gap (T07, T42) | PASS | `stock-race.spec.ts`, `holds.spec.ts`; scenarios 7 to 10 |
| 4 | Webhook: signature, unique log, fast answer, queue (T29, T39) | PASS / NOT TESTABLE YET: a real message (2B.2) | `webhooks.spec.ts` |
| 5 | Confirming in one transaction; the right amount (T09, T33) | PASS | `confirm.spec.ts`, `discount-check.spec.ts`; in scenarios 3 to 8 and 10 the amount was the same on the page and in Razorpay's window, and in the money book when there was an order |
| 6 | Status machine with history; closing at 60 minutes (T12) | PASS | `order-ops.spec.ts`, `confirm.spec.ts` |
| 7 | Retry and change of method (T10); browser closed (T11); crash (T31) | PASS | `late-payments.spec.ts`, `phase6-edges.spec.ts`; scenarios 3, 4 and 6 |
| 8 | Second payment (T30), late payment (T32) go back | PASS / NOT TESTABLE YET: sending (7.2) | `late-payments.spec.ts`; scenarios 5 and 8 |
| 9 | Cash: placed, confirm, cancel, 24 h (T14); cancel before dispatch (OP-04) | PASS / NOT TESTABLE YET: buttons (10.2), refund (7.2) | `cod.spec.ts`; scenarios 9 and 10 |
| 10 | Regular checks write exceptions and alert | PASS | `reconciliation.spec.ts`, one test more; scenario 6 |
| 11 | Counter sale against an online payment (T42) | PASS | `counter-sales.spec.ts` |
| 12 | A real test payment in Razorpay's window | **PASS** / NOT TESTABLE YET: the webhook (2B.2) | The next table |

## Item 12: the ten scenarios
26 Dec 2026, on the owner's computer, in Razorpay's **test mode**, with Razorpay's test cards and invented buyers. The owner did 1 and 2 and reported the result. Claude did 3 to 10, and for each payment saw "Shiva Jewel (test)" and the right amount in the window (3 in
the app's own browser, the others in Chrome); on the bank's test page the owner clicked "Success" or "Failure".

| Nr. | What | Order | Amount | Seen |
|---|---|---|---|---|
| 1 | Card | SJ1 | ₹478 | Paid, one line in the money book, email and WhatsApp test message |
| 2 | Netbanking | SJ2 | ₹3,449 | Paid, one line in the money book |
| 3 | Fails, then works | SJ3 | ₹628 | "failed" with the reason, no paid order, no money booked. Then, in the same window, one order and one line |
| 4 | Window closed | SJ4 | ₹578 | The hold stayed active. The second tap gave the same Razorpay order, and one order of ours |
| 5 | Two tabs | SJ5 | ₹728 | One order. Razorpay refused the second payment ("already paid"), so nothing had to go back |
| 6 | Browser tab gone | SJ8 | ₹728 | The shop knew nothing. About 6 minutes later `pnpm razorpay:reconcile`, started by hand, found the payment and made the order; the alert and the email came |
| 7 | Too late, piece still there | SJ9 | ₹928 | Paid about 4 minutes after the end of the hold: one order |
| 8 | Too late, piece gone | none | ₹949 | "money_back", one refund request `paid_but_sold`, a point for the owner, an email with an apology and a coupon |
| 9 | Cash, then cancelled | SJ6 | ₹1,027 | "cod_placed" and its email, then "cancelled"; the piece was free again |
| 10 | Paid, then cancelled | SJ7 | ₹478 | One refund request `order_cancelled` over ₹478, and its email |

In scenario 3 a first try failed because the browser blocked the bank's window. It wasn't counted, and was repeated.

## Not proven yet
- **A real webhook:** "Messages from Razorpay" stayed empty in scenarios 3 to 10, as expected here. Every paid order came from the browser's answer or from the regular check. Task 2B.2.
- **Sending money back:** the shop writes down that it must go back; nobody has sent it. Task 7.2.
- **UPI:** can't be paid with test money any more. Task 14.4, with real rupees.
- **T30 in the real window:** Razorpay refused the second payment, so our own `duplicate` is proven by tests only (`late-payments.spec.ts`).
- **Scenario 6 by itself:** the check was started by hand. The job that does it every 15 minutes is proven by tests.

## Two tests that failed by chance
GitHub's run of `7b9f96e`, a commit with documents only, was red: 2 of 437 tests. The first was a fault of the test only; the second very likely too.
- **`ownership.spec.ts`:** two visitors got the same random address, so their attempts were counted together. Each address is now used once.
- **`phase6-mixed.spec.ts`:** at its end it read only the last 2 hours of payments, while four hours pass in it. A payment without any message, for an order that was closed before the money showed up, was then missed. The shop reads 24 hours once
  an hour and 7 days every night. The test now reads 24 hours too, and a new test in `reconciliation.spec.ts` runs the job itself: with 2 hours no order, with 24 hours the order. GitHub's log doesn't say which case it met; this one gives the same result.

**Checks:** GitHub's run of `797dcd0` (this code with the corrected tests), all three jobs green: integration 39 files, 438 passed, and 3 of our own database tests · unit 750 / 186 / 72 · `money.ts` 100% · types, lint (0 errors), format, pins, audit, repo scripts, secret scan, trace, postponed work: OK ·
both apps build. On the owner's computer as well: the random test with two seeds, and types without the generated ones. There two slow unit tests (`telegram.test.ts`, `gst.test.ts`) take longer than their limit of 5 seconds when all 750 run together; alone, and with a longer limit, all are right. **Not repeated:** the browser tests (22 of 22 in the third run), because nothing they test has changed; GitHub runs them when the branch goes into `main`. The random test of the third run
(16 runs) and the check whether the tests would notice weren't repeated either.

**Requirements not "done + tested":** as in the first run.

**Debt:** the table of the first run, without its first line, and the points of the third run. New, low: a payment without any message, for an order that was closed first, can take up to an hour to become an order · the wording of the order emails (10.1) ·
Razorpay shows a cashback offer of Navi that the owner doesn't want (2B.2).

---

# Third run (25 Dec 2026, after the corrections of ADR 0032)

**Verdict: GATE FAILED,** on one point: nobody has paid in Razorpay's real window yet (item 12). That needs the owner's computer. No test fails, and no fault is known in what is built.
The code checked is the commit "fix: correct the 15 faults of the Phase 6 review" on branch `claude/amazing-cerf-0k31ka`. The faults were corrected before this run; during it nothing in the shop's code was changed. The numbers in brackets are
the faults of `docs/reviews/phase-6-review.md`.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Design ADR approved and read by the independent reviewer | PASS | ADR 0024; what the review changed: ADR 0032 |
| 2 | Razorpay provider | PASS / NOT TESTABLE YET: refund (7.2) | `razorpay.spec.ts` 11 of 11. The real test account: tried in the runs before, this part of the code is unchanged |
| 3 | Stock holds: atomic, expire, every minute, no gap (T07, T42) | PASS (10 corrected) | `stock-race.spec.ts`, `holds.spec.ts` 20 of 20; `review-phase6.spec.ts`: "MINOR: the minute job …" |
| 4 | Webhook: signature, unique log, fast answer, queue (T29, T39) | PASS / NOT TESTABLE YET: a real message (2B.2) | `webhooks.spec.ts` 25 of 25; in the running shop 21 payments confirmed by message while the server was killed 6 times |
| 5 | Confirming in one transaction; the right amount (T09, T33) | PASS (1a, 1b, 2 corrected) | `confirm.spec.ts` 18 of 18; "BLOCKER 1, T33", "BLOCKER 1, T35", "CRITICAL 2, T35"; `discount-check.spec.ts`: 180 random carts with 25 coupons, our discount and Medusa's the same before and after a change; pieces, coupon and Pay changed all at once: 253 totals shown and 82 amounts to pay, all right |
| 6 | Status machine with history; closing at 60 minutes (T12) | PASS (6 corrected) | `order-ops.spec.ts` 7 of 7; "MAJOR 6, N13" |
| 7 | Retry and change of method (T10); browser closed (T11); crash (T31) | PASS (4, 8, 9 corrected) | `late-payments.spec.ts` 14 of 14; "MAJOR 4" (2); `phase6-edges.spec.ts` 16 of 16; the running shop as its own process, 6 hard stops: 28 payments, 28 orders, nobody told twice |
| 8 | Second payment (T30), late payment (T32) go back | PASS (3 corrected) / NOT TESTABLE YET: sending (7.2) | "MAJOR 3" (4 tests): started too late goes back, on time but heard of late stays an order |
| 9 | Cash: placed, confirm, cancel, 24 h (T14); cancel before dispatch (OP-04) | PASS (5 corrected) / NOT TESTABLE YET: buttons (10.2), refund (7.2) | `cod.spec.ts` 15 of 15; "MAJOR 5" (4 tests) |
| 10 | Regular checks write exceptions and alert | PASS | `reconciliation.spec.ts` 11 of 11; in the running shop 7 payments without any message: the check found all 7 and made their orders |
| 11 | Counter sale against an online payment (T42) | PASS (14 corrected) | `counter-sales.spec.ts` 6 of 6; "MINOR 14, T42" with the lock in Redis switched off |
| 12 | A real test payment in Razorpay's window | **FAIL: not done** / NOT TESTABLE YET: the webhook (2B.2) | Needs the owner's computer: `docs/payment-test-script.md`, scenarios 1 to 10 |

**Checks:** integration 39 files, 437 passed, none "known to fail" · unit 750 / 186 / 72 · browser 22 of 22, twice in a row · `money.ts` 100% · types (also without the generated ones), lint (0 errors), format, pins, audit, repo scripts, trace,
postponed work: OK. The two new migrations: forward, back and forward again on a copy of a used database. A build of the shop without Cloudflare's site key stops (15); with it, it builds.

**Would the tests notice?** 11 copies of the code, each with one correction taken out: every one was noticed. At first two weren't. One test was too weak and is stricter now; the other correction has two safeguards, and without both the test fails.

**Random test:** 16 runs (8 seeds, half of them with 181 stops at random places in total): 119 payments, 33 went back, 3 of these because they were started too late. Every payment, piece, invoice number and message was right at the end.

**Requirements not "done + tested":** as in the first run. T33 and T35 are proven through the API again.

**Debt:** the table of the first run still holds, without its first line. New, low: only the author has looked at the corrections (12.1) · somebody with many phone numbers and connections can still block pieces with cash orders for up to 24 hours; the
owner sees them on the call list · a refund made by hand within a second of the payment can leave an order unfinished, with alerts (until 7.2).

## To pass
1. The owner does scenarios 1 to 10 of `docs/payment-test-script.md`.
2. This gate once more: only item 12, if nothing else has changed.

---

# Second run (25 Dec 2026, code of `594aece`)

**Verdict: GATE FAILED.** The independent review found one blocker (two forms), one critical and five major faults; tests of our own found two more. All are proven
by tests: `docs/reviews/phase-6-review.md` (numbers below). Audit only: nothing in the shop's code was changed.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Design ADR approved and read by the independent reviewer | PASS | Approved 24 Dec 2026; the reviewer read it (finding 3 is about its §3.4) |
| 2 | Razorpay provider | PASS / NOT TESTABLE YET: refund (7.2) | `razorpay.spec.ts` 11 of 11; a ₹1 order made and read again in the real test account |
| 3 | Stock holds: atomic, expire, every minute, no gap (T07, T42) | PASS; minor: 10 | `stock-race.spec.ts` 8 of 8, four times; `holds.spec.ts` 20 of 20; random test, 28 runs |
| 4 | Webhook: signature, unique log, fast answer, queue (T29, T39) | PASS / NOT TESTABLE YET: a real message (2B.2) | `webhooks.spec.ts` 25 of 25; 39 payments confirmed by message, many of them sent two or three times, while the server was killed 12 times |
| 5 | Confirming in one transaction; the right amount (T09, T33) | **FAIL: 1a, 1b, 2** | One transaction, currency and amount check hold (`confirm.spec.ts` 18 of 18, four times). But the total itself can be far too low when quantity or coupon change in the moment of Pay |
| 6 | Status machine with history; closing at 60 minutes (T12) | **FAIL: 6** | `order-ops.spec.ts` 7 of 7. But one Medusa route for staff goes past it |
| 7 | Retry and change of method: one order, one payment (T10); browser closed (T11); crash (T31) | **FAIL: 4**; also 8, 9 | `late-payments.spec.ts` 14 of 14, four times; 11 payments without a message all became orders. But a crash at one place in a late payment can ask for the money twice. And a corrected email is ignored |
| 8 | Second payment (T30), late payment (T32) go back | PASS / NOT TESTABLE YET: sending (7.2). Open: 3 | `late-payments.spec.ts`, `phase6-edges.spec.ts` |
| 9 | Cash: placed, confirm, cancel, 24 h (T14); cancel before dispatch (OP-04) | PASS / NOT TESTABLE YET: buttons (10.2), refund (7.2). Open: 5 | `cod.spec.ts` 15 of 15 |
| 10 | Regular checks write exceptions and alert | PASS | `reconciliation.spec.ts` 11 of 11; in the running shop the 15-minute check made 8 missing orders and sent the alert |
| 11 | Counter sale against an online payment (T42) | PASS; minor: 14 | `counter-sales.spec.ts` 6 of 6, four times |
| 12 | A real test payment in Razorpay's window | **FAIL: not done** / NOT TESTABLE YET: the webhook (2B.2) | Needs the owner's computer: `docs/payment-test-script.md` |

**Checks:** integration 38 files, 425 passed, 13 of them "known to fail" (the faults) · unit 725 / 186 / 72 · browser 22 of 22 · `money.ts` 100% · types, lint (0 errors), format, pins, audit, repo
scripts, trace, postponed work: OK. Migrations and database tests: as in the first run, nothing changed since. The first run's commit was green on GitHub (all three jobs).

**Requirements not "done + tested":** as in the first run. T33 and T35 passed before and are now open again because of 1a, 1b and 2.

**Debt:** the table of the first run still holds, without its first line (C.5 is done). The faults aren't debt: they are corrected before the gate.

## To pass
1. Correct 1a, 1b, 2 (blocker, critical), and with them the majors 3 to 9. The minors 10 to 15 are small; best in the same go.
2. The owner does scenarios 1 to 10 of `docs/payment-test-script.md`.
3. This gate once more.

---

# First run (25 Dec 2026)

**Verdict: GATE FAILED,** on one point: nobody has paid in Razorpay's real window yet (item 12). No test fails, and no fault is known in what is built.
The code checked is commit `594aece`; after it only documents changed. Nothing was fixed during the audit.

"Walk" = the running shop (development mode) in a real browser, phone and desktop: test cart, cash order, order page, cancel; Pay with a real order at Razorpay's test account and a stand-in for its window.
Specs are in `apps/backend/integration-tests/http`.

## Milestone

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Design ADR approved by the owner and read by the independent reviewer | PASS / OPEN: the reviewer | ADR 0024, accepted 24 Dec 2026. The owner chose the review (C.5) after the phase |
| 2 | Razorpay provider: order for the server's amount, status, webhook mapping, refund call | PASS / NOT TESTABLE YET: refund (7.2) | `razorpay.spec.ts` 11 of 11; `check-razorpay.ts` made and read a ₹1 order in the real test account today |
| 3 | Stock holds: atomic, expire, every minute, to the order without a gap (T07, T42) | PASS | `stock-race.spec.ts` 8 of 8: 50 people, one gets it, 49 "sold out"; `holds.spec.ts` 20 of 20: "from hold to order: no moment without a reservation" |
| 4 | Webhook: signature, unique log, fast answer, queue (T29, T39) | PASS / NOT TESTABLE YET: a real message (2B.2) | `webhooks.spec.ts` 25 of 25: three times, and twenty at once: worked on once. Razorpay delivers nothing to the quick tunnel (ADR 0026) |
| 5 | Confirming in one transaction; amount and currency checked (T09, T33) | PASS | `confirm.spec.ts` 18 of 18: order, status, ledger row and invoice number together or not at all; no gaps |
| 6 | Status machine with history; unpaid orders close at 60 minutes (T12) | PASS | `order-ops.spec.ts` 7 of 7: every pair of statuses, by the code and by the database; `confirm.spec.ts`: "T12 part 2" |
| 7 | Retry and change of method: one order, one payment (T10); browser closed (T11); crash (T31) | PASS | `late-payments.spec.ts` 14 of 14; `confirm.spec.ts`: "T31, N7: it stops at any step …" |
| 8 | Second payment (T30) and late payment (T32) go back by themselves | PASS / NOT TESTABLE YET: sending the money (7.2) | `late-payments.spec.ts`: refund asked for once, alert, message, apology coupon. The owner sends it by hand until 7.2 |
| 9 | Cash: placed, confirm or cancel, cancelled after 24 h (T14); cancel before dispatch (OP-04) | PASS / NOT TESTABLE YET: WhatsApp buttons (10.2), sending the refund (7.2) | `cod.spec.ts` 15 of 15; walk: cash order placed and cancelled |
| 10 | Regular checks write exceptions and alert | PASS | `reconciliation.spec.ts` 11 of 11; `reconcile-razorpay.ts 168` read the real test account: 1 payment (a payment link), nothing missing |
| 11 | Counter sale against an online payment: one wins (T42) | PASS | `counter-sales.spec.ts` 6 of 6, `stock-race.spec.ts`: 20 rounds |
| 12 | A real Razorpay test payment on the test page, webhook through the tunnel | **FAIL: not done** / NOT TESTABLE YET: the webhook (2B.2) | The page works up to Razorpay's window (walk; `test-page.spec.ts` 3 of 3). This machine can't reach `checkout.razorpay.com`. It needs the owner's computer: `docs/payment-test-script.md` |

## Checks
Integration 35 files, 397 passed · unit 725 / 186 / 72 · database 3 · `money.ts` 100% · browser 22 of 22 · repo scripts, types, lint (0 errors), format, pins, audit, trace, postponed work: OK.
Migrations of Phase 6 on a new database: forward, fully back, forward again (13 tables with their triggers).
In the full run `messages` and `login` failed first: a test run that had been stopped halfway was still going and emptied their queues. Alone, both pass (21 and 47).

GitHub's result for the commit with this report is told to the owner in the chat, and stands next to the commit.

## Requirements of this phase that aren't "done + tested"
| What | IDs | Waits for |
|---|---|---|
| Pages of the shop | CO-06, CO-10, CO-11, T10, T12 (the API is proven) | 13.3 |
| Screens for staff | AD-03, AD-17, AD-21, T24 | Phase 11 |
| Sending refunds, credit note | OP-04, T20, T30, T32, T39 | 7.2, Phase 8 |
| WhatsApp buttons and messages, invoice | OP-05, T09, T14 | Phases 8 and 10 |
| A real webhook | T11 | 2B.2 |
| Only the repeat before launch | T29, T31, T33, T42 | Phase 14 |

Done and tested: T07.

## Debt and shortcuts
Each one is in `docs/later.md` under the task named here.

| Risk | Item | Planned |
|---|---|---|
| High | Only its author has checked the money code of Phases 5 and 6 | C.5, before 7.1 |
| High (before launch) | No real message from Razorpay has ever arrived. Until then the browser's report and the check every 15 minutes carry it | 2B.2 |
| High (before launch) | Refunds are only asked for; a person sends them | 7.2 |
| Medium | The ledger lacks double and late payments and refunds sent by hand | 7.1 |
| Medium | Every staff login may cancel paid orders, mark refunds as sent and close open points. Today only the owner has a login | 11.1 |
| Medium | No pages for staff yet: call list, orders on hold, open points only as API | 11.3 |
| Medium | Texts of the order messages are drafts | Owner, before 10.1 |
| Low | Whoever comes back just before the 15 minutes are over gets a payment window for a few seconds | 13.3 |
| Low | Guests can't cancel on their page yet | 13.3 |
| Low | Marking a refund as sent doesn't check that the refund id belongs to the payment (the amount is checked) | 7.2 |
| Low | A paid order that is cancelled keeps its invoice number | 8.1, with the CA |
| Low | Seven older routes ignore unknown fields; no limit on reading totals and payment status | 12.1 |
| Low | The test page is temporary | 13.3 |

`docs/later.md`, "Phase 6, whole phase": still open there are the owner's 10 scenarios and the review C.5. All else there is information.

## To pass
1. **The owner** goes through the 10 scenarios (45 minutes). Whatever looks different is fixed.
2. **C.5** in a new chat, on payments, holds, webhooks, confirmation and the regular checks. Blockers and critical findings are fixed.
3. This gate once more.
