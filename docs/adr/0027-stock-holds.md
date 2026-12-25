# ADR 0027: Stock holds

Date: 24 Dec 2026 · Status: accepted (point 9 changed by ADR 0032) · Task 6.4
PRD: §10 (stock reservations, counter sales), CT-05, CO-10, AD-22, T07, T12, T42; carries out ADR 0024, sections 1.1 and 2

## Context
ADR 0024 decided how pieces are set aside while somebody pays. This one records what was decided on the way, and where the code differs from the design.

## Decision
1. **`POST /store/carts/:id/pay`** with only `{ method: "online" }` and the version of the total. The answer has what Razorpay's window needs: public key id, order id, amount,
   seconds left, hidden ways to pay. Cash is known to `startPayment`, but the route refuses it until 6.8 can make the order.
2. **One set of checks**, `src/checkout/before-payment.ts`, for this route and for Medusa's own payment route until 6.5 closes that. New: an order needs a complete address and a
   chosen delivery. A sold-out piece answers `sold_out` with each line, before Razorpay is asked for anything.
3. **The hold is written inside the stock locks**, not before them as in ADR 0024 (S4). So a customer who is too late leaves no row behind, and the lines are final: from the shelf
   or made to order is known by then. They can never be changed.
4. **Nobody waits in vain:** when the lock takes too long, we look at the stock once more. If the piece is gone by then, the answer is "sold out"; otherwise "please try again".
   It stays true that a slow lock alone never means "sold out".
5. **Razorpay is called outside the stock locks**, but inside the lock of the cart. If it can't be reached, the pieces stay held and the next tap goes on.
6. **The snapshot has two parts.** `checkout_attempt.snapshot` (pieces, amounts, GST, delivery, reasons for a check by hand) can't be changed. `buyer` (email, addresses, text of the gift card)
   can only be emptied: 7 days after a hold ended without an order, or by "Delete my data". The PAN is in neither.
7. **The version of the total covers both addresses** as a keyed hash. A plain hash would let somebody guess an address from it.
8. **A customer's own hold counts as free for them.** Otherwise the last piece would look sold out to the one who is paying for it.
9. **Limits:** 3 open holds per customer or phone number, 10 per internet connection. Constants in the code, not settings: nobody needs to change them in daily work.
10. **End of a hold:** only an `authorized` payment makes us wait (5 minutes at most). `created` doesn't: everybody who was sent to the bank and gave up has one. Replaced
    attempts are asked for too, because their window can still be open. A captured payment keeps the pieces until it is an order; after 15 minutes the owner is alerted.
11. **`keepHoldForPayment()`** (a payment has arrived: from now on nothing ends the hold) and **`convertHoldToOrder()`** (the order counts) are two steps, because 6.5 makes the order in between.
    Neither touches the stock in the usual case.
12. **The coupon** is kept exactly as long as the pieces, and is free again with them.
13. **Counter sale:** `sellAtCounter()` is ready with the same lock. Its route comes in 6.8.
14. **Hidden ways to pay (AD-22):** the server sends the list, the shop's page passes it to Razorpay's window (`config.display.hide`). Razorpay documents no way to refuse a method on its server, so a
    payment made anyway still counts: the customer has paid. If every way is hidden, online payment is off, on the server.

## Alternatives
- A hold row before the locks (ADR 0024): 49 closed rows for every sold-out rush, and lines that may turn out wrong.
- Taking the pieces when they go into the cart: they would be blocked by people who only look around.
- Razorpay's `checkout_config_id` for hidden methods: it is set up by hand in their dashboard, so our switch couldn't change it.

## Consequences
- While a hold runs, Medusa's own cart routes still count its pieces as taken. Raising the quantity of a piece whose rest is held by the same customer is refused for up to 15 minutes. Removing the line works.
- A piece is taken from one place. If the shop ever has two stock locations, an order for more than one of them has alone is refused.
- `inventory_level` can't go below 0 any more. Packing a made-to-order piece must first book it in (ADR 0024, 2.4; Task 9.2).

## Proof
`stock-race.spec.ts`: 50 at once for the last piece give 1 hold and 49 "sold out" (T07) · counter against website, 20 rounds (T42) · 50 carts with two pieces in mixed order (N2) · a payment
at the moment the hold ends, 25 rounds with two workers (N8) · the trigger alone, without our locks (N1) · packing and shipping the last piece (N9). `holds.spec.ts`: the rest, with T12 part 1.

## What we rely on
[Razorpay's window: hide methods](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/configure-payment-methods/supported-methods.md) and `timeout` in whole seconds. Medusa 2.25.1:
`createReservationItems` writes all its lines or none; `deleteReservationItemsByLineItem` twice does no harm (both tried).
