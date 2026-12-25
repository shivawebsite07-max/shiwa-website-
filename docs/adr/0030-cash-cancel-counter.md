# ADR 0030: Cash orders, cancelling before packing, and sales across the counter

Date: 24 Dec 2026 · Status: accepted (limits for cash orders and the lock of the counter sale: ADR 0032) · Task 6.8
PRD: Flow C, OP-04, OP-05, CO-07, AD-17, AD-21, §10, §11, T14, T20 (first part), T24, T41, T42; carries out ADR 0024, 2.8 and section 5

## Cash on delivery
1. **The tap on "Place order" is the order.** `startPayment()` does the same as for a payment: switches, coupon, totals and rules once more, then the pieces. Instead of a Razorpay order the attempt is
   accepted at once and `finishHold()` makes the order. One way for both means the same safety after a crash: the minute job finishes it.
2. **A second tap gives the same order.** Afterwards the same cart can't be paid online any more; a UPI payment that was still on its way goes back as "double" (ADR 0028).
3. **Status "COD placed"** until the customer confirms. `confirmCashOrder()` is what the staff's route calls now and the WhatsApp button will call (Task 10.2). An order that must be checked goes from there to "On hold".
4. **Known customers:** only a cash order that was *delivered* counts as an earlier one (AD-17). Otherwise a small order placed one minute before would open the way for a big one.
5. **Refused parcels** count by themselves when a cash order gets the status "RTO", in the same step. After 2 (a setting) there is no cash for this phone number and account.
6. **Times:** after 12 hours an order is on the call list (`GET /admin/cod-calls`) and the owner gets one alert; after 24 hours it is cancelled, unless it was confirmed in that very moment. Both are settings.

## Cancelling
7. **Until "Packed", by customer, staff or timer, always through `cancelOrder()`.** Status, reason and the request to send the money back are written in one step. Then come the pieces, Medusa's order, the message
   and the alert; the minute job repeats what stopped halfway.
8. **`order_cancellation`** keeps one reason per order: who wanted it and a few words. The database doesn't let it be changed. Customers choose from a short list, or say nothing: no persuading (PRD §16).
9. **The whole payment goes back**, nothing is kept. Until Task 7.2 the owner sends it in Razorpay's dashboard; the alert says how. The coupon can be used again. The invoice number stays used (no gaps); the credit note
   follows in Phase 8.
10. **In the account and with a guest's pass:** the pass proves the same as the login does for this one order.

## Counter sale
11. **`POST /admin/counter-sales`** with code, quantity and a key per tap. The same key gives the same answer; for another sale it is refused.
12. **The stock is lowered with SQL, not with Medusa's `adjustInventory`** as ADR 0024 planned: Medusa uses its own transaction, and a crash in between would leave a sale without its line in the log, or a repeated tap that sells
    twice. The third exception to "never write Medusa's tables" (`src/lib/db.ts`), under the lock of that piece.
13. **`counter_sale` is the audit log** of these sales: who, what, when, how many are left. Never changed or deleted. A mistake is put right by correcting the stock in the admin.
14. A code of a product with several sizes is answered with the choice. Middle time of 15 sales on the build computer: 10 ms (wanted: under 300). A test watches the limit.

## Alternatives
- Cash orders through Medusa's `completeCart`: another way with other rules, without our holds.
- Cancelling with Medusa's `cancelOrderWorkflow`: it sends money back itself, without our refund request.

## Not done here
Buttons in WhatsApp (10.2) · pages for staff (11.2, 11.3) · sending refunds (7.2) · credit note (8.x) · the checkout page's "Place order" (13.3; the test page of 6.9 has it).

## Proof
`cod.spec.ts` (15 cases), `counter-sales.spec.ts` (6), `stock-race.spec.ts` (T42, 20 races).
