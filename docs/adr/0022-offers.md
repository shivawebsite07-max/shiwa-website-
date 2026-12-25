# ADR 0022: Coupons and the saving for paying online

Date: 23 Dec 2026 · Status: accepted (points 4 and 6 changed by ADR 0032) · Task 5.5
PRD: OF-01, OF-02, OF-03, CT-03, CO-13, PD-16, AD-08, §12 (coupons), §21, T08, T35; decisions 11, Q1 and Q2; builds on
ADRs 0015, 0017, 0018 and 0020

## Context
Medusa 2.25.1 promotions know % off, fixed off, buy X get Y, rules, dates and limits (read in the installed code). Missing or
unsuited: minimum cart value, first order, online payment only, customers without an account, and a sentence that says why a
coupon doesn't fit. Medusa counts a use only **when the order is made, after the payment**: two tabs could both pay with the
last use, and one paid order would then be refused. The same happens when a coupon ends while somebody is paying.

## Decision
1. **Medusa keeps the code and works out the discount per line.** Our table `coupon_terms` has every condition, including
   dates and limits. Medusa's own limits, budgets and campaign dates stay empty, so they can never refuse a paid order.
2. **Which coupon a cart uses is only in our table** `cart_coupon`, one per cart. Each promotion is "automatic" with the
   rule `chosen_coupon = its code` and counts only pieces marked `fits_coupon`. Both answers come from our hook on
   `updateCartPromotionsWorkflow`. Medusa asks it after every change, so a coupon goes when the cart gets too small and
   comes back by itself. Without our answer nothing applies.
3. **No way around it:** Medusa's own coupon routes and `promo_codes` are closed for the shop; in admin, promotions and
   campaigns can only be changed on our page Promotions → Coupons.
4. **A use is taken when the payment starts** (`holdCoupon`). One transaction locks the coupon's row, checks everything again
   and holds it as long as the stock (15 minutes, a setting). A use = a hold that hasn't ended, or an order that wasn't
   cancelled. So there is nothing to give back when a hold ends, and no moment without protection between payment and order.
   A coupon held for a payment still counts if it ends meanwhile.
5. **If the coupon is gone at that moment,** it is removed, the customer is told once, and the payment starts only at the next
   try. Nobody pays more than what was shown.
6. **The same customer** = the same account, phone number (keyed hash) or, for "first order", email. Without a delivery
   address it is checked when paying. An extra lock per person stops two different first-order coupons at once.
7. **Free delivery** makes our own standard fee ₹0 (src/shipping). Same-day delivery stays paid.
8. **Whole paise:** Medusa splits ₹100 over three lines as 33.333…; `roundTogether` gives parts that add up exactly.
9. **Never free:** at most 90% off, and a fixed amount needs a higher minimum order. An order of ₹0 can't be paid online.
10. **One coupon plus the saving for paying online** (Q2). The saving is worked out on the pieces after the coupon, isn't
    counted for the free-delivery limit, and is a line of its own. The server gives it only for online payment.
11. **Sales without a code** (OF-02) are Medusa price lists (Task 3.4). `ends_at` and `sale_ends_at` are only in an answer
    when there is a real end. The end of a coupon can be moved to earlier, never to later (OF-03, PRD §16).
12. **Apology coupon** (added after the Phase 5 gate; PRD §10, T32): `giveApologyCoupon(container, paymentId)` in `apology.ts` makes a secret
    code that works once, for the amount in the settings (0 = none), from ₹1 above that amount, without an end date. The column
    `given_for` is unique, so one payment never gets two, also when a job runs twice at the same moment. Task 6.6 calls it.

## Alternatives
- Medusa's usage limits and campaigns: counted after the payment, see above.
- Our own calculation of every discount: more code, and orders in admin wouldn't show the coupon.
- A trigger that counts uses: the row lock already lets only one through, and the test fails without the lock.

## Consequences
- **Phase 6** calls `holdCoupon` where it holds the stock (also for cash), `releaseCoupon` after a failed payment, and must
  replace `holdCouponForOrder`: a paid order may never be refused because of a coupon.
- Medusa's admin shows these promotions as "automatic". The end of a price list (a sale) can still be moved to later there: staff
  must not do that once customers have seen it.
- Medusa leaves the coupon out of an order that is edited later, because the hook only knows carts: look at it in Phase 8.
- Somebody who types another person's phone number can learn from "already used" that this person ordered here. That can't be
  avoided without an account; there is a limit of 30 tries a minute.
- "Delete my data": the use still counts, without saying whose it was. Unused choices go after 30 days.
