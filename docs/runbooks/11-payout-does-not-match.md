# Runbook 11: Razorpay's payout and the shop's books differ

**For:** the owner and the accountant. **Time:** 10 minutes for each point. **Goal:** every rupee is explained.

## You notice it when
Telegram says "Razorpay's payouts and the shop's books differ in … points". Every night the shop reads what Razorpay has paid into the bank account and compares it line by line. The points are in the list of open points (`GET /admin/checkout-exceptions`; the page comes
in Phase 11).

| Point | What it means | What to do |
|---|---|---|
| `settlement_unknown` | Razorpay paid out, or took back, money of a payment or refund that the shop doesn't know | Look the id up in Razorpay's dashboard. A payment link or another website on the same account? Then note that. An order that is missing? Runbook 4 |
| `settlement_differs` | The shop knows it, but with another amount | Compare payment, fee and payout in the dashboard. Ask Razorpay's support when the sum is wrong |
| `settlement_correction` | Razorpay has corrected something by itself | Read the description in the dashboard. Then the accountant writes it into the books as an adjustment, with the reason |
| `payment_not_settled` | A customer paid more than 10 days ago, and the money isn't in the bank account | Look at the payment in the dashboard: on hold? Ask Razorpay's support. When the money comes, the point closes by itself |

## Finish a point
Close it with a note that says what it was (`POST /admin/checkout-exceptions/:id/resolve`). The note stays for the accountant.

## Not a problem
- The payout is smaller than the sales: the fees, the GST on them and the refunds are taken off. All of them are in the month's sheet for the accountant.
- Nothing was paid out on a Sunday or a bank holiday.
