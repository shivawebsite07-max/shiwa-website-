# Section 28 · Decisions for the partners

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 62 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Take these decisions in the first two weeks. Each one has a recommendation. Tick them off as you agree.

| # | Decision | Options | Recommendation | Agreed |
|---|---|---|---|---|
| 1 | Platform | Custom (Next.js + Medusa) · Shopify · WordPress | Custom code, as the partners prefer (section 7). Shopify only if the lowest technical risk matters more than control. | ☐ |
| 2 | Database | PostgreSQL · MongoDB | PostgreSQL: money and stock need strict transactions, and Medusa requires it | ☐ |
| 3 | Who builds it | Freelancer · agency · in-house | An experienced freelancer, fixed price by milestone, code and IP owned by the business, plus a retainer (section 25) | ☐ |
| 4 | Server at launch, and when to grow | KVM 1 · KVM 2 · KVM 4 | One KVM 2 for production and on-demand staging, sized for about 100 shoppers at once. Upgrade in place to KVM 4, then KVM 8, when the section 8 triggers fire. | ☐ |
| 5 | Formal security test (VAPT) | Before launch · before first festive sale | Before launch if the budget allows; the scan and code review are mandatory either way | ☐ |
| 6 | Payment gateways | Razorpay · Cashfree · both | Razorpay at launch, Cashfree account opened now and integrated in P2. If Cashfree's 0% new-merchant offer still applies at launch, compare it as the first gateway. | ☐ |
| 7 | Domain name | shivajewel.in · shivajewels.in · .com | Check availability; buy matching .in and .com; avoid hyphens | ☐ |
| 8 | Launch catalogue size | 50 · 150–300 · everything | 150–300 bestsellers, then 30–50 new a week | ☐ |
| 9 | Free-shipping threshold | Always free · ₹499 · ₹999 | ₹999; ₹79 below | ☐ |
| 10 | COD fee and limit | Free · ₹49 · ₹79; limit ₹3,000– ₹10,000 | ₹49 fee, ₹5,000 limit (the checklist's ₹25–50K is too high for our order sizes) | ☐ |
| 11 | Prepaid saving | None · ₹50 · 5% | ₹50 (or 5% with a cap) | ☐ |
| 12 | Return policy | Damage only · 7-day exchange · 7-day refund | 7-day exchange or store credit; refund for damaged or wrong items | ☐ |
| 13 | Refund approval limit | ₹1,000 · ₹2,500 · ₹5,000 | Two people approve refunds above ₹2,500; one person below, always logged | ☐ |
| 14 | Packing proof | Photos only · photos + video | Numbered tag and weight on every piece; photos always; video above ₹2,000 | ☐ |
| 15 | Same-day Delhi NCR at launch | Yes · later | Yes, booked by hand, 1 pm cut-off | ☐ |
| 16 | International at launch | Yes · later | Later (P2); WhatsApp enquiries until then | ☐ |
| 17 | Wholesale / resellers online | Now · later · never | Later (P3), once retail is stable | ☐ |
| 18 | Online vs store prices; stock buffer | Same · different; buffer 0 · 1 | Same prices, online-only offers as coupons; keep 1 unit of each bestseller back from online | ☐ |
| 19 | Who runs daily operations and support | Owner · partner · hire | Name one person and one backup; publish support hours | ☐ |
| 20 | Marketing budget, months 1–3 | ₹0 · ₹10K · ₹30K a month | Start after the first 50 orders, at ₹10,000–₹30,000 a month | ☐ |
| 21 | Brand identity | Keep · refresh | Refresh a simple logo kit before design starts | ☐ |
| 22 | Plating promise on the anti-tarnish range | None · 3 months · 6 months | Decide after testing supplier samples | ☐ |
| 23 | Real gold or silver online | Now · later · never | Later, as the Phase 3 module (section 13). Confirm whether any current pieces are 925 silver. | ☐ |
| 24 | OTP channel at launch | WhatsApp · SMS · both | WhatsApp only: less than half the cost and no DLT registration. Add SMS if more than about 5% of logins fail. | ☐ |

### Next steps this week

1. Read this PRD together, go through Appendix B with the senior developer, and mark decisions 1–24.
2. Fill the "What we still need" list in section 2 (prices, product codes, GST status), and answer the 925-silver question.
3. Send this PRD to 2–3 developers and ask for a fixed quote by milestone and a timeline. Ask the senior developer to review the quotes.
4. Check the domain name. Buy the domain and the VPS only after choosing the developer, so the setup follows Appendix E.
5. Start GST confirmation with the CA. Apply for Razorpay, Cashfree, Shiprocket and WhatsApp Cloud API.
6. Set up a lightbox corner in the store and shoot the first 20 products to the standard in section 16.
