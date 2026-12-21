# Section 07 · Technology decision

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 11 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

The partners have chosen custom code instead of WordPress. This section turns "something like MERN" into a specific stack. One developer can build it, a second can take it over, and each choice is explained in plain words.

### MERN, with one change

| Classic MERN | What we use | Why |
|---|---|---|
| M MongoDB | PostgreSQL | Orders, payments, refunds and stock need all-or-nothing transactions, row locks, and rules the database itself enforces (refunds never exceed the amount paid, stock never goes below zero). PostgreSQL is built for this, and the commerce engine below requires it. MongoDB can do transactions, but we would write much more safety code by hand. |
| E Express | Medusa v2 (Node.js) | An open-source (MIT) commerce engine with its own API layer. Carts, checkout, orders, stock reservations, returns, exchanges, refunds, promotions, tax hooks and an admin dashboard are already built and used by many stores. We write only the India-specific parts. |
| R React | Next.js (React) + Tailwind | Pages rendered on the server for Google, and fast cached product pages. Medusa's MIT-licensed Next.js starter storefront gives the developer a head start, which they then restyle to our design. |
| N Node.js | Node.js 22 LTS + TypeScript | One language end to end. Types catch mistakes between the storefront and the backend before customers do. |

> **Why not write everything from scratch?**
>
> A cart, checkout, stock, order, return and refund system written from zero is 3–4 months of extra work, and it's exactly where the dangerous bugs live. Medusa has those parts already built and tested. We spend the budget on design and on the India-specific pieces instead.

### The full stack

| Layer | Pick | Notes |
|---|---|---|
| Storefront | Next.js (App Router) + Tailwind, starting from Medusa's Next.js starter | Self-hosted with output: "standalone". MIT licence. |
| Commerce engine | Medusa v2, pinned to one version (v2.25 is the latest at the time of writing) | At launch, one process does both jobs (Medusa's "shared" mode) to save memory. As traffic grows, it splits into a server (store and admin API) and a worker (jobs, webhooks). |
| Database | PostgreSQL | Pin one major version; Medusa's own Docker guide uses 15. |
| Cache, queues, locks | Redis, with BullMQ for our own jobs | Medusa's Redis modules handle events, workflows, locking and caching. |
| Search | At launch, PostgreSQL search (Medusa's built-in provider), plus typo matching and our Hinglish synonym list. Meilisearch later. | Nothing extra to run. Medusa's official Meilisearch guide is deprecated in current versions, so Meilisearch would need a custom module. Add it when the catalogue passes about 2,000 products or search data shows the need. |
| Images | Originals stored in Cloudflare R2. Next.js resizes them and serves WebP/AVIF, and Cloudflare caches the results. | About ₹0 at our size. ImageKit or Cloudinary free plans are the fallback. |
| Payments | Razorpay, through our own small payment module. Cashfree added in P2 as the backup gateway. | Medusa has no official Razorpay module, and community ones are young. We own this code. |
| Shipping | Shiprocket API; Porter or Borzo for same-day Delhi NCR | Pincode checks, labels, tracking, COD, returns |
| Messages | Meta WhatsApp Cloud API directly, for OTPs and order updates; Resend or Brevo for email. SMS OTP (MSG91) only if needed later. | A WhatsApp OTP costs less than half an SMS and needs no DLT registration. No reseller fee. |
| Monitoring | Sentry for errors; an external uptime monitor; server metrics | Free plans at launch |
| Analytics | GA4, Meta Pixel + Conversions API, Microsoft Clarity | Load only after consent |
| Testing | Vitest, Playwright, k6, OWASP ZAP | All free |
| Hosting and deploys | One Hostinger KVM VPS in India + Cloudflare free plan; GitHub Actions + Docker Compose. Upgraded in place when traffic needs it. | Section 8 |

### What Medusa gives us, and what we build

- **Built in (free, MIT)**
  - Products, variants, categories and collections; product
  - CSV import and export
  - Carts, checkout and promotions (coupons, automatic discounts)
  - Inventory with reservations
  - Orders, order edits, returns, exchanges, claims and refunds
  - Customers, INR currency, and a hook for our own tax rules
  - Admin dashboard, with room for our own widgets and pages
  - Scheduled jobs, and workflows that roll back automatically when a step fails
- **We build (the India-specific parts)**
  - Razorpay payment module and a webhook event log
  - GST tax rules (CGST + SGST or IGST), GST invoices and credit notes
  - Shiprocket and Porter integration; COD rules and WhatsApp COD confirmation
  - OTP login over WhatsApp, with Turnstile and rate limits
  - WhatsApp and email notifications
  - Search tuning: product codes and Hinglish spellings
  - Staff roles and the audit log: roles (RBAC) are a paid enterprise feature in Medusa, so we add simple role checks of our own (section 17)
  - Refund approvals, the money ledger, packing, QC and counter-sale screens, reconciliation jobs
  - The storefront design

> **An honest note on custom code**
>
> It costs more to build than WordPress (section 26). It also needs a developer on a small monthly retainer for updates and fixes. Medusa releases a new version every 3–5 weeks. Pin one version and upgrade once a quarter, on staging first, not on every release. Community Razorpay plugins for Medusa v2 exist but are young. Payment code is too important to depend on an unproven package, so the developer writes a small Razorpay module, or forks one and reviews every line. Don't depend on one developer. The code lives in the business's own GitHub account, is documented, and the contract assigns all code to the business (section 25).

### Options we compared

| Option | Time to launch | Build cost | Monthly cost | Main risk |
|---|---|---|---|---|
| A · Next.js + Medusa + PostgreSQL on a Hostinger VPS Recommended | About 16 weeks | Medium to high | Low: VPS, free plans, retainer | Needs a capable developer; we own the upgrade work |
| B · Pure MERN from scratch (MongoDB, no commerce engine) | 6–8 months | High | Low | We write the cart, stock and refund logic ourselves, which is where most bugs live |
| C · Shopify (domain from Hostinger) | 6–8 weeks | Low to medium | Medium to high: plan plus paid apps | Lowest technical risk, because Shopify handles scaling, card security and checkout. But less control, not hosted on Hostinger, and costs rise with apps. |
| D · WordPress + WooCommerce (the v1 plan) | 10–12 weeks | Medium | Low | Too many plugins; the partners prefer custom code |

> **"I don't know anything about databases." That's fine.**
>
> The database (PostgreSQL) is the shop's digital ledger: every product, price, customer, address, order, payment and refund. The developer sets it up. The team never touches it directly, and works through the admin screens as if filling in forms. It is copied continuously to a separate, encrypted backup store, so it can be restored to any minute (section 8). Card details are never stored on our side: Razorpay handles them.

> **Decision needed**
>
> Confirm option A and PostgreSQL (decisions 1 and 2), and that the code repository and every service account belong to the business, not the developer. If the partners want the lowest technical risk and don't need much customisation, discuss option C honestly before choosing.
