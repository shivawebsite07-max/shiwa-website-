# ADR 0026: Razorpay's webhooks

Date: 24 Dec 2026 · Status: accepted · Task 6.3
PRD: §9 (Razorpay row), §10 ("eight rules"), Appendix B, T29, T39; carries out ADR 0024, section 4

## Context
Razorpay tells us about payments with webhooks: at least once each, in any order, with an answer within 5 seconds, and after 24 hours of failures it
switches the webhook off. A message that we answered with 200 never comes again. ADR 0024 decided on our own route, our own table and Medusa's queue.

## Decision
1. **Route `POST /hooks/razorpay`:** signature over the message as it came, then one insert, then 200. Wrong or missing signature: 400, nothing saved. If the
   insert fails: 500, and Razorpay sends it again. Medusa's `/hooks/payment/*` answers 404.
2. **`payment_event`** holds ids, type, amount and times, never the message. It is also the list of work: `open`, `done` or `failed`. The ADR 0024 columns, plus
   `status` (easier to ask for than a mix of times) and `dispute_id`.
3. **Event id:** the header, otherwise the hash of the message. The header isn't signed, so a known id with **another** message is saved under its hash and
   reported. Ignoring it could lose a payment; handling it twice does no harm.
4. **The worker takes a row for 2 minutes** and counts the try when it takes it. A worker that dies loses the row, and one that comes back late can't overwrite the
   result (it must still have the same number of tries). A row that kills its worker every time ends as `failed` too.
5. **9 tries:** at once, then after 1, 2, 4, 8, 15, 30, 60 and 120 minutes. Then `failed` and an alert. A message that can't succeed (unreadable, no payment in it) is
   `failed` at once. The alert goes out before the row is closed: rather twice than never.
6. **The queue only makes it quick.** The route waits half a second for it at most. The job `checkout-timers` takes whatever is due every minute.
7. **`confirmOrderFromPayment()`** exists with its reading half: ask Razorpay, find our attempt, judge. Its writing half is Task 6.5. Until then a payment that is right
   stays open and ends as `failed`, so nobody can take it for done.
8. **Failed jobs:** the task asks for a `failed_jobs` table. A failed event is a row here with its reason (`GET /admin/payment-events?status=failed`); a copy elsewhere could differ.
9. **Secret of its own**, `RAZORPAY_WEBHOOK_SECRET`; the live shop doesn't start without it. `RAZORPAY_WEBHOOK_SECRET_OLD` is accepted too, because Razorpay signs repeats of older
   messages with the old secret. Five refused messages in an hour alert the owner: a wrong secret would otherwise go unnoticed for a day.
10. **13 events:** `payment.authorized/captured/failed`, `order.paid`, `refund.created/processed/failed`, and all six `payment.dispute.*`. Not needed: `payment.pending`,
    `payment.downtime.*`, `refund.speed_changed`. A test compares the code with the owner's guide.
11. **Kept for one year** like other logs (PRD §19); open rows are never deleted.

## Alternatives
- BullMQ of our own: ADR 0024, 4.4.
- Saving the whole message: personal data that we would have to protect and erase, for facts that Razorpay gives us at any time.
- Trusting the signed message: it can be old. Razorpay's answer is how things are now, and makes the order of events unimportant (T39).

## Consequences
- T29 and T39 are proven for the log and the decision. "One order, one ledger row, one message" follows in 6.5, refunds in 7.2.
- A payment that belongs to no order of the shop, for example from a payment link, alerts the owner. Wanted: it is money that nobody expects.
- The events come through the tunnel only while the owner's computer runs it; missed ones can be sent again from Razorpay's dashboard for 7 days.

## What we rely on (24 Dec 2026)
Razorpay: [set up](https://razorpay.com/docs/webhooks/setup-edit-payments.md) (2xx within 5 seconds) · [validate and test](https://razorpay.com/docs/webhooks/validate-test.md)
(signature, event id, old secret, blocked addresses) · [best practices](https://razorpay.com/docs/webhooks/best-practices.md) (24 hours) ·
[payment](https://razorpay.com/docs/webhooks/payments.md), [order](https://razorpay.com/docs/webhooks/orders.md), [refund](https://razorpay.com/docs/webhooks/refunds.md) and
[dispute](https://razorpay.com/docs/webhooks/disputes.md) events. Medusa 2.25.1: `bodyParser.preserveRawBody` and `req.rawBody` (read in the installed package).

**Owner's trial (25 Dec 2026, IST):** Razorpay's dashboard accepts an address of `trycloudflare.com`, but **nothing was delivered** to it: two captured test payments and a refund,
webhook in test mode, enabled, with secret and all 13 events. The same address took a POST from the internet and answered 400. Its log shows no request of Razorpay.
Probably such addresses are blocked silently; its documentation says so of "many" tunnels, without naming this one. The cause isn't proven.

**Not verified yet:** a real message from Razorpay, so also that each one carries `x-razorpay-event-id`. Task 2B.2, on the server with our own domain (6.9 had no other way in).
