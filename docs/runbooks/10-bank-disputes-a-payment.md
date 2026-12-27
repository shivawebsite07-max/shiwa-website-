# Runbook 10: A customer's bank disputes a payment

**For:** the owner. **Time:** 20 minutes. **Goal:** the bank gets a good answer before the last day. Without one, the money is lost.

## You notice it when
Telegram says one of these. The dispute's id (`disp_…`) and the order are in the message.

| Message | What it means | What to do |
|---|---|---|
| "A customer's bank disputes a payment of ₹…" | The customer has complained to their bank | Steps 1 to 4 |
| The same, with "The bank only asks so far" | No money is taken yet | Steps 1 to 4, or refund it: that is a good answer too |
| "Please answer the bank" | Three days or fewer are left | Steps 1 to 4, today |
| "The bank wants more proof" | Your answer wasn't enough | Steps 2 to 4 again, with more |
| "A dispute was won" or "is closed" | The money stays with the shop | Nothing |
| "A dispute was lost" | The bank has given the money back | Step 5 |

## Step 1: Talk to the customer
Call or write to them first. Often they haven't recognised the name on the statement, or a refund is on its way. If they agree that it was a mistake, ask for that in writing and for their bank's confirmation that they have withdrawn it.

## Step 2: Get the evidence
In the shop, open the order and take "Evidence" (`GET /admin/order-ops/:id/evidence`; the page comes in Phase 11, until then ask Claude or the developer). You get a ZIP. Unpack it and open `order.html`: the order, the payment, the packing with tag number and weight,
the messages, returns, refunds, and the photos of the parcel. In the browser choose Print, then "Save as PDF": Razorpay takes PDF, JPG and PNG.

Until Phase 9 the courier's proof of delivery isn't in it: download that from the courier. Until Task 8.1 the invoice isn't in it either.

## Step 3: Check it
- "Not received": the proof of delivery is what counts, with name and address.
- "Not as described" or "damaged": the photos of the parcel, and the page of the return policy.
- "Refund not processed": the page shows the refund with Razorpay's number and the bank's number.
- Is the customer right? Then accept the dispute in Razorpay's dashboard. **Don't make a refund as well.**

The pack holds the customer's name, phone and address. Send it only to Razorpay, and delete it from your computer when the dispute has ended.

## Step 4: Answer in Razorpay's dashboard
Under Disputes, open the dispute, choose "Contest", add the files and a short explanation in your own words, and submit. The shop never answers by itself.

## Step 5: It was lost
The shop has written the loss into its books. Does a refund of this payment still wait in the list of refunds? Refuse it, with the reason "lost to the bank": the customer has the money already.

## What the shop does by itself
- While the bank decides, no refund of this payment is sent. When you win, a waiting refund goes on.
- The buyer can't delete their account data, and the photos aren't deleted, until the bank has decided.
