# ADR 0032: What the review of Phase 6 changed

Date: 25 Dec 2026 · Status: accepted · corrections of Phase 6, asked for by the owner ("Fix all 15 faults")
PRD: §10, §12, §21, OF-01, CO-07, CO-10, AD-17, AD-21, T08, T13, T32, T33, T34, T35, T42, N13; decision 9. Changes ADRs 0022, 0023, 0024 (2.1, 3.4), 0027 (9), 0028 (10) and 0030

## Context
An independent review found 15 faults (`docs/reviews/phase-6-review.md`). The two worst had one cause: Medusa 2.25.1 saves a change of the cart in two steps. First the pieces, a moment later the discount for them. Whoever
tapped Pay in between paid far too little.

## Decision
1. **We check every discount ourselves.** `discountIsRight()` works out what the coupon gives on the pieces of this moment. If Medusa's amount differs by more than one paisa, there is no total: the cart is worked out again, up to five times,
   and then the answer is 409 `busy`, "please try again". Pieces and discounts are read in one statement, so they are of the same moment.
2. **The coupon is part of `version`.** Two coupons that save the same amount are no longer the same total.
3. **Choosing and removing a coupon wait for the lock of the cart,** so they never happen in the middle of a Pay.
4. **A coupon is used by every payment that can still arrive,** found through the snapshot of its attempt, also if it was taken off the cart since. It is free again when the hold has ended.
5. **Too late is too late (decision 9).** If a payment was *started* after the order closed (60 minutes after Pay, a setting), there is no order: outcome `too_late`, refund request `paid_too_late`, a message to the customer, a point for the owner. No
   apology coupon, because the pieces weren't sold to somebody else. What counts is Razorpay's `created_at`. A payment that was started in time and that we hear of days later still makes the order. ADR 0024, 3.4 said that every late payment does.
6. **A hold with an accepted payment counts like `confirming`** everywhere: a new tap on Pay finishes it first, and the minute job never ends it. That job first locks the row and then looks for payments.
7. **Another email address or a login between two taps is a new attempt.** The order goes to the person as they are at the last tap.
8. **Limits against blocking the stock.** Open payments: as before 3 per person and 10 per connection, but a guest is the same person only on the same connection. Otherwise anybody could keep others from paying by typing their phone number or email.
   New: **cash orders that wait for their confirmation**: 3 per phone number, 20 per connection. More per connection than for payments, because they wait for up to 24 hours and many phones in India share one connection.
   Constants in the code, like the others. Whoever meets a limit can pay online or confirm an order.
9. **Order checks look at the last phone number,** not at the one of the first tap.
10. **The counter sale locks the row of the stock first and then counts,** in two statements. One statement sees the database as it was before it waited. So the last piece is safe even without the lock in Redis.
11. **Medusa's `/admin/workflows-executions` can only be read.** Its "run" could do everything that we had closed elsewhere.
12. **Logs get the kind of an error, never the database's own text:** `errorNote()` instead of `scrubText(String(error))`. The database puts the values of a refused row into its text.
13. **Whole pieces only,** on all of Medusa's routes that put something into a cart, and at most 10,000.
14. **A build of the shop without Cloudflare's site key is refused,** as it is without the shop's own key.
15. **Jobs put what failed at the end of their queue,** so that a few hopeless ones don't keep the others waiting.

## Alternatives
- Holding Medusa's own lock of the cart while we read: its recalculation takes the same lock, so we would wait for ourselves. And it would trust an amount that we can check.
- Our own calculation instead of Medusa's: Medusa's cart and ours would show different totals. Now both must agree.
- Proof of the phone number (a code) before a cash order: stronger, but one more step for honest customers. The owner can decide that when there is misuse; the numbers are on the call list.
- New settings for the limits: nobody needs to change them in daily work.

## Consequences
- **Our rule and Medusa's must always agree, or an honest customer can't pay.** `discount-check.spec.ts` compares them on random carts, before and after a change. A new kind of coupon needs its line in `discountIsRight()`. After an update of Medusa this spec
  is the first to look at.
- While a customer keeps an open payment window with a once-only coupon, they can't use that coupon in a second cart. It is free again when the hold has ended.
- Somebody with many phone numbers and many connections can still block pieces with cash orders for up to 24 hours. The owner sees them on the call list and can cancel them.
- A refund made by hand in Razorpay's dashboard in the second between "accepted" and "in the books" can still leave an order unfinished, with alerts (runbook 4). Refunds come into the shop's own admin with Task 7.2.

## Proof
`review-phase6.spec.ts` (one test or more for each fault of the reviewer), `phase6-edges.spec.ts` (8, 9 and 1 with cash), `discount-check.spec.ts`, `error-note.test.ts`, `rules.test.ts`.
