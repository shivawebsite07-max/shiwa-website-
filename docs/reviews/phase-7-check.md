# Phase 7: check after the five tasks

27 Dec 2026, by the chat that built them. It is not the independent gate of the Prompt Book; that one should be run in a new chat.

| # | Item of the gate list | Result | Evidence |
|---|---|---|---|
| 1 | Ledger only grows (trigger), balances, month's sheet | PASS | `ledger.spec.ts` |
| 2 | Refunds never exceed what was captured, also at the same time (T36) | PASS | `ledger.spec.ts`, `refunds.spec.ts` "T36 …": also past the code, straight in the database |
| 3 | One key for every try of a refund | PASS | `refunds.spec.ts` "T36: asked twice, approved twice, sent after a time-out" |
| 4 | Who must agree | PASS / NOT TESTABLE YET: the owner's own login (11.1) | `refunds.spec.ts` "AD-16 …" |
| 5 | Sending through Razorpay, its messages, the hourly check | PASS against a fake Razorpay / NOT TESTABLE YET: a real message (2B.2) | `refunds.spec.ts` |
| 6 | Cash orders: credit first, UPI or bank with the bank's number, account deleted | PASS | `money-back.spec.ts` |
| 7 | Store credit given and used through the ledger | PASS | `store-credit.spec.ts` |
| 8 | Returns within the days (T18), photos, exchange, credit, refund | PASS / pages in 13.3 | `returns.spec.ts`, `exchange.spec.ts` |
| 9 | Packing record and check of what comes back (T19) | PASS / screens in 11.2, 11.3 | `packing.spec.ts`, `returns.spec.ts` "T19 …" |
| 10 | Cancelling before dispatch pays back by itself (T20) | PASS / credit note in 8.1 | `cod.spec.ts`, `refunds.spec.ts` "T20 …" |
| 11 | Disputes, evidence pack, payouts | PASS against Razorpay's documentation / NOT TESTABLE YET: real ones (2B.2, 14.4) | `disputes.spec.ts`, `settlements.spec.ts` |

## Tried on a copy of the owner's local database
- All database changes of the phase ran on it. Compared with the database itself: the same 12 orders, 12 customers, 10 payments (₹8,945) and 2 open points. Two things change, as planned: the ledger grows from 8 rows (₹7,995) to 10 (₹8,945), because it now
  holds every payment, also the two without an order (the late one of ₹949, and a trial of ₹1); and the two refunds that wait since Phase 6 go from "requested" to "approved", because the shop's own rules allow them.
- The finished shop was started on it (own port, no Razorpay keys, nothing sent): it says it is ready, and the lists of orders, refunds, returns, disputes, open points and checks answer. The evidence pack of an order opens, and gives 401 without a login. The
  two refunds (₹949 and ₹478) are still there; without keys they stay so.
- The evidence page was read in a browser. Two things were corrected: a discount has a minus now, and it says "WhatsApp".

## Not proven yet
- ~~**Money that really goes back**~~ **Proven on 28 Dec 2026 with test money:** the two waiting refunds (₹478 and ₹949) went through at Razorpay when the owner started this version. The owner reported it, and the shop's ledger has one line for each.
- **Real messages, disputes and payouts:** 2B.2 and 14.4. The test account has no disputes and no payouts.
- **Cloudflare's private bucket:** 2B.2. Until then photos lie in a private folder on the computer.
- **Pages:** everything here is an API. Staff: Phase 11. Customers: Phase 13.
- **The browser tests** (22) run on `main` or on a pull request with the label "e2e", not on this branch.
