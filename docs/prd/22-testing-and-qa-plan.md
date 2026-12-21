# Section 22 · Testing and QA plan

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 51 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Nothing goes live until it has been tested on real phones, with test payments, against the bad cases as well as the happy path, and then with real orders from friendly customers. Most of the test effort goes to payments, orders, stock and refunds.

### Three environments

- **Development:** The developer's laptop runs the same services as production through Docker Compose, started with one command.
- **Staging (same server, on demand):** A copy of the store on the same VPS with its own database and Razorpay test keys, behind Cloudflare Access and hidden from Google. Switched on only while testing. Production data is masked before any copy.
- **Live (KVM 2):** Only tested, approved builds reach it, at quiet hours. A final real-money test with a ₹1 product.

### Types of testing

| Type | What we check | Tool / who |
|---|---|---|
| Unit | Price, discount, GST split, COD rules, refund limits and status moves, the logic most likely to cost money if wrong. | Vitest, on every change |
| Integration | Medusa workflows with Razorpay in test mode; webhook handlers replaying recorded events; Shiprocket calls. | Vitest, on every change |
| End-to-end | Browse → cart → pay (success, failure, timeout) → track → return → refund, at phone and desktop sizes. | Playwright, on every change |
| Bad cases | Duplicate and out-of-order webhooks, a crash mid-payment, two buyers on the last piece, a late payment, price tampering, a coupon race, double refunds (T29–T42). | Playwright and scripts |
| Functional | Every requirement ID in sections 14 and 17 works as written. | Tester with the test-case sheet |
| Devices and browsers | Layout and flows on the device matrix below, including slow 4G. | Real phones + throttling |
| Payments and shipping | Every payment method; full and partial refunds; pincode checks, labels, tracking, NDR, RTO and reverse pickup. | Razorpay test mode; Shiprocket, then 5 real parcels |
| Performance | Core Web Vitals on each page type; load at the 100-shopper target, then up to the breaking point. | Lighthouse, PageSpeed, k6 on staging |
| Security | Section 12: automated scan, ownership tests, peer review of money code, and the formal test (VAPT). | OWASP ZAP, second developer, auditor |
| SEO and analytics | Structured data, sitemap, canonical tags, staging not indexed; GA4 and Pixel events fire once with correct values. | Rich Results Test, GA4 DebugView |
| Accessibility and content | Contrast, labels, keyboard use; every product has correct price, photos, video, specs, origin and stock. | Lighthouse, axe; catalogue person |
| User acceptance | Owner, partner and 10–15 real customers complete real orders and give feedback. | Soft launch |
| Restore drill | Production backup restored onto a fresh VPS, and timed (T28). | Developer, with the owner watching |

### Device test matrix

| Device | Browser | Why |
|---|---|---|
| Budget Android (about ₹8,000–₹12,000, for example Redmi or Realme) | Chrome | The most common customer phone; the slowest case |
| Samsung mid-range Android | Samsung Internet + Chrome | A popular phone with its own browser |
| iPhone (iOS 16 or newer) | Safari | Behaves differently with video and payments |
| Windows laptop · MacBook / iPad | Chrome, Edge · Safari | Desktop shoppers and the admin team |

### Key test cases

The full sheet has test cases for every requirement ID. These must pass before launch. T29–T42 are the bad cases from sections 10– 12.

| # | Scenario | Expected result |
|---|---|---|
| T01 | Search "0142" | Opens product SJ-NS-0142 directly |
| T02 | Search "kde" and "mojonight" | Shows kadas and moissanite products |
| T03 | Apply 3 filters on mobile, then remove one chip | Results update correctly; the count matches |
| T04 | Open a product from page 2, press back | Returns to the same position in the list |
| T05 | Pincode check: Delhi NCR, another state, unserviceable | Correct date; same-day shown only in NCR; a clear "not deliverable" message |
| T06 | Tap the product video on 4G | Plays within 3 seconds; the page was fast before the tap |
| T07 | 50 checkouts fired at the same moment for the last unit | Exactly one order; the other 49 see "sold out" before paying |
| T08 | Apply an expired, a valid, and a below-minimum coupon | The correct message for each; totals correct |
| T09 | Guest checkout with UPI (test success) | Order confirmed, stock reduced, invoice created, WhatsApp + email within 1 minute |
| T10 | UPI payment failure, then retry with card | One order, one payment; no duplicate |
| T11 | Close the browser during payment; the payment succeeds | The webhook confirms the order anyway; customer notified |
| T12 | Unpaid order left alone | Stock released at 15 minutes; reminder only if still in stock; order closed at 60 minutes |
| T13 | COD order above the COD limit, and an order above ₹2 lakh | COD hidden with an explanation; PAN asked above ₹2 lakh |
| T14 | COD order: customer taps Cancel on WhatsApp | Order cancelled, stock released, admin sees the reason |
| T15 | Order to Delhi and to Maharashtra | Invoice shows CGST + SGST for Delhi and IGST for Maharashtra |
| T16 | Order sent to Shiprocket, label printed, courier scan | Status changes to Shipped automatically; tracking page and WhatsApp updated |
| T17 | Failed delivery (NDR) | Customer gets reattempt options; admin sees it in the daily list |
| T18 | Return request on day 6 and on day 8 | Allowed on day 6; not offered on day 8 |
| T19 | Return with a wrong tag number or a weight outside tolerance | QC fails; no refund; the piece is sent back with photos |
| T20 | Customer cancels a prepaid order before dispatch | Automatic full refund; stock restored; ledger and credit note correct |
| T21 | Request an OTP 4 times in 5 minutes | The fourth request is blocked with a wait message |
| T22 | A packer opens settings, exports customers, or calls an admin API directly | Denied, and logged in the audit log |
| T23 | (P2) Review submitted by a non-buyer | Not allowed; buyer reviews show "Verified buyer" |
| T24 | Counter sale entered on the phone screen | Online stock drops at once; entry is in the audit log |
| T25 | "Delete my data" request | Personal data erased; invoices kept as tax law requires; confirmation sent |
| T26 | Old product URL after renaming | Redirects (301) to the new URL |
| T27 | GA4 purchase event for a test order | Fires once with the correct value and items |
| T28 | Restore a production backup onto a fresh VPS, timed | Store works; data within 5 minutes of the failure point; time under 4 hours recorded |
| T29 | The same webhook sent 3 times | One order, one ledger row, one message |
| T30 | Customer pays twice for one checkout (two tabs) | One order; the second payment refunded automatically; customer told |
| T31 | Server stopped after payment, before the order is created | After restart, the webhook retry or the 15-minute check creates the order; customer notified |
| T32 | Payment arrives after the reservation expired and the piece sold | Automatic full refund and an apology message; no second order |
| T33 | Browser sends a lowered price or total | Ignored; the Razorpay order has the correct amount; attempt logged |
| T34 | Customer A changes the ID in the URL to open customer B's order, invoice or address | "Not found"; attempt logged |
| T35 | A single-use coupon used from two tabs at once | Exactly one succeeds |
| T36 | Refund double-clicked, retried after a timeout, and an over-refund attempted | Exactly one refund; the over-refund is rejected by the database |
| T37 | OTP requested 50 times from one IP for different numbers | Blocked; Turnstile challenge; alert sent |
| T38 | Admin or staging opened without a Cloudflare Access login | Blocked before reaching the server |
| T39 | Refund and shipping webhooks arrive out of order | Final status correct; no invalid status move |
| T40 | k6 load test: 100 shoppers at once with 10 orders a minute, then raised to 3–5× | At 100: errors under 1%, checkout p95 under 1.5 s. Breaking point recorded |
| T41 | Payment-outage drill: switch hides online payment (AD-22) | A clear message; COD within limits still works; switching back restores payment |
| T42 | Counter sale entered while an online customer pays for the last unit | Only one sale succeeds; the other side sees "sold out" or is refunded automatically |

### Bug severity and launch criteria

| Severity | Definition and fix time |
|---|---|
| Blocker | Can't order or pay, money or data loss, a security hole. Fix before launch, or immediately if live. |
| Critical | Wrong price or tax, broken key feature. Fix before launch, or within 24 hours if live. |
| Major | Feature degraded but has a workaround. Fix within 1 week. |
| Minor | Cosmetic. Goes into the backlog. |

**Ready to launch when…**

- Zero blocker or critical bugs open; T01–T42 pass
- 20+ real test orders: UPI, card, netbanking, COD, one refund, one exchange
- Load test passed at 100 shoppers at once; breaking point recorded
- Restore drill done in under 4 hours
- No high or critical security findings open
- Alerts reach the owner's and developer's phones
- Runbooks written and walked through once
- Policy pages live; owner and partner sign off

> **After launch: hypercare**
>
> For the first 2 weeks, check daily: the exceptions dashboard, failed payments, error logs, 404 pages, uptime, checkout drop-off, and every complaint. The developer is on call for blockers within 2 hours.
