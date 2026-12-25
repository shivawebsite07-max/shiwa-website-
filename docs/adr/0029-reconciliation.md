# ADR 0029: Regular checks against Razorpay and of the stock

Date: 24 Dec 2026 · Status: accepted · Task 6.7
PRD: §10 (Reconciliation), §11, §19, Appendix F runbook 4, T30–T32; carries out ADR 0024, section 6

## Context
A webhook can get lost and a browser can be closed. Then somebody has paid and the shop doesn't know. The PRD asks for a check every 15 minutes, and for a decision on which system runs such jobs and that it runs once.

## Decision
1. **Medusa's scheduled jobs**, as for everything else since ADR 0024 (4.4). In the live shop they run on Redis (BullMQ inside Medusa's workflow engine): each time is one job in one queue, and one process takes it. No second
   system beside it.
2. **The database makes sure of "one at a time"**, not the job system: `reconciliation_run` allows one `running` row per kind. A second start, by another process or by hand, does nothing. A run cut off by a restart
   counts as failed after 30 minutes.
3. **Even two runs at once would do no harm:** everything goes through `confirmOrderFromPayment()`, which works once per payment.
4. **What is compared:** every 15 minutes all payments that were *started* in the last 2 hours, once an hour those of 24 hours, every night those of 7 days. ADR 0024 wanted to ask Razorpay about each of our own attempts of
   the last 24 hours that has no result. One list of 24 hours says the same with a few calls instead of hundreds.
5. **Only captured payments older than 5 minutes** are looked at; younger ones are usually being worked on. Oldest first, so of two payments for one order the first one counts.
6. **A repair is reported** ("Orders were missing, and are there now"), because the normal way should have done it. Double, late and odd payments have their own alerts from 6.6. One payment that can't be worked on
   doesn't stop the others. If the check itself fails four times in a row (one hour), the owner hears of it.
7. **Stock:** Medusa keeps a counter of reserved pieces next to the reservations. If the two differ, the counter is set to the real sum, under the lock of that piece. Pieces still set aside for a payment that ended are given
   back. More promised than there is: nothing is changed, a person has to count.
8. **The counter is corrected with SQL**, the second exception to "never write Medusa's tables": Medusa ignores this column in its own function on purpose. A test proves that Medusa goes on counting from there.
9. **Hourly and nightly checks for later** (parcels, refunds, courier cash, settlements) run already and write an empty row. Phases 7 and 9 fill them in.
10. **By hand:** `pnpm razorpay:reconcile [hours | pay_…]`, `POST /admin/reconciliation-runs`, `POST /admin/payment-checks`. Runbook 4 uses them.

## Alternatives
- A cron on the server: a second place to look, and it wouldn't stop with the shop.
- BullMQ of our own: another package for the same Redis.
- A lock in Redis for "one at a time": it says nothing afterwards. The row is also the record of what was found.

## Consequences
- On the owner's computer, where no webhook arrives, this check and the browser make all orders. The alert "Orders were missing" is normal there.
- A payment that is captured more than 7 days after its start would never be seen. Razorpay captures within 45 minutes or gives the money back (ADR 0025).

## What we rely on
Razorpay's `GET /v1/payments` with `from`, `to`, `count` (at most 100: more is refused with "The count may not be greater than 100.") and `skip`, tried with the owner's test account on 24 Dec 2026. It answers newest first.
That `from` and `to` go by the start of a payment (`created_at`) was tried too: a payment is found with exactly its second, and not in the 10 minutes before or after. Razorpay's own page couldn't be read
from the build environment.

## Proof
`reconciliation.spec.ts`: missing order (T31), 230 payments on 3 pages, double (T30), late (T32), one broken payment among others, Razorpay offline, two processes, wrong counter (N14), too many promised.
