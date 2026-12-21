# Section 18 · Data model: what the database stores

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 45 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

A plain-language map of the information the store keeps in PostgreSQL. Medusa creates most of these tables itself. A small custom module adds the India-specific and safety records. The developer uses this list to check that nothing is missing.

| Record | Source | Key fields |
|---|---|---|
| Customer, address | Medusa | Name, mobile (login ID), email (optional), tags, created date; addresses with pincode and a default flag |
| Product, variant | Medusa + custom fields | Name, code, URL, category, style, occasion, finish, base metal, stones, weight, dimensions, set contents, care, country of origin, HSN, GST rate, disclosure line, returnable flag, made-to-order lead time, video link, SEO fields; per variant: MRP, selling price, images |
| Price history | Custom | Variant, price, from and to dates. Used to show the lowest price of the last 30 days next to any discount. |
| Stock and reservations | Medusa | Stocked and reserved quantity per variant; each reservation has an item, quantity, checkout or order, and expiry |
| Cart, order | Medusa + status layer | Items with the price at the time of sale, discounts, shipping, COD fee, GST lines, total, payment method, operational status and history, risk flags, address copy, traffic source (UTM), notes |
| Payment | Medusa | Razorpay order and payment IDs, method, amount in paise, status. A payment links to only one order. |
| Payment event | Custom | Provider, event ID (unique), type, received and processed times, result. The webhook log. |
| Ledger entry | Custom, append-only | Type, amount in paise, linked order, payment or refund, created by, time, reason |
| Refund request | Custom | Order, amount, reason, requested by, approved by, idempotency key, Razorpay refund ID or UTR, attempts, status |
| Invoice, credit note | Custom | Number (per financial year, no gaps), order, GST lines (CGST, SGST, IGST), PDF link |
| Shipment | Medusa + Shiprocket | Courier, AWB number, tracking events, label, pickup and delivery dates, NDR attempts, RTO flag |
| Packing record | Custom | Order, tag numbers, weight, photo and video links, packed by, time |
| Return and QC record | Medusa + custom | Items, reason, customer photos and video, tag match, weight, result, checked by |
| Counter sale | Custom | Product code, quantity, staff member, time |
| Coupon / promotion | Medusa | Code, type, value, conditions, limits, expiry, usage count |
| Review, wishlist (P2) | Custom | Product, customer, rating, text, photos, verified flag, moderation status; saved products |
| Consent record | Custom | Customer, purpose (marketing, WhatsApp, cookies), given or withdrawn, time, where it was given |
| Message log | Custom | Event, channel, template, delivery status, time |
| Staff user, role, audit log | Medusa + custom | Name, role, last login; every admin action with the old and new values, IP address and time (append-only) |
| Real-metal fields (P3) | Custom, empty until used | HUID, purity, gross and net weight, certificate number, price parts (metal, making, stones) |
| Money in paise Every amount is a whole number of paise, for example ₹1,849.00 = 184900. No decimals, so rounding can't create or lose money. Database rules stop stock going negative and refunds exceeding payments. | How big will it get? 1,000 products × 8 photos at about 250 KB is about 2 GB of images, kept in R2. The database stays under 1 GB for the first years, and the KVM 2 server has 100 GB of disk. Videos stay on YouTube. | Personal data: only what we need Name, phone, address and (optionally) email, to deliver and support orders. We never store card or UPI details. Marketing consent is recorded separately with a date. On a deletion request we erase personal data and keep only what tax law requires on invoices. |
