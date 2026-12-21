# Section 15 · Key user flows and order lifecycle

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 37 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

The journeys that must feel smooth. Each step is a screen or an automatic action. Steps marked in ivory happen automatically, with no one from the shop involved.

### Flow A · From a YouTube video to a paid order (target: under 90 seconds)

1. Watches video Title shows code SJ-NS-0142. First line of the description has the product link.
2. Taps link …or types "0142" in site search. Lands on the exact product.
3. Sees same video Plus photos, price, specs and reviews.
4. Checks pincode "Delivery by Tue 23 Dec · COD available".
5. Buy now Skips the cart, straight to checkout.
6. OTP login Phone number; OTP arrives on WhatsApp.
7. Address Pincode fills city and state.
8. Pays by UPI Two taps in GPay or PhonePe.
9. Confirmed WhatsApp confirmation in under 1 minute.

### Flow B · Browse to buy (new visitor from Instagram or Google)

1. Home Sees hero, categories and reels.
2. Category Opens "Bangles & Kadas".
3. Filters Size 2.6 · Anti-tarnish · Under ₹999.
4. Product page Watches video, checks size guide.
5. Add to cart Mini cart: "Add ₹120 for free shipping".
6. Adds a chain From "Complete the look".
7. Checkout Guest checkout, address, delivery.
8. Pays UPI, with prepaid saving applied.
9. Thank you "Save your details?" One tap creates an account.
10. Updates WhatsApp at every shipping step.

### Flow C · Cash on delivery with verification (protects against refused parcels)

1. Chooses COD Fee shown upfront. Order under the COD limit.
2. WhatsApp check "Confirm your order of ₹1,849?" [Confirm] [Cancel]
3. Confirmed Order moves to "Ready to pack". The customer may get a UPI-discount offer to convert to prepaid.
4. No reply in 12 h The team calls once. No answer in 24 h: auto-cancel.
5. Refused at door Marked RTO. The number is flagged; COD is blocked after 2 refusals.

### Flow D · Payment fails or is abandoned

1. UPI fails Customer sees "Payment not completed" with Retry and Change method.
2. Order kept Saved as "Pending payment"; stock reserved for 15 minutes.
3. Reminder After 15 minutes: WhatsApp pay-now link, only if still in stock.
4. Auto-close After 60 minutes the unpaid order closes.
5. Money debited? The webhook or the 15-minute check confirms the order, or refunds it automatically if the piece has sold.

### Flow E · Return or exchange

1. Request Within 7 days: My orders → "Return / exchange".
2. Reason + proof Picks a reason and uploads photos or unboxing video.
3. Review Team approves within 24 hours, or rejects with a reason.
4. Pickup Reverse pickup booked in Shiprocket; customer gets the date.
5. Quality check Item received and checked within 48 hours.

6. Outcome Replacement shipped, store credit added, or refund issued (5–7 working days).

### Flow F · Abandoned cart recovery (P2)

1. Leaves checkout After entering the phone number (and consenting).
2. 1 hour later WhatsApp: "Your Rani Haar set is waiting" + cart link.
3. 24 hours later Reminder with a small prepaid offer, if any.
4. Returns Cart is restored in one tap.
5. Stop Maximum 2 reminders. Opt-out honoured instantly.

### Flow G · The shop team's daily fulfilment

1. 10:00 · Review New orders, COD confirmations, pending payments.
2. Pick list Print the list of items to collect from stock.
3. QC + pack Check each piece, attach its numbered tag, weigh, photograph, seal.
4. Labels Bulk-create labels and invoices in Shiprocket.
5. Pickup Courier collects in the afternoon. Same-day orders booked on Porter / Borzo.
6. Auto-updates Status and messages update automatically from courier scans.
7. 17:00 · Exceptions Failed deliveries, returns, review replies.
8. Evening Upload new products. Check every counter sale was entered.

### Order lifecycle

**Figure 2 (diagram, written out).**

- Normal path: Pending (payment / COD check) → Confirmed → Packed → Shipped → Out for delivery → Delivered → Review requested (+3 days).
- Exception paths:
  - Cancelled (before dispatch): stock released · refund if prepaid.
  - Delivery failed (NDR): reattempt up to 3 times. → RTO: returned to us; restock · flag COD number.
  - Return / exchange requested within 7 days → Pickup → QC; refund · replacement · credit.

Solid arrows: normal path. Dashed arrows: exception paths.

Figure 2 · Order statuses. Each status change sends the customer the message listed in section 14.14.

| Status | Meaning | Moves to the next status when… |
|---|---|---|
| Pending | Order created; payment not yet confirmed, or COD not yet confirmed | Razorpay webhook confirms payment, or the customer taps Confirm on WhatsApp |
| Confirmed | Paid or confirmed COD; invoice created; stock reduced | The packer completes the packing screen in admin (tag number, weight, photos) |
| Packed | QC done, parcel sealed and photographed, label printed | The courier scans the parcel at pickup (automatic via Shiprocket) |
| Shipped → Out for delivery | In transit with a tracking number | Courier scan events (automatic) |
| Delivered | Customer received it; return window starts | Review request after 3 days; order closes after the return window |
| Exceptions | Cancelled · NDR · RTO · Return requested · Refunded | See figure 2; each has an owner in the daily routine (Flow G) |
