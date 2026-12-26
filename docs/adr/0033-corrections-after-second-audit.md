# ADR 0033: What the second audit of Phases 1 to 5 changed

Date: 26 Dec 2026 · Status: accepted · corrections of `docs/reviews/phase-1-5-second-audit.md`, asked for by the owner ("Yes, fix them")
PRD: §10, §12, §21, OF-01, CO-07, CO-10, AD-01, T33, T35, N13; decision 9. Changes ADR 0032 (4 and 5), 0027 (limits) and 0007 (import)

## Context
Two tricks with an open payment window still worked. A coupon for one use could be used in several carts, one window after the other (T35). And whoever tapped Pay again within each hour could pay an old, lower total days later (T33).

## Decision
1. **A payment that arrives after its 15 minutes must claim its coupon.** While the 15 minutes run, the coupon belongs to that cart, as before. Afterwards it is free for others, like the pieces. If a payment for the first window then arrives,
   `claimCoupon()` counts again, on the locked row of the coupon, in the transaction that accepts the payment. Is a use left, the customer gets the order. Is it used up, there is no order: outcome `coupon_used`, refund request
   `paid_coupon_used`, a message to the customer, a point for the owner. The same for a window that was replaced, and for a cart that was closed.
2. **Only the limits count then:** uses in total, uses per person, first order only. A coupon that has ended or was switched off in between still belongs to whoever saw its discount (as in ADR 0024).
3. **A use counts from the moment a payment is accepted,** not only when the order is made. Between the two there may be a crash.
4. **Every window has its own end.** When a tap on Pay replaces an attempt (another total), `checkout_attempt.held_until` keeps the end of the 15 minutes as they were. A payment started after that end plus the rest of the hour is `too_late`, also if a newer
   window is open; that one goes on. A trigger in the database refuses to change `held_until` once it is set.
5. **The last pieces: 45 minutes, then a pause of 15.** `checkout_hold.held_since` says since when the same person has had these pieces without paying, in this cart or another one. After 45 minutes a new tap on Pay is refused (429 `held_too_long`, with the
   time at which it works again), but only online and only if nothing would be left for others. Who is the same person: as for the open payments in ADR 0032 (8).
6. **An import writes the difference, not the number** (`changeStockStep`), inside the lock on the stock and never below 0. A sale in the same second is no longer written over.
7. **Odd requests get 400, not "unknown error":** the null character and broken characters in an address, a query or a body, a negative `limit` or `offset`, and a date filter that is no date or is empty (`src/api/_guards/odd-input.ts`, before all shop, admin and login The words of our own search are left to the search, which drops such characters itself (SR-01). A delivery price is only worked out for a way that has a calculated one.
   routes). Medusa's price of an unknown delivery option is 404.
8. **At login a cart with a running hold is left alone.** Before, we asked Medusa's payment collection, which we don't use (ADR 0024).

## Alternatives
- Keeping the coupon for the whole hour: a customer who left a window open couldn't use their coupon in another cart for an hour, and neither could anybody else when it is the last use. The link in the reminder message would show them a refusal.
- Ending the old window at Razorpay: an order there can't be cancelled.
- Counting whole quarters of an hour instead of `held_since`: changing the cart in minute 14 would start again at zero.
- A pause for all pieces, not only the last ones: would annoy honest customers and protect nobody.

## Consequences
- Rarely, a customer who pays between minute 15 and 60 gets the money back because the coupon was used up elsewhere. Without this rule the shop would give the discount twice.
- Whoever changes phone number **and** connection can still hold the last pieces longer. That costs work each time, and the limits per connection stay.
- The two times (45 and 15 minutes) are constants in `src/checkout/holds.ts`, not settings, like the other limits against misuse.
- Two migrations: `Migration20261226145627` (checkout) and `Migration20261226145628` (order-ops). Attempts that were replaced before get an end of at most 15 minutes after they were replaced.

## Proof
`audit-coupon-once.spec.ts`, `audit-old-price.spec.ts`, `audit-login-cart.spec.ts`, `audit-odd-input.spec.ts`, `odd-input.test.ts`, `holds.spec.ts` ("one person can't keep the last pieces from everybody"), `import.spec.ts` ("a sale in the same second as the import isn't
written over").
