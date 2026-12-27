# Phase 7 gate: refunds, returns and the money ledger

27 Dec 2026, Prompt Book C.4, code of commit `1124a33`, after the review of the same day (`phase-7-review.md`).

**Verdict: GATE PASSED.** Every item is right as far as it can be tried today. Nothing has to be corrected first. What isn't proven yet needs Razorpay's live side, Cloudflare or the screens of later phases, and stands below.

**Read this too:** the chat that built the phase ran the gate. The Prompt Book prefers a new chat. A second look by one that hasn't written the code is worth it before real money is used; Phase 12 plans an independent security review as well.

**Added on 28 Dec 2026:** the first real refunds have gone through at Razorpay, with test money: ₹478 (cancelled order) and ₹949 (paid too late, piece sold). The owner reported it; in the shop's database both are "completed" at the first try, with one ledger line each.
So the refund in item 5 is proven. Still open there: a message (webhook) of the real Razorpay (2B.2). The tables below stay as they were on the day of the gate.

## The list

Tests without a folder are in `apps/backend/integration-tests/http`. They run against a real Postgres and Redis; Razorpay is played by a double that behaves as its documentation and our trials say.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Ledger only grows (trigger), balances, month's CSV | PASS | `ledger.spec.ts`: "takes each movement once … and never changes a row", "a correction must take back exactly one row", "adjustments, days and the month's sheet …" |
| 2 | Refunds never exceed what was captured, also at the same time (T36) | PASS | `ledger.spec.ts` "T36 …", `refunds.spec.ts` "T36: never more than was paid, whoever asks at the same moment, and also past the code"; `review-phase7.spec.ts` "two people ask …" |
| 3 | One key for every try of a refund | PASS | `refunds.spec.ts` "T36: asked twice, approved twice, sent after a time-out: exactly one refund" |
| 4 | Who must agree: one up to ₹2,500, two above, cash by the owner | PASS / NOT TESTABLE YET: which login is the owner's (11.1) | `refunds.spec.ts` "AD-16 …"; `review-phase7.spec.ts` "a secret API key isn't a person" |
| 5 | Razorpay refunds, their messages, the hourly check | PASS / NOT TESTABLE YET: a refund and a message of the real Razorpay (owner's first start, 2B.2) | `refunds.spec.ts` "T39 …", "every hour …", "failed at the bank …"; `review-phase7.spec.ts`, part "money" |
| 6 | Cash orders: store credit first; UPI or bank with the bank's number; account encrypted, then deleted | PASS | `money-back.spec.ts`; `review-phase7.spec.ts` "only an account that the owner has seen" |
| 7 | Store credit given and used through the ledger | PASS | `store-credit.spec.ts`: also two carts at the same moment |
| 8 | Returns within the days (T18), photos and video, exchange, credit, refund | PASS / NOT TESTABLE YET: pages (13.3) | `returns.spec.ts` "T18 …", `exchange.spec.ts`; `review-phase7.spec.ts`, part "returns" |
| 9 | Packing record and check of what comes back (T19) | PASS / NOT TESTABLE YET: screens (11.2, 11.3), Cloudflare's private bucket (2B.2) | `packing.spec.ts`, `returns.spec.ts` "T19 …" |
| 10 | Cancelling before dispatch pays back by itself (T20) | PASS / NOT TESTABLE YET: credit note (8.1) | `cod.spec.ts` "T20 …", `refunds.spec.ts` "T20 …", `store-credit.spec.ts` "cancelled …" |
| 11 | Evidence pack for a dispute; disputes; payouts against the ledger | PASS / NOT TESTABLE YET: a real dispute and payout (2B.2, 14.4), the invoice (8.1), the courier's proof (9.3) | `disputes.spec.ts`, `settlements.spec.ts` |

## The checks

- **GitHub, commit `1124a33`, run 52150239694: everything green.** Integration tests against real Postgres and Redis: 561 of 561 in 55 files. Unit tests: 1,149 of 1,149 (`money.ts` at 100%). Type check, builds, secret scan, version pins and the audit of packages passed. ESLint: no errors (128 warnings about style).
- **The records:** `check_trace.py` 137 requirements and 42 tests, `check_later.py` 13 notes in the code, all listed. No TODO of Phase 7 is left in the code.
- **All database changes of the phase on a copy of the owner's local database:** done in 48 seconds, no error. Orders and payments are the same (15 and 10). The ledger has its 10 payments (₹8,945), 2 of them added for what happened before. No payment holds less than its refunds. The two refunds that wait since Phase 6 (₹478 and ₹949) are "approved".
- **Browser tests (22):** not run on this branch. They run on `main`, or on a pull request with the label "e2e". Phase 7 changed no page.

## Requirements of this phase that aren't "done + tested"

| ID | State | Why | Finished by |
|---|---|---|---|
| T20 | in progress | The credit note is missing; refund, stock and ledger are proven | 8.1 |
| T39 | in progress | Payments and refunds are proven in every order; messages of the courier don't exist yet | 9.3 |
| AD-16 | in progress | The rules are proven; the page is missing | 11.3 |

RX-01 to RX-06, AD-06, AD-19, AD-20, T18, T19 and T36 are done and tested as an API. Nobody can use them with a mouse yet: the pages come in Phases 11 and 13.

## Shortcuts and debts

Each one is in `docs/later.md` under the task named here.

| Risk | What | Task |
|---|---|---|
| **High before launch** | Every staff login counts as the owner. Two different logins are needed, but any two | 11.1 |
| **High before launch** | No real refund, message, dispute or payout has gone through. The code follows Razorpay's documentation | 2B.2, 14.4 |
| Medium | The private bucket for photos has never been used; only a folder has | 2B.2 |
| Medium | Everything is an API. Until the pages are there, a refund above ₹2,500, a return or packing needs Claude or a developer | 11.2, 11.3, 11.4, 13.3, 13.4 |
| Medium | The pickup of a return is booked by hand; the owner gets an alert | 9.3 |
| Medium | Videos of customers keep the hidden notes of their phone (place, model). Photos lose them. The files are private, but go to the bank with the evidence of a dispute | 13.3 |
| Low | A check that was entered as "passed" by mistake can't be taken back; the money can still be refused | 11.3 |
| Low | A replacement that is damaged itself becomes store credit, not money | Question before 13.3 |
| Low | If the server stops in the moment in which a returned piece goes back into the stock, one piece is missing in the count | 14.2 |
| Low | Unused carts of replacements stay after such a stop | 8.3 |

Nothing that `docs/later.md` lists for Phase 7 is still open; what stands there are notes for later chats.
