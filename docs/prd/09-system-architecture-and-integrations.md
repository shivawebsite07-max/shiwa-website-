# Section 09 · System architecture and integrations

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 18 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

How the pieces fit together. Cloudflare protects and speeds up the front door. The Hostinger VPS runs the store. Specialist services handle payments, couriers, SMS, WhatsApp and email, and talk to the store automatically.

**Figure 1 (diagram, written out as lists).**

- **Where visitors come from:** YouTube · 29.4K subscribers; Instagram reels & bio link; Google search & Shopping; WhatsApp broadcasts; Store visitors (QR code).
- **Customers:** Phone browser (most traffic); Laptop / desktop browser.
- **Shop team:** Admin dashboard (owners); Staff screens: packing, counter sales, returns QC; Owner alerts on the phone.
- **Cloudflare (free plan):** DNS · CDN cache · WAF · rate limits; Turnstile · Access for admin & staging.
- **Hostinger KVM VPS · India** (Docker Compose · only Cloudflare can reach it):
  - Next.js storefront: pages · cart · checkout · account
  - Medusa server: store API · admin API · admin dashboard
  - Medusa background jobs: jobs · webhooks · reconciliation · emails
  - PostgreSQL: orders · stock · ledger
  - Redis: cache · queues · locks
  - Backup agent (WAL-G / pgBackRest): continuous + nightly, encrypted; + Hostinger weekly server backup
- **Outside services:**
  - Razorpay (Cashfree in P2): UPI, cards, netbanking, refunds
  - Shiprocket: couriers, labels, COD, tracking
  - Porter / Borzo: same-day Delhi NCR delivery
  - MSG91 (later, if needed): SMS OTP fallback
  - WhatsApp Cloud API: OTPs, order updates, COD check
  - Email: Resend / Brevo: confirmations, invoices
  - Sentry + uptime monitor: errors and downtime → phones
  - Google · Meta · Clarity: analytics, ads tracking (consent)
  - YouTube: product videos, loaded on tap
  - Cloudflare R2 storage: product images · uploads · encrypted backups

Figure 1 · System architecture at launch. Medusa's server and background jobs run as one process until traffic needs them split. Double arrows mean information flows both ways. For example, Razorpay sends a signed "payment captured" message (a webhook) back to the store.

### What happens when a customer pays

1. Taps Pay Server recalculates the total and reserves the stock for 15 minutes.
2. Razorpay order Our server creates it for that exact amount.
3. Customer pays UPI app, card or netbanking in Razorpay's hosted checkout.
4. Webhook The signed event is verified and saved. Repeats are ignored.
5. Order confirmed One transaction: payment linked, stock sold, ledger row, invoice number.
6. Customer told WhatsApp and email sent from the queue, plus an owner alert.
7. Shiprocket Shipment created. The packer completes the packing screen.
8. Tracked Courier events update the status and send WhatsApp messages.
9. Delivered COD remittance tracked; the return window starts.
10. Safety net Every 15 minutes, Razorpay payments are matched to orders.

### Integrations: who does what, and what it costs

| Service | What it does for us | Cost (checked December 2026) | Notes |
|---|---|---|---|
| Razorpay | UPI, cards, netbanking, wallets, EMI; refunds; webhooks | 2% per payment + 18% GST on the fee. No setup or annual fee. | Webhooks retry for 24 hours. Our endpoint must answer within 5 seconds, or after 24 hours of failures Razorpay turns the webhook off. So we save the event first and process it in the queue (section 10). |
| Cashfree (P2) | Backup gateway for Razorpay outages | 1.95% per payment. New-merchant offer: 0% on the first ₹20 lakh until 31 March 2027. | Open the account at launch so KYC is ready; integrate in P2 (decision 6). |
| Shiprocket | Courier choice, labels, pickups, COD collection, tracking, NDR, returns | Lite plan ₹0 a month. About ₹45 (nearby zone) to ₹97 (far zone) per 500 g. COD ₹48 or about 2.5%. | Shipment protection is available for parcels worth ₹2,500 or more; rate on request. |
| Porter / Borzo | Same-day delivery in Delhi NCR | Per trip | Booked by hand at launch; charged to the customer as the same-day fee. |
| MSG91 (later, if needed) | SMS OTP, as a fallback to WhatsApp | About ₹0.25 per SMS + GST at 5,000 a month; cheaper at volume | Needs DLT registration first: about ₹5,000–₹5,900 one-time. Add only if WhatsApp OTP misses too many customers. |
| WhatsApp Cloud API (Meta, direct) | Login OTPs, order updates, COD confirmation, owner alerts, (P2) cart reminders | Utility and OTP messages about ₹0.12 each; marketing about ₹0.86; + 18% GST. Customer-service replies: 1,000 free a month. | No reseller fee when used directly. Utility messages are charged since October 2026. Set billing to INR. |
| Resend or Brevo | Order and account emails | Free: Resend 3,000 a month (100 a day); Brevo 300 a day | Amazon SES (US$0.10 per 1,000) when volume grows. |
| Cloudflare (free plan) | DNS, cache, WAF, Turnstile, Access, R2 storage | ₹0 at our size. R2 free: 10 GB storage; no charge for downloads. | The free plan has only 1 rate-limit rule. So the app also enforces its own limits. Access is free for up to 50 users. |
| Sentry · UptimeRobot | Error tracking · outside uptime checks | ₹0. Sentry free: 1 user, 5,000 errors a month. UptimeRobot free: 50 checks every 5 minutes. | The uptime monitor must run outside our server, or it can't report that server being down. |
| GitHub | Code, reviews, automatic tests and deploys | ₹0. Private repositories; 2,000 Actions minutes a month. | The organisation is owned by the business. |
| Google · Meta · Clarity | Analytics, ad tracking, Search Console, heatmaps | ₹0 | Loads only after cookie consent. |
| YouTube | Product videos | ₹0 | The player loads only when the customer taps it. |

Vendor prices change often. Some, such as WhatsApp's India rates and DLT fees, come from resellers' published figures; confirm each when signing up.
