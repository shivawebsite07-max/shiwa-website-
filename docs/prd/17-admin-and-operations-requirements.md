# Section 17 · Admin and operations requirements

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 43 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

What the shop team needs behind the scenes. Medusa's admin dashboard covers the core: products, stock, orders, customers, promotions and returns. We add a few custom screens for India-specific work and for the safety rules in sections 10 and 11. Everything must be usable by a non-technical person after a 2-hour training, including on a phone browser.

| ID | Requirement | Source | Priority |
|---|---|---|---|
| AD-01 | Products: add and edit with every attribute (Appendix D), multiple photos, video link, auto-generated code, colour and size variants, SEO title and description. Bulk import and export by spreadsheet (CSV). Duplicate a product to make a similar one quickly. | Medusa + custom fields | Must |
| AD-02 | Stock: quantity per variant, live reservations visible, low-stock alert threshold, stock change history. | Medusa + alerts | Must |
| AD-03 | Orders: list with filters (status, payment method, date, pincode), order detail, only the status moves allowed in section 10, private and customer notes, edit before dispatch, COD confirmation status. | Medusa + status layer | Must |
| AD-04 | Shipping: push orders to Shiprocket, choose a courier (cheapest or fastest), bulk-print labels and manifest, schedule pickup, manage failed deliveries (NDR), mark RTO. | Custom (Shiprocket API) | Must |
| AD-05 | GST invoices and credit notes: sequential numbering per financial year with no gaps, GSTIN, HSN code, place of supply, CGST + SGST inside Delhi or IGST for other states. A credit note for every refund or return. Monthly GST export for the CA. | Custom | Must |
| AD-06 | Returns: request queue, approve or reject with a reason, reverse pickup, QC (AD-20), then refund, replacement or store credit. | Medusa returns + custom | Must |
| AD-07 | Customers: list, order history, total spent, tags (VIP, RTO risk, reseller), notes, block COD for a customer. | Medusa + tags | Must |
| AD-08 | Coupons and sales: every type in OF-01 and OF-02, with usage reports. | Medusa promotions | Must |
| AD-09 | Store content: a simple page with fixed slots for hero slides, announcement bar, home-section order and menu links. About, FAQ and policy text editable as rich text. No code needed for everyday changes. | Custom | Must |
| AD-10 | Reports: daily and weekly sales; orders by status; prepaid vs COD; RTO %; top products and categories; low stock; coupon use; search terms with no results; monthly GST sales. Summary cards plus CSV export. | Custom | Must |
| AD-11 | Staff roles and two-factor login. The free edition of Medusa has no staff roles: every admin user can do everything (RBAC is a paid enterprise feature). So each staff user gets a role (owner, partner, order manager, packer, catalogue, accountant), and a check on every admin API call denies anything the role doesn't allow. Owners use the full dashboard; other staff use the custom screens. Cloudflare Access adds the second factor before the admin even loads. Lean launch: two roles, owner and staff; finer roles as the team grows. | Custom | Must |
| AD-12 | On the phone: admin and staff screens work in a phone browser. Owner alerts for new orders, high-value orders, refund requests and failures arrive instantly through a free Telegram bot or WhatsApp. | Custom | Must |
| AD-13 | Settings: shipping zones and rates, COD rules, tax, payment methods, email and WhatsApp templates. | Medusa + custom | Must |
| AD-15 | Audit log: every admin action, recording who, what, the old and new values, the time and the IP address. It can't be edited. The owner can view and export it. | Custom | Must |
| AD-16 | Refund approvals: request, then approve, with the two-person rule and the limit from section 11. | Custom | Must |
| AD-17 | Review queue: some orders are held before packing for a manual check. That includes orders above a set value, first-time COD orders above a set value, several orders from the same phone, address or IP, and blocked pincodes. At launch: a "hold" flag plus an instant owner alert; a full queue screen in P2. | Custom | Must |
| AD-18 | Exceptions dashboard: reconciliation mismatches, failed jobs and webhooks, orders stuck in a status, failed refunds, and COD remittances due. At launch: a daily summary plus instant alerts; the full dashboard in P2. | Custom | Must |
| AD-19 | Packing screen: open the order, enter the tag number for each piece, the weight and photos (video above ₹2,000), then print the label. The packing record is saved against the order. | Custom | Must |
| AD-20 | Returns QC screen: check the tag number, weight and condition photos, and record the result. A pass sends the refund to AD-16. | Custom | Must |
| AD-21 | "Sold in store" screen: type or scan the product code, enter the quantity, done in 10 seconds on a phone at the counter. Logged in the audit log. | Custom | Must |
| AD-22 | Switches: turn COD off, pause checkout with a message, hide a payment method, or (P2) switch to the backup gateway, all without deploying new code. The runbooks in Appendix F depend on these. | Custom | Must |
| AD-14 | In-store POS linked to the same stock. | Custom | Could · P3 |
| AD-23 | Metal-rate pricing panel, only if real gold or silver is added (section 13). | Custom | Could · P3 |

### Packaging standard

- **Every parcel contains**
  - The piece, with its numbered Shiva Jewel tag, in a branded pouch or box
  - An anti-tarnish zip bag and a silica gel sachet
  - Bubble wrap and a tamper-evident courier bag
  - A thank-you card with care tips and a QR code for reviews
  - The GST invoice
- **Before sealing (packing screen, AD-19)**
  - QC: stones, clasps, plating, set completeness
  - Tag numbers and weight recorded
  - Photos of the open and the sealed parcel with its label, saved against the order; a phone video for orders above ₹2,000
  - High-value orders: courier insurance, and OTP-confirmed delivery where the courier offers it
