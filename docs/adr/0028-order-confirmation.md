# ADR 0028: From a payment to an order, and the status of an order

Date: 24 Dec 2026 · Status: accepted (point 10 changed by ADR 0032) · Tasks 6.5 and 6.6
PRD: §9 step 5, §10 (statuses, payments), §11, §13, CO-10, AD-17, T09–T12, T29–T33; carries out ADR 0024, sections 3 and 5

## Context
ADR 0024 decided the steps C1 to C7 from a payment to an order. This one records what was decided on the way, and where the code differs from the design.

## Decision
1. **One function, three callers.** `confirmOrderFromPayment(container, paymentId, source)` with `webhook`, `callback` (the browser) or `reconciliation`. They only bring an id; what counts is what
   Razorpay answers at that moment. It works under the lock of the cart, and each step looks first whether it is done.
2. **What a payment means is decided once** and saved in `gateway_payment` together with its consequences (`accepted`, `duplicate`, `sold_out`, `mismatch`, `unknown`). The database allows one row per payment,
   one accepted payment per hold and per order, and one order per cart.
3. **Medusa's order is made as a draft** with the ids chosen at Pay, and only shown (C7) after the step that makes it count (C6). A stop in between leaves nothing that a customer or the staff could see.
   C6 is one transaction: status, ledger row, invoice number, use of the coupon, hold `converted`.
4. **The order comes from the snapshot,** never from the cart. Coupon and online saving are price reductions per line, delivery, gift wrap and COD fee are three fees; so Medusa's total is ours to the paisa. If it ever
   isn't, the order still goes on, with a point for the owner (`order_total_differs`) and a critical alert: the customer has paid the right amount.
5. **`order_ops` has our own status**, one row per order from the tap on Pay. The list of moves is in `src/orders/moves.ts` and again in a database trigger; a test compares them pair by pair. The history is written by
   the database, so it can't be forgotten, and can't be changed.
6. **One more move than the PRD: "Pending payment" → "COD placed".** The PRD's CO-10 lets a customer change to cash after a failed payment, and that is the same order. So every order starts as "Pending payment".
7. **Check by hand (AD-17):** a paid order with a reason from `signals.ts` goes to "On hold" at once and the owner gets an alert. Whatever its status, an order with an open reason can't become "Packed"; the database
   refuses it. Only the owner can release it. Customers aren't told: it would show how to avoid the check (ADR 0021).
8. **Invoice numbers** are taken last in C6, for paid orders. `invoice_number` counts up in a trigger under the lock of its series (`26-27`), so there are no gaps when something fails. A cash order gets its number when it is
   packed: many cash orders are never confirmed, and each would leave a number without an invoice.
9. **Money that goes back** (paid twice, or too late for a sold piece) is a row in `refund_request` with a key that allows it once, a point in `checkout_exception`, an alert and a message to the customer. The owner sends it in
   Razorpay's dashboard until Task 7.2, then marks it done; we ask Razorpay whether that is true. The database refuses requests above what was paid.
10. **Money for a closed order** gets a new hold and order from the same snapshot (ADR 0024, 3.4). A newer hold of the same cart that isn't paid gives way.
11. **The first message about money that came too late counts for the cart:** if one payment for a hold was `sold_out`, a second one is `duplicate`, so one apology coupon and no second story.
12. **If the customer's data was deleted while they paid,** there is nobody to send the order to: the money goes back, without a message.
13. **Unpaid orders** close after 60 minutes (a setting). The reminder (CO-10) goes out once, 15 minutes after Pay, and only if every piece can still be had, nobody has bought in the meantime and online payment is on.
14. **The link in the reminder** (`/pay#…`) is sealed and works until the order closes. It opens a **new** cart with the same pieces, never the old one: somebody who forwards such a link would otherwise know a cart that others then type
    their address into. An account's cart needs its login. The page has a button, so programs that look at links in messages do nothing.
15. **Every way around this is closed:** Medusa's `complete`, `payment-collections` and its admin buttons for orders, payments, returns and reservations.

## Alternatives
- Medusa's `completeCartWorkflow`: it reserves again, compares prices again and sends the money back when anything goes wrong (ADR 0024).
- Statuses in Medusa's own fields or metadata: no history, and the database couldn't refuse a wrong move.
- A history written by the code: one forgotten line and nobody knows who did it.
- An invoice number when the invoice is printed: later work could then change the order of numbers.

## Consequences
- Medusa's admin shows orders, but its buttons don't work. Until our pages come (Phase 11), staff use the routes `/admin/order-ops`, `/admin/checkout-exceptions` and `/admin/refund-requests`.
- `workflow_execution` no longer gets a copy of the customer's order (ADR 0017 had to clean that).
- Order pages take status and amounts from `/store/orders/summaries` and `/store/orders/:id/summary`.

## Proof
`confirm.spec.ts`: T09, T11, T29, T33, a stop at each step C2 to C7 (T31), 5 callers at once, T12 part 2. `late-payments.spec.ts`: T10, T30, T32, N7, N16, a whole evening of messages in the wrong order.
`order-ops.spec.ts`: every pair of statuses against the database, the history, holds, 20 invoice numbers at once with failures in between.

## Not verified yet
- A real payment through Razorpay's window: docs/payment-test-script.md, on the owner's computer (6.9).
- The texts of the messages are drafts until the owner has read them (`src/messaging/order-templates.ts`).
