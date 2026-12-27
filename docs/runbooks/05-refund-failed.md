# Runbook 5: A refund failed

**For:** the owner. **Time:** 5 to 10 minutes. **Goal:** the customer gets the money once, never twice.

## You notice it when
Telegram says one of these. The refund's id (`rreq_…`) is in the message.

| Message | What it means | What to do |
|---|---|---|
| "Razorpay hasn't sent a refund of …", and the shop tries again by itself | Razorpay said no. Often the balance there is too low | Step 1. Nothing else: the shop tries again after 30 minutes and after 6 hours |
| The same, and "The shop has stopped trying" | It failed three times, or at the customer's bank | Steps 1 to 3 |
| "It isn't known whether a refund of … was sent" | Razorpay doesn't answer | Wait. The shop goes on looking. **Don't send it by hand** |
| "A refund … has been on its way for more than 5 days" | Razorpay still works on it | Write to Razorpay's support with the refund's id (`rfnd_…`) |
| "A refund … was made outside the shop" | Somebody used Razorpay's dashboard | Ask who, and whether it is right. Does the message name a refund over the same amount that still waits? Then refuse that one, or the customer gets the money twice |
| "A refund … at Razorpay doesn't fit the shop's books" | Razorpay has sent more than this payment still held | Compare the payment in Razorpay's dashboard with the shop's list of refunds, and ask Claude or the developer. The other refunds go on |
| "A refund was stopped: more would go back than was paid" | The payment holds less than the refund | Look at the order: what went back already? Then refuse this refund with the reason |

## Step 1: Is there enough money at Razorpay?
Razorpay takes refunds from the money that it hasn't paid out to you yet. In the dashboard, look at the **balance**. If it is lower than the refund, add money there, or wait for new orders.

## Step 2: Try once more
In the shop's list of refunds, choose "Try again" (`POST /admin/refund-requests/:id/retry`; the page comes in Phase 11, until then ask Claude or the developer). It is the same refund with the same key, so the money can't go out twice.

## Step 3: It still fails
The customer's account may be closed.

**Does the refund belong to a return?** Then ask the customer, refuse the failed refund with the reason, and change the **return** (`POST /admin/return-requests/:id/outcome`): store credit, or the refund once more. Don't ask for a new refund: the return does that itself.

Otherwise:
1. Ask the customer whether they want store credit instead. It needs an account in the shop. Never let them send account numbers by chat.
2. Refuse the failed refund with the reason ("account closed, given as store credit"). Only then is the money free for the other way.
3. Ask for a new refund with `as_store_credit: true`. Once it is approved, the customer has the credit at once.

No store credit wanted? Then ask Razorpay's support what is possible for this payment.

## Sent by hand after all?
If you have made the refund in Razorpay's dashboard, tell the shop its id (`rfnd_…`): `POST /admin/refund-requests/:id/done`. The shop asks Razorpay whether it is true.

## Never
- Never make a **new** refund for one that is "started": it may be on its way.
- Never send money from your own bank account while the refund is still "started" or "approved" in the shop.
