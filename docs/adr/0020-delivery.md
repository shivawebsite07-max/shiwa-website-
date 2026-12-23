# ADR 0020: Delivery options, fees and dates

Date: 23 Dec 2026 · Status: accepted · Task 5.3
PRD: CO-05, CT-06, PD-09, §21; decisions 9 and 15, Q1; builds on ADR 0016 (pincodes) and ADR 0018 (settings)

## Context
Standard delivery is free from ₹999 after coupons, else ₹79. Same-day delivery in Delhi NCR costs ₹149, for listed
pincodes and pieces on the shelf, ordered before 1 pm. Customers see a date. Shiprocket comes in Phase 9.

## Decision
1. **Our rules are pure functions** in `src/shipping` (`dates.ts`, `options.ts`). Everything else asks them: the store
   routes, Medusa, and later the totals (5.6).
2. **Two Medusa shipping options with a calculated price,** from our own fulfillment provider (`shop_delivery`). It reads the
   cart and the settings from the database. Medusa asks again whenever pieces, coupons or the address change, so the
   fee in the cart is always current. A change in Shop settings needs no change of the options.
3. **Whether an option is possible is a rule on it** (`standard_possible`, `same_day_possible` = "true"). Our hook gives the
   answer in both Medusa workflows that list options. A chosen delivery that is no longer possible is taken away.
4. **Dates:** the latest day is shown ("Delivery by Tue, 29 Dec"). Only working days count, in Indian time: no Sundays, no
   days from the holiday list. Dispatch 1–2 days + courier 2–5 days = the 3–7 days of CO-05. Made-to-order days are added
   in front; the slowest piece decides.
5. **After the cut-off** the same option is called next-day delivery, for the same fee. If the shop is closed the next day:
   "Next working day delivery".
6. **Couriers behind an interface,** `ServiceabilityProvider`. `StaticProvider` says yes to every pincode except those
   listed in Shop settings. **This is our estimate, not a courier's answer**, until Phase 9.
7. **The saving for paying online doesn't count** against the free-shipping amount, so paying online never costs somebody
   their free shipping (told to the owner on 23 Dec 2026).
8. `GET /store/carts/:id/delivery` for cart and checkout; `GET /store/pincode/:pin` for product pages. Neither is cached: the
   answer changes at 1 pm and at midnight.

## Alternatives
- Flat prices with Medusa price rules on the item total: the amounts would exist twice, in the rules and in Shop settings.
- A date saved with the cart: it would be old when somebody pays the next day.

## Consequences
- The fee and date must be worked out again when payment starts (5.6) and be saved with the order (Phase 6).
- For orders made or changed by staff the provider gives no price: staff type the amount.
- Coupons must be made tax-inclusive (5.5), otherwise Medusa's discount is smaller than what the customer sees.
- Medusa's manual provider stays for returns.
