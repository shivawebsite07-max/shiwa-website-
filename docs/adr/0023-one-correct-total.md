# ADR 0023: One correct total

Date: 23 Dec 2026 · Status: accepted (points 2 and 4 changed by ADR 0032) · Task 5.6
PRD: CO-08, CO-15, CT-04, CT-05, CT-08, §12 (every rupee), T33; builds on ADRs 0003 and 0018 to 0022. Formula: `docs/pricing.md`

## Context
Medusa 2.25.1 keeps its own cart total. It doesn't know the saving for paying online, the COD fee or gift wrap, its discounts
and taxes have parts of a paisa, and it keeps the price at which a piece went into the cart until the cart changes. A customer
could pay an old price, or see one total and be charged another.

## Decision
1. **`computeCheckoutTotals(container, cartId, { paymentMethod, shippingOptionId, ip })` is the only source of a total.** The
   cart, the start of a payment, the COD and PAN rules and (Phase 6) the check of a payment use it. The arithmetic is a pure
   function, `priceOrder`. It adds up in two ways, and throws if they differ: then nobody is charged.
2. **The cart is brought up to date first.** We compare each line with Medusa's price of this moment, and the discount with
   the state of the coupon. Only if something is old do we run Medusa's own `refreshCartItemsWorkflow` with `force_refresh`.
   If another change holds Medusa's lock on the cart for too long, we look again, up to three times. So reading the totals can
   change the cart. That is wanted: Medusa's cart and ours never show different prices.
3. **Changes are said, not hidden.** `cart_shown_price` keeps the price the customer knew, until they start to pay with the new
   one. Each warning says if it stops the payment (sold out, less stock, not sold any more or without a price, no delivery, COD
   not possible, switches) or not (price changed, coupon ended).
4. **Nobody pays a total they haven't seen.** `version` is a short hash of all amounts. The payment must send the one from the
   page (`x-total-version`). If it is missing or another one is right by now, the answer is 409 with the new totals. The browser
   never sends an amount, so there is none to trust.
5. **Order of the checks:** the coupon is held first, then the total is checked. A refusal keeps the hold: it ends by itself,
   and the customer usually tries again at once. A coupon that ends while it is held still counts (ADR 0022). A repeated try
   doesn't make the hold of an ended coupon longer.
6. **A price or total in a request is refused and noted** (T33) on all cart, payment, delivery and order routes, also deep
   inside `data` or `metadata`. The log has the names of the fields, never values or ids. The owner is warned when one visitor
   does it often. The PRD says "ignored"; refusing is stricter, and nothing in our shop sends such a field.
7. **The online saving is shared over the pieces** in proportion, so the GST per line is on what is really paid.
8. **COD limit, PAN and order checks** look at the total without the online saving and the COD fee. The way of paying must not
   change what is allowed. The shop isn't told that an order will be checked by hand.
9. **Gift wrap:** one per order, one price, card up to 200 characters. A price of ₹0 means "not offered". If it is switched
   off later, it is left out and the customer is told. Cards are personal: they are in the export, "Delete my data" removes
   them, and unused ones go after 30 days.
10. **fast-check** (test tool, approved by the owner) checks the rules of the formula on 2,000 random carts each.

## Alternatives
- Medusa's totals with our amounts as extra lines or adjustments: parts of a paisa stay, and each extra needs its own detour.
- Refreshing the cart on each read: slower, and it takes a lock each time.
- Comparing an amount sent by the browser: a different discount and fee can give the same sum, and it teaches the page to send
  amounts.

## Consequences
- A new shop page must ask for the totals and send their version when it starts a payment.
- **For Phase 6:** the Razorpay order is made for `grand_total_paise`, never for the amount of Medusa's payment collection.
  Pieces, stock and prices stay fixed while a payment is held: today a second tab can still change the cart between the check
  of the total and the start of the payment. "Complete" must check the paid amount against the totals. The order keeps a copy
  of all amounts, gift wrap and card included. For a COD order, Medusa's discount of a coupon that is only for online payment
  must be removed.
- The shop passes the visitor's address on (`callerHeaders` in the storefront's `cart.ts`). Without it, all customers would
  share one limit and look like one buyer to the order checks (AD-17).
- Until then Medusa's order total differs from ours (no saving, COD fee or gift wrap). No real order can be made before Phase 6.
