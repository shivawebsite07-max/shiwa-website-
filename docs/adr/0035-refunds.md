# ADR 0035: Refunds that are sent once, and only by the shop

Date: 27 Dec 2026 · Status: accepted, corrected by ADR 0039 (what is left, order of locks, cancelling, secret keys) · Task 7.2
PRD: §10 (refunds started and processed), §11 (refunds, who approves), §18, AD-16, T20, T36, T39. Extends ADR 0025, 0026, 0028, 0030 and 0034.

## Context
Until now the shop only wrote down which money must go back (table `refund_request`), and the owner sent it in Razorpay's dashboard. Now the shop sends it. A refund that goes out twice, or to nobody, is real money lost.

## Decision
1. **One table, one way.** `refund_request` was extended. Everybody who wants money to go back adds a request (`addRequest()` in `src/refunds/requests.ts`); only `src/refunds/send.ts` talks to Razorpay. Medusa's own refund button stays
   closed: it knows neither the approval nor the key.
2. **The shop works out the amount** (`src/refunds/amount.ts`), from what the customer paid for each piece, so coupon and saving are already taken off. All pieces of an order together give exactly what was paid for them. Another amount
   needs a reason and always a second person. Delivery, gift wrap and COD fee go back only when the whole order was our fault or never arrived.
3. **Who agrees** (`src/refunds/rules.ts`): cancelled before packing, paid twice, paid too late → nobody, the owner gets a list every morning. A return that passed the check → one person up to ₹2,500 (setting), above that two. Goodwill, part
   refunds, own amounts → two. Cash payouts → only the owner can take that last step (Task 7.3). The limit counts all refunds of an order together. "Two" means: owner or partner, and never the one who asked. The code says why, and a CHECK in the database refuses it too.
4. **Asked once:** each request has a unique key, made when it is asked for. The same key again gives the same request.
5. **Sent once:** (a) in one transaction the amount is set aside in `payment_balance` and the request is "started"; the database refuses too much. (b) Razorpay is asked which refunds the payment has; if ours is there, nothing is sent.
   (c) It is sent with the request's key (`X-Refund-Idempotency`), the same for every try, and with our id in its notes.
6. **No clear answer isn't a no.** Time-outs, 409, 429 and 5xx leave the refund "started" and its money set aside; the shop looks again after 1, 5, 15, then every 60 minutes, and tells the owner after the third time. A clear no (400), or
   a refund that failed at the bank, sets the money free; the shop tries again after 30 minutes and after 6 hours, then a person must look (runbook 5).
7. **What Razorpay says now decides**, never the text of a webhook: a message only makes the shop ask. The same function takes every refund, from the answer, a webhook, the hourly check or a person, in any order (T39).
8. **Refunds made in the dashboard:** if a request over the same amount waits that we haven't sent, it is taken for that one. Otherwise it goes into the ledger, into the list of open points (`refund_without_request`) and to the owner.
9. **Only the minute job sends**, so a click on "approve" answers at once and a crash loses nothing.
10. **Afterwards** the customer gets `sj_refund_processed` with the bank's number, and the shop emits `refund.completed` (credit note: Task 8.1).

## Alternatives
- Sending at the click: faster by up to a minute, but the click would wait for Razorpay, and a crash in between needs the job anyway.
- The queue (BullMQ) for each refund: the table is the queue already, with its state, its lock and its next try; a second place could disagree with it.
- Taking a webhook's word: it can be late, out of order or false.

## Not known
Razorpay's documentation doesn't say what the same key gives after a refund has finally failed. If the old, failed refund comes back, the shop stops at once and a person decides. "Instant" refunds cost extra and aren't used.

## Consequences
- Until Task 11.1 every staff login counts as the owner, but it still takes two different logins. The owner needs a second login before the first goodwill refund.
- A payment that was partly sent back by hand before its order was made still becomes no order; a person decides (`judgePayment()`, ADR 0025).
- A normal refund isn't possible for payments older than 6 months: it fails with Razorpay's text, and a person must pay by hand.

## Proof
`refunds.spec.ts`, `src/refunds/__tests__`, `late-payments.spec.ts`, `cod.spec.ts`, `webhooks.spec.ts` (T39).
