# ADR 0025: Razorpay provider

Date: 24 Dec 2026 · Status: accepted · Task 6.2
PRD: §7 (we own this code), §9, CO-06, §12 (card data), T33; carries out ADR 0024 (the Prompt Book calls it "ADR-010")

## Context
Medusa's payment module needs a provider for Razorpay. ADR 0024 decided what a payment means and who confirms an order. Here is how we
talk to Razorpay, and what its test account really does (tried on 24 Dec 2026, orders without a customer, no money).

| Tried | Seen |
|---|---|
| Same receipt with `unique_receipt: true`, one after the other | The same order comes back |
| Same receipt, **another amount** | 200 and the **old order with the old amount**, without a warning |
| Same receipt, 6 calls at the same moment | **Two different orders** (one of the six got its own) |
| Same receipt without `unique_receipt` | A new order each time |
| Receipt of 41 characters | Accepted, although the documentation says 40 |
| `automatic_expiry_period` 10 | Refused: 12 minutes to 5 days |
| Payment that doesn't exist | 400 "Payment older than 180 days", not 404 |

## Decision
1. **Own small client** (`src/lib/razorpay/client.ts`), no package: three calls, time limits, a check of every answer. Razorpay's package 2.9.9 has
   no field for the refund key in its types, and brings its own HTTP library.
2. **The keys decide test or live.** Both or neither in `.env`. Without keys the shop runs and nobody can pay online. A copy that isn't the live shop refuses
   live keys, and the live shop refuses to start without them.
3. **`checkout_attempt`** is the source of the amount. `openAttempt()` keeps the open attempt while hold, way of paying, amount and `version` are
   the same; otherwise it makes a new one and marks the old one `superseded`. The task says "re-use if the amount is unchanged"; we also look at
   `version`, because the same amount can stand for other pieces (ADR 0024, 2.1). The database allows one open and one accepted attempt per hold, and
   never a change of the amount.
4. **The attempt is the receipt**, so a new amount always has a new receipt. The answer must have our amount, currency and receipt, otherwise nobody
   gets the order and the owner is told.
5. **Our database decides which Razorpay order counts:** the first one saved. Everybody gets that one. A second order from the same moment is
   never shown to anybody, so it can't be paid.
6. **In Medusa's words**, only a captured payment of our order, amount and currency is `captured`. `authorized` stays `pending`, or Medusa would
   record a payment before the money is there. A failed try stays `pending` too, because it can still succeed.
7. **Money never moves from here:** capturing is Razorpay's, `cancelPayment` and `deletePayment` do nothing, `refundPayment` refuses until Task 7.2,
   and Medusa's way for webhooks answers "not supported" (Task 6.3 has our own).
8. **Only reading calls are repeated** (3 tries, 3 seconds each, 8 in total). Making an order has 8 seconds and isn't repeated by itself; the
   customer's next tap is safe because of the receipt.
9. **What we keep:** ids, amount, status, method, time. Email, phone, UPI id and card data in Razorpay's answers are thrown away when read.
   Errors have neither keys nor what was sent.
10. **Browser's callback** (`src/checkout/razorpay-callback.ts`): the order must belong to this cart, the signature must fit, then Razorpay is asked. An old
    window that was replaced in another tab is accepted too: the first payment wins (T30).

## Alternatives
- Razorpay's package: see 1. Medusa's community plugins: PRD §7 wants our own code.
- One lock around the call to Razorpay: it would hold a database connection for seconds. "First saved wins" needs none.
- Showing `authorized` to Medusa: see 6.

## Consequences
- Nobody can pay yet. Task 6.4 calls `openAttempt()` from `startPayment`, 6.5 opens the callback's address and confirms the order.
- Until 6.5 closes Medusa's own payment address, the provider refuses there everything that isn't one of our attempts (tested).
- An unpaid order at Razorpay can't be cancelled there. A replaced one can be paid in an old window; Task 6.6 handles the second payment.
- Paid, failed and authorized examples in the tests come from Razorpay's documentation. Real ones: a captured and a refunded card payment (6.9); the others follow in 2B.2.

## What we rely on
Razorpay's pages: the list in ADR 0024. Medusa 2.25.1: `AbstractPaymentProvider`, `ModuleProvider(Modules.PAYMENT, …)`, `createPaymentSession`,
`authorizePaymentSession` (read in the installed package).
