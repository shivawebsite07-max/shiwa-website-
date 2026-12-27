# Runbook 4: Money taken, but no order

**For:** the owner. **Time:** 5 minutes. **Goal:** the customer hears from us within 1 hour.

## You notice it when
- a customer writes "I have paid, but I have no order", often with a UTR number or a screenshot, or
- Telegram says "Money has arrived, but the shop can't work on it" or "A customer has paid, but the order can't be finished".

## Before you do anything: wait 15 minutes
The shop compares its orders with Razorpay every 15 minutes and makes missing orders by itself. The customer then gets the usual confirmation. Tell the customer:

> Thank you, we have your message. We are checking your payment and will write to you within one hour. Please don't pay again.

## Step 1: Find the payment at Razorpay
1. Open the Razorpay dashboard → **Transactions → Payments**.
2. Search with the customer's phone number, email or UTR.
3. Open the payment and copy its id. It starts with `pay_`.

| Razorpay says | Meaning | What to do |
|---|---|---|
| Nothing found | The money never reached Razorpay | The customer's bank sends it back by itself, usually in 5 to 7 working days. Tell the customer, stop here |
| **Failed** | The bank refused | As above |
| **Authorized** | The bank hasn't finished | Wait. After 45 minutes Razorpay sends it back by itself |
| **Refunded** | The money is on its way back | Tell the customer, stop here |
| **Captured** | We have the money | Step 2 |

## Step 2: Let the shop look at this payment again
On the computer or server that the shop runs on, with the id from step 1:

```bash
pnpm razorpay:reconcile pay_Abc123
```

This is always safe: the shop asks Razorpay itself and never makes a second order. It answers with one of these:

| Answer | What happened | What to do |
|---|---|---|
| `confirmed` and an order number | The order is there now | Send the customer the order number. Done |
| `duplicate` | They paid twice. There is one order | Nothing: the second payment goes back by itself, step 3 |
| `sold_out` | Too late, and the piece is sold | Nothing: the money goes back by itself, step 3. The customer has already got a message and a coupon |
| `too_late` | The payment was started after the order had closed (60 minutes after Pay) | Nothing: the money goes back by itself, step 3, also if the piece is still there. The customer has already got a message |
| `coupon_used` | The payment came after its 15 minutes, and the discount code was used up in another order by then | Nothing: the money goes back by itself, step 3. The customer has already got a message |
| `mismatch` | The amount isn't what the shop asked for | Don't send a parcel. Ask the developer |
| `unknown` | The payment isn't from this shop, for example from a payment link | Look at Razorpay what it was for |
| `not_yet`, `later` | Not decided yet | Try again in some minutes |
| `not_found` | The id is wrong | Copy it again |

To compare everything of the last days, for example after the shop was offline (at most 168 hours):

```bash
pnpm razorpay:reconcile 72
```

## Step 3: Money that goes back
The shop sends it by itself within some minutes, and the customer gets a message when it is on its way. It takes 5 to 7 working days until it is in the customer's account. Don't refund it in Razorpay's dashboard as well.
You find it in the list you get every morning, and in the shop's list of refunds (`GET /admin/refund-requests`; the page comes in Phase 11). If it can't be sent, Telegram tells you: [runbook 5](05-refund-failed.md).

## Never
- Never write an order into the database by hand, and never make one in the admin.
- Never ask the customer to pay again before step 2 has answered.
- Never send money back for a payment whose answer was `confirmed`.

## Afterwards
Once is bad luck. If "Orders were missing, and are there now" comes more than once a week, Razorpay's messages don't reach the shop: the developer looks at `pnpm razorpay:events` and at the webhook page in
Razorpay's dashboard. Every check is written down (`GET /admin/reconciliation-runs`).
