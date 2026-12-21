# Section 01 · Executive summary

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 4 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

We will build a fast, mobile-first online store on our own domain, in custom code that the business owns. Customers browse the full collection, watch each product's video, check delivery to their pincode, pay by UPI, card or cash on delivery, track the order and request an exchange. The shop team runs products, stock, orders, labels, refunds and GST invoices from one admin panel.

- **29.4K**
  - YouTube subscribers
  - (@shivajewels1485)
- ~890 product videos already published
- 16 wks to public launch, then a soft launch to loyal customers first
- ₹2.7–6.6 L one-time, lean to comfortable, servers prepaid
- ₹3.6–18K a month before ads, mostly the developer retainer

### Why now

Demand already exists: tens of thousands of followers and nearly 900 product videos. But every sale still goes through the booking number in the video titles: a call or chat, a manual quote, manual payment and manual shipping. That can't scale. Every viewer who wants to buy at 11 pm, or doesn't want to call, is lost. A website turns those views into orders around the clock.

> **Recommended approach**
>
> Custom code in TypeScript, in the "MERN" family: a Next.js (React) storefront on top of Medusa, an open-source Node.js commerce engine, with a PostgreSQL database instead of MongoDB, because money and stock need strict transactions. It runs on one Hostinger KVM VPS in India behind Cloudflare's free plan, with Razorpay for payments, Shiprocket for couriers, and WhatsApp for OTP login and updates. It starts on one low-cost server sized for about 100 shoppers at once. When real traffic needs more, the same server is upgraded in place in about 10 minutes. The store is also built so it can move to a bigger setup later without a rebuild (section 8). Sections 7–9 explain each choice; Shopify is compared honestly.

### Five promises, whatever the traffic

- **No lost orders**: Orders confirmed from the payment webhook, and checked every 15 minutes.
- **No double charges**: One payment per order, enforced by the database.
- **Never sold twice**: Stock reserved atomically when payment starts.
- **No leaked data**: Ownership checks, locked admin, no card data held.
- **Quick recovery**: Restore to any minute, practised before launch.

### How we will beat Reba Aura

- **Video on every product**: About 890 videos: every product page carries its video, plus a "Watch & Shop" feed.
- **Codes link YouTube to the site**: Every video shows a code such as SJ-NS-0142; typing it opens the exact product.
- **Honest, complete details**: Plating, base metal, stones, weight, size, set contents and care.
- **Trust at every step**: Pincode delivery dates, tracking, WhatsApp updates, and a fair 7-day exchange.

Money figures are indicative (section 26). The 150–300 launch products are followed by 30–50 new ones a week.
