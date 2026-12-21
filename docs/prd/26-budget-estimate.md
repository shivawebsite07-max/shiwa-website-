# Section 26 · Budget estimate

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 59 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Indicative ranges in Indian rupees, December 2026. Lean is the recommended path: launch for about 100 shoppers at once, then spend as sales grow. Comfortable adds a bigger build budget, professional shoots and a formal security test before launch. Get 2–3 quotes for every line.

### One-time costs

| Item | Lean | Comfortable | Notes |
|---|---|---|---|
| UI / UX design (mobile + desktop) | ₹20,000 | ₹50,000 | Restyle Medusa's storefront starter instead of designing from scratch |
| Development: the lean launch scope in section 6 | ₹2,00,000 | ₹4,00,000 | The biggest line. Whatever the price, keep sections 10–12 in scope: they protect the money. Fixed price by milestone. |
| Independent code review (payments, refunds, security) | ₹10,000 | ₹25,000 | Mandatory before launch |
| Formal security test (VAPT, CERT-In-empanelled) | ₹0 now | ₹50,000 | Lean: before the first festive sale (decision 5) |
| Server, prepaid | ₹19,176 | ₹40,752 | Lean: one KVM 2 for production and staging. Comfortable: KVM 4 + a separate KVM 1 for staging. GST may be added. |
| Photo / video setup (lightbox, lights, tripod) | ₹10,000 | ₹30,000 | Professional shoots cost about ₹150–₹400 per product |
| Logo refresh, trademark filing | ₹0 | ₹30,000 | Lean: keep the current logo; file the trademark within 3 months of launch |
| SMS DLT registration | ₹0 | ₹6,000 | Lean: WhatsApp OTP at launch; register only when adding SMS |
| Packaging, numbered tags, 0.01 g jewellery scale | ₹10,000 | ₹25,000 | Pouches, boxes, cards, tamper-evident bags |
| Total one-time | ≈ ₹2.7 lakh | ≈ ₹6.6 lakh | The domain is in the monthly costs |

### Monthly running costs (before advertising)

| Item | Lean | Comfortable | Notes |
|---|---|---|---|
| Server | ₹0 | ₹0 | Prepaid. From month 25 the lean server renews at ₹1,199 a month. |
| Cloudflare, R2, email, Sentry, uptime checks, GitHub | ₹0 | ₹500 | Free plans cover launch volumes (section 9) |
| Domains (.in + .com), spread monthly · business mailboxes | ₹100 | ₹500 | Domain paid yearly |
| WhatsApp messages, including OTPs | ₹500 | ₹3,000 | An OTP or order update costs about ₹0.14 with GST |
| SMS | ₹0 | ₹1,000 | Only once SMS fallback is added |
| Shiprocket plan | ₹0 | ₹499 | Paid plans lower per-parcel rates at volume |
| Developer retainer | ₹3,000 | ₹12,000 | Lean: monthly security updates and emergencies only; new features paid per task |
| Total monthly | ≈ ₹3,600 | ≈ ₹17,500 | Plus ads: a ₹10,000–₹30,000 monthly test budget after the first 50 orders |

### Spend later, when the numbers say so

| Spend | Trigger | Approximate cost |
|---|---|---|
| Bigger VPS: KVM 4, then KVM 8 | CPU above 70% at peak for a week, memory above 85%, checkout slower than 1.5 s, or the pre-sale load test fails | KVM 4: ₹1,099 a month intro, ₹2,399 renewal. KVM 8: ₹2,199 / ₹4,399 |
| Multi-server setup with a managed database | KVM 8 isn't enough at peak, or an hour of downtime costs more than the extra hosting | Several times the KVM 8 cost; quoted when needed (section 8) |
| Formal VAPT | Before the first festive sale, or when monthly sales pass ₹5 lakh | ₹30,000–₹1,00,000 |
| SMS OTP fallback | WhatsApp OTP fails for more than about 5% of logins | DLT ₹5,000–₹5,900 once, then about ₹0.30 per SMS with GST |
| Cashfree integration | Phase 2, or sooner after a Razorpay outage costs real sales | About 1–2 weeks of developer time |
| Reviews, wishlist, cart reminders, full dashboards | Months 1–4 after launch (section 6) | Developer time, quoted per feature |
| One-click checkout with COD risk scoring | RTO stays above 15% despite COD confirmation | Provider's custom pricing |
| Meilisearch | Catalogue passes about 2,000 products, or search results are poor | About 1 week of developer time |
| Paid email, monitoring or Shiprocket plans | Free-plan limits are reached | A few hundred to a few thousand rupees a month |

### Cost per order (example)

Example: a ₹1,500 order, 500 g parcel, within India. Indicative only.

| Cost | Prepaid (UPI) | Cash on delivery |
|---|---|---|
| Payment gateway (2% + GST on the fee) | ≈ ₹35 | — |
| Shipping (₹45–₹97 depending on zone) | ≈ ₹65 | ≈ ₹65 |
| COD collection charge | — | ≈ ₹48 |
| Packaging, tag, messages | ≈ ₹30 | ≈ ₹30 |
| Total, and as % of order | ≈ ₹130 (9%) | ≈ ₹145 (10%) + risk of RTO |
| If the COD parcel is refused (RTO) | — | We pay forward and return freight (≈ ₹110–₹200) and earn nothing |

> **Why we push prepaid**
>
> A refused COD parcel costs about as much as a whole delivered order, with no sale. A small prepaid saving (₹50) is cheaper than a 20% RTO rate. That's why COD confirmation and the prepaid saving are "Must" features.
