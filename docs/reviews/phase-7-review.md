# Phase 7: review of the money code (Prompt Book C.5)

27 Dec 2026, code of commit `17ac9a6`. **All 22 faults are corrected** (commits `6d5e7bc` and `1124a33`, ADR 0039).

**Not an independent reviewer:** the chat that built Phase 7 did this review too. It read the code again file by file with the questions of C.5 and tried to break it. Another chat may still find more. The shop isn't live and has only test keys, so nobody has lost money.

How it was done: write each suspicion down, prove it with a test that fails, correct it, run the test again. Suspicions that turned out wrong are listed at the end.

## Findings

Paths are below `apps/backend/src`, lines are those of the old code. The tests are in `apps/backend/integration-tests/http/review-phase7.spec.ts`; the words in quotes are the start of their names.

| # | Severity | What happened | Where | Test | Correction |
|---|---|---|---|---|---|
| 1 | **Critical** | **One person approves their own refund.** Every staff login can make a secret API key in Medusa, and a request with that key counted as somebody else. So one dishonest login could ask for "goodwill" on any paid order and approve it with the key: the two-person rule was worth nothing | `api/middlewares.ts:69` no rule for programs | "a secret API key isn't a person" | Secret keys open nothing under `/admin` (`api/_guards/people-only.ts`) |
| 2 | Major | ₹300 of an order was given as store credit. Then only ₹850 instead of ₹1,150 could still go back: the ₹300 was taken off twice. A cancelled order kept the customer's money without a word | `refunds/requests.ts:332` | "store credit that was given is counted once", "store credit was given, then the order is cancelled" | What has a request of ours is counted there only |
| 3 | Major | Two people ask for the refund of the same piece in the same moment: two requests for one piece. In an order with other pieces both could be approved and sent | `refunds/requests.ts:361` | "two people ask for the money of the same piece" | The order is locked first |
| 4 | Major | An order is cancelled while a goodwill refund still waits. The cancellation left that amount out; when the goodwill was then refused, the rest stayed with the shop | `orders/cancel.ts:96` | "cancelled while a refund still waits" | Cancelling refuses what still waits, and everything goes back |
| 5 | Major | An order is cancelled while a bank disputes its payment, and the shop wins: nobody gave the money back | `orders/cancel.ts:96` | "cancelled while a bank disputes", "a cancelled order whose money didn't all go back" | The hourly check asks again; what is left is in the owner's daily list |
| 6 | Major | A refund was on its way when the bank took the money itself. If that refund failed, the shop sent it once more: paid twice | `refunds/send.ts:160` | "a refund was on its way when the bank took the money" | The money is held for the bank first |
| 7 | Major | Sending a refund and a change at the same payment could wait for each other until the database stopped one ("deadlock") | `refunds/send.ts:48`, `:152` | "a payment that is locked by somebody else" | Everybody locks the payment first, then the refund |
| 8 | Major | A refund that we had given up is processed at Razorpay after all, and nothing is left on the payment: the whole hourly check stopped there, for all other refunds too | `refunds/due.ts:97` | "a refund that we had given up is on its way after all" | The dispute lets go of what it needs; one refund that doesn't fit no longer hides the others |
| 9 | Major | "The name matches" was accepted for a bank account that nobody had opened | `refunds/cash-back.ts:129` `checkAccount` | "only an account that the owner has seen" | Only who has opened it can say so |
| 10 | Major | A return of a cheap piece where the pickup costs as much as it is worth could never be finished | `returns/settle.ts:117` `ask` | "a cheap piece passes" | It ends, and the customer hears why |
| 11 | Major | Goodwill was paid, and later the only piece came back: the return asked for more than was left and stood still for ever | `returns/settle.ts:143` | "goodwill was paid before, then the only piece comes back", "… then the damaged piece is replaced", "goodwill that isn't decided yet" | The customer gets what is left, never more than was paid. A free replacement stays free |
| 12 | Major | **Only one part of a return is refused** (the money for one piece, while another one got credit): the staff could not choose anything else, and the return could never be finished. A replacement waited too | `returns/settle.ts:104`, `:278` | "one part is refused after the other was given", "the replacement of one piece is sent" | Each part is decided by itself (new columns `round` and `paid_paise`) |
| 13 | Major | The same for an order that was paid with store credit and online, when the online half can't be sent | `returns/settle.ts:278` | "paid in two ways, and one half can't be sent" | Only that half gets another way |
| 14 | Major | The server stops between the check of a piece and its store credit: the credit waited for an approval, and nobody was told | `returns/settle.ts:170` | "the server stops between the check and the credit" | Looked at every minute |
| 15 | Major | Three pieces for ₹4,450: the credit for two of them was a paisa less than their replacements cost. The shop waited for the customer to pay that paisa | `returns/settle.ts:60` `shareReturn` | "three pieces of one line" | Each piece brings exactly what the customer was told |
| 16 | Major | The staff could pay back a piece that was already on its way back in a return. Then the return could never be finished | `refunds/requests.ts:394`, `returns/request.ts:84` | "a piece that is on its way back" | Refused, with the reason |
| 17 | Major | A bank took the money while a piece was being checked: the return got stuck, also after the shop had won | `returns/settle.ts:164` | "the bank disputes the payment while the piece is checked" | It waits and goes on by itself |
| 18 | Major | The checkout was closed for an hour (a switch): free replacements of that hour were never ordered | `returns/exchange.ts:107` | "the checkout is closed for an hour" | Tried again every minute |
| 19 | Major | A good piece came back, but the stock could not be changed at that moment: it never got back into the shop | `returns/check.ts:163` | "a good piece whose way back into the stock failed" | The minute job tries again |
| 20 | Major | Somebody makes a refund in Razorpay's dashboard while one over the same amount waits for approval. The alert didn't say so, so both could go out | `refunds/send.ts` (refund from outside) | "a refund of the same amount was made in Razorpay's dashboard" | The alert names the waiting one and says what to do |
| 21 | Minor | A customer could change their bank account again and again; each time the owner's phone rang | `refunds/cash-back.ts:104` | "changing the account again and again" | 10 times a minute at most, and one message. Also a limit for choosing store credit |
| 22 | Minor | Without the setting for the private storage, the real shop would have started and kept photos of parcels in a folder of the server | `medusa-config.ts:22` | `live-key-guard.test.ts`: "the real shop doesn't start with a folder" | Production doesn't start |

No blocker: without a staff login nobody could pay less, get an order without paying, or get the same money twice.

## Proof

- **Before:** on the old code all 22 tests of the first round failed, each with the message that was expected. "three pieces of one line" had a mistake of its own (its amount needed a second approval); corrected, it was run on the old code once more and failed there with "open" instead of "ordered".
  The two tests for finding 12 and "goodwill that isn't decided yet" came later. They failed on the first round of corrections; "goodwill that isn't decided yet" was a fault of my own correction of finding 11.
- **Not shown on the old code:** finding 13 (the old code refused it with the same line as finding 12) and finding 22 (there was no such rule).
- **After:** all 29 pass. Three of them found nothing and stay as guards: a cash order that comes back damaged, two pieces that come back one after the other, and an order paid with store credit and online.
- An older test (`disputes.spec.ts`, "a return for store credit is checked during a dispute") showed that my first correction of finding 17 waited too often. The code was corrected, not the test.

## Looked at, and right

- **Paying less, order without payment:** a cart that is paid with store credit goes through the same totals and the same confirmation; the credit is taken in the same step as the order.
- **Webhooks:** a message only makes the shop ask Razorpay. Twice, late or in another order gives the same result (T39).
- **Somebody else's order:** every new `/store` route is in `access.ts`; foreign ids answer 404 (`ownership.spec.ts` goes through all of them).
- **Input and SQL:** every new route refuses unknown fields; values never get into the text of an SQL command.
- **Logs and messages:** no account numbers, addresses or names. The evidence page can't run foreign code: every value is escaped.
- **"Delete my data"** waits while a refund, a return or a dispute is open.

## Accepted, because a cure would cost more than it brings

- If the server stops in the very moment in which a returned piece goes back into the stock, one piece is missing in the count. That is on purpose: rather one too few than one that doesn't exist. Only a count of the shelf finds it.
- Two uploads in the same moment can get one link more than the limit.
- If the server stops while it makes the cart for a replacement, an unused cart stays. It holds no piece, and nobody is told its number.
