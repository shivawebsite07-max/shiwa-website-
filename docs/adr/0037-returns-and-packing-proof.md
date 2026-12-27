# ADR 0037: Returns that can't be faked, and the packing record

Date: 27 Dec 2026 · Status: accepted, corrected by ADR 0039 (each part decided by itself, never more than is left) · Task 7.4
PRD: §10, §11, §12 "Uploads", §17, §19, §21, Flow E, RX-01 to RX-06, AD-06, AD-19, AD-20, T18, T19, decisions 12, 14, C5, C9 and the owner's answers of 27 Dec 2026 (`docs/decisions.md`, section 11). Extends ADR 0015, 0017, 0028, 0035 and 0036.

## Context
The usual fraud with jewellery is to send back another piece. The shop must be able to show what it has sent, compare every returned piece with that, and pay only afterwards. Medusa's own returns let the browser set the price, so they stay closed.

## Decision
1. **Packing record** (`packing_record`, `packed_piece`, AD-19): for every single piece its tag number and its weight in tenths of a gram, at least two photos, and a video for orders above `packing_video_above_paise`. Writing it down packs the order, in one step
   (`packOrder()`). Without it neither `OrderOpsService` nor the database lets an order become "packed". A tag number exists once in the whole shop. A mistake can be corrected until the parcel leaves; then the record is locked.
2. **Files go straight from the phone to a private bucket** (`src/lib/private-files`, `S3_UPLOADS_BUCKET`), with a signed link for exactly one file: 15 minutes, its type and its size. The bucket has no public address; every look needs a link that ends after 10 minutes.
   A folder plays the bucket on a developer's computer. We sign ourselves (AWS Signature V4, checked against Amazon's published example), so there is no new package.
3. **A file is checked twice** by its first bytes: when it is handed in, and by the minute job, which moves it to its final place. There photos lose the hidden notes of the phone (place, model, date). Videos are copied unchanged, because taking such notes out of them needs a new package. Only what lies in the final place is
   ever shown, so nobody can swap a file later.
4. **What is possible decides `ruleFor()`** (`src/returns/rules.ts`): "damaged", "wrong item" and "quality issue" count as our fault when they are reported within 48 hours, with a photo or video. Then everything is possible, the pickup is free, and also earrings and pieces made to order can come back. Everything else is a change
   of mind: until the end of the 7th day in India, exchange or store credit, and one pickup fee per return.
5. **Every piece is a row of its own** (`return_piece`) with its reason, its wish and its worth, which the server works out from what was paid. The database refuses more pieces than were packed.
6. **One return at a time, but a second one is possible** while the days run: refunded, exchanged, store_credit, qc_failed and return_rejected may go back to return_requested. An approved return can still be refused when the parcel never comes.
7. **The check** (`checkPiece()`, AD-20): staff enter tag, weight, whether the photos match, and add a photo. The shop decides whether the piece passes. One wrong thing is enough to fail. A piece that fails brings nothing and goes back to the customer, who sees the photos of the check.
8. **RX-06 is a rule of the database too:** a refund of the kind `return_qc_passed` names its return in its key, and is refused without a piece that has passed.
9. **Who decides:** money waits for an approval (ADR 0035). Store credit up to the limit is approved by the check itself, because one person is enough for it.
10. **An exchange is an order of its own** (`return_exchange`), paid with the store credit of the return. The shop makes the cart: delivery is free, no coupon, no cash, and nobody can change it. The same piece again for a damaged one costs exactly what the first one did. Is nothing left to pay, the shop orders it at once.
    Otherwise the customer has 7 days to pay the difference; after that the value stays store credit.
11. **Store credit and exchanges need a login,** because credit belongs to an account. A guest can always get the money back for a damaged or wrong piece, with the pass for the order.
12. **Before the value becomes credit** the shop looks whether the replacement can be had. If not, or if a refund was refused, the return waits for the staff, who choose another outcome for those pieces (`round` + 1; ADR 0039).
13. **Keeping and deleting:** photos of returns and of our packing for 6 months after the return or the order is finished; uploads that were never used for a day. "Delete my data" removes the customer's words and photos at once. Our own photos stay for their 6 months: they show pieces and a parcel, and are the only proof in a dispute.
14. **Orders are closed** the night after the days for a return are over. Orders older than 30 days that nobody has finished are named to the owner every Monday, because an open order keeps the buyer's address.

## Alternatives
- Uploads through our server: a video of 100 MB would block it.
- Amazon's S3 package: large, for five requests.
- A replacement without payment and price: then stock, GST and invoice would need a second way beside the checkout.

## Not known
- Whether Cloudflare keeps to the signed size in every case; the size is checked again anyway. The private bucket itself has not been tried yet: it is made with the hosting (Task 2B.2).
- How many grams a scale differs: `qc_weight_tolerance_dg` (0.5 g) is a setting.

## Consequences
- The pickup is booked by hand until Task 9.3 (`bookPickup()` in `src/returns/decide.ts`).
- A replacement that is damaged itself comes back as store credit, not as money, because store credit has paid for it (ADR 0036, 6).
- Screens: staff in Task 11.2 and 11.3, customers in Task 13.3.

## Proof
`packing.spec.ts`, `returns.spec.ts`, `exchange.spec.ts`, `src/returns/__tests__/`, `src/lib/__tests__/private-files.test.ts`.
