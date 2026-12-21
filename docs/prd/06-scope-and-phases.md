# Section 06 · Scope and phases

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 10 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

A lean launch: a complete, polished core, plus everything that protects orders, money and customer data. Anything that only grows sales comes after launch, paid for by real orders and guided by real data.

- Phase 1 · Launch (weeks 1–16)
- **Catalogue, categories, filters and sort**
  - Search with product codes and Hinglish spellings
  - Product page with video, specs and pincode check
  - Cart, coupons, gift wrap, free-shipping bar
  - Checkout: OTP or guest; UPI, cards, netbanking, wallets and EMI through Razorpay; COD with WhatsApp confirmation
  - Stock reservations, webhook-confirmed orders, reconciliation checks
  - Refund engine, money ledger, two-person approvals
  - Same-day Delhi NCR delivery
  - (manual booking)
  - Account, order history, invoices, tracking
  - Return and exchange requests, with tag and weight checks
  - "Watch & Shop" video page
  - Admin, staff screens, GST invoices, Shiprocket
  - Policies, FAQs, size guides
  - Security, backups, monitoring, runbooks, SEO basics, analytics
- **Phase 2 · Months 1–4 after launch**
  - Verified reviews with photos
  - (month 1, as the first orders arrive)
  - Wishlist and back-in-stock alerts
  - Abandoned-cart reminders on WhatsApp
  - Cashfree as the backup payment gateway
  - Formal security test (VAPT), if not done before launch
  - SMS OTP as a fallback to WhatsApp, if needed
  - Full exceptions dashboard and order review queue (launch uses alerts and a hold flag)
  - Bigger server, when the growth triggers fire (section 8)
  - One-click checkout with COD risk scoring
  - Referral programme and loyalty points
  - "Complete the look" bundles and combo pricing
  - Google Merchant Center listings; Instagram and Facebook catalogue
  - International shipping and payments
  - Hindi version of key pages; blog and style guides
- **Phase 3 · Month 5 onwards**
  - Installable app (PWA first; native app only if the data justifies it)
  - Live-sale page, shop-along with YouTube live
  - Reseller and wholesale portal
  - In-store POS linked to website stock
  - Meilisearch, once the catalogue passes about 2,000 products
  - Personalised recommendations; 360° views; AR try-on, only if they prove useful
  - Real gold or silver module: metal-rate pricing, HUID, certificates
  - (section 13)
  - A multi-server setup with a managed database, only if a KVM 8 server isn't enough (section 8)

### Out of scope (for now)

| Item | Why |
|---|---|
| Selling on Amazon, Flipkart, Meesho or Myntra | A separate project with its own rules and fees. The website comes first; marketplaces can be added later from the same catalogue. |
| Custom ERP or accounting software | Use the GST and ledger exports from admin with the CA's existing tools, for example Tally or Zoho Books. |
| Native Android and iOS apps at launch | A mobile website reaches everyone without an install. Revisit in Phase 3. |
| Big cloud platforms, Kubernetes or multiple servers at launch | Not needed for about 100 shoppers at once, and several times the cost. Section 8 sets the triggers for growing, step by step. |
