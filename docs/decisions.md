# Shiva Jewel · Decisions record (Phase 0, Task 0.1)

**Status:** AGREED by the owner on 21 Dec 2026 · Phase 0 complete (see Part 0, item 4) · partner signature pending · based on PRD v2.1 §28 and the Prompt Book

**How to use it:** the "Draft choice" column is the PRD's recommendation, and the "Agreed / Changed to" column is what we decided. This file goes into the repository at `docs/decisions.md`. Every Claude prompt reads it from then on, and the settings in Part 3 become the defaults in the admin panel.

---

## Part 0 · What changed from the PRD, and what it does to the plan

Three answers differ from the PRD. Everything else follows the PRD's recommendation.

**1 · The owner builds the store (decision 3).** You build it yourself with Claude Code, following the Prompt Book. Two things become even more important:

- **Paid independent review before launch.** Book a senior developer for 2–3 days (₹10–25K) to review the payment, refund, stock, login and admin code in Phase 14. Also send them the payment design from Task 6.1 (ADR-010) before Phase 6 code is written. Claude reviewing its own work doesn't replace this.
- **A developer you can call.** Arrange a few paid hours a month with an experienced Node/PostgreSQL developer for when you're stuck. This replaces the PRD's ₹3,000/month retainer, so the lean budget stays about the same.

**2 · Everything is local until shortly before launch (decision 4).** Phase 2 of the Prompt Book splits in two:

| Part | When | What | Cost |
|---|---|---|---|
| **2A · Now** | Weeks 2–3 | Domain on Cloudflare (DNS, SSL). A free **coming-soon site with the policy pages on Cloudflare Pages**, so Razorpay, Cashfree and Meta KYC can go ahead. Email DNS records (SPF, DKIM, DMARC) and Resend verification. An R2 bucket for product images. CI, Bitwarden. (GitHub: the owner's personal account; see Part 0, item 5.) | ₹0 |
| **2B · Before launch** | About week 11–12 | Buy the KVM 2. Server hardening, Docker Compose, Caddy, Cloudflare firewall rules and Access, deploy pipeline, continuous backups, the first restore drill (T28). Staging runs there for Phase 14 testing. | ₹19,176 prepaid (24 months) |

Things that need care while everything runs on your computer:

- **Payment and courier webhooks.** Razorpay (test mode), Shiprocket and Meta must reach your computer. Use a free **Cloudflare Tunnel** on a separate subdomain (for example `dev-api.<domain>`). Open it only while testing, use only test keys, and never put live keys on your computer.
- **Back up your work.** Push to GitHub after every task. The local database is test data only, and a reset script rebuilds it.
- **Some tests need the real server.** The load test (T40), the restore drill (T28), the Cloudflare Access test (T38) and the ZAP scan of staging run in Phase 2B/14. Leave 3–4 weeks between buying the server and launch for these.
- **Computer:** at least 16 GB of RAM is recommended to run Postgres, Redis, Medusa and the storefront together.

**3 · The owner runs daily operations (decision 19).** You are also the builder, so name a backup person for the days you're coding or away. Your phone receives every owner alert, and the backup needs a staff login and the training guide (Task 11.4).

**4 · Phase 0 status and two later changes (21 Dec 2026).**

| Item | Status |
|---|---|
| 0-a Decisions 1–24 | Done. Recorded in this file. |
| 0-b "What we still need" list (PRD §2) | Done by the owner. Q6, Q7 and Q10 below still need to be written into this file. |
| 0-c Accounts in the business's name, Bitwarden, 2FA | Done |
| 0-d Domain | Name still open (Part 3, line 7). This line used to say "bought", but all later records say that it isn't. **The owner will connect it (nameservers to Cloudflare) only after the store is built and tested locally.** See the note below. |
| 0-e CA confirmation (GSTIN, HSN 7117 at 3%, tax on shipping, COD fee, gift wrap) | **Moved to a later phase.** Until then the code uses 3% everywhere, marked "CA to confirm", and the rate stays a setting. Must be done before launch (Part 0, item 12). |
| 0-f Lawyer booked for the policy pages | Done. Drafts are in `content/policies/`. |
| 0-g First 20 products | **Dummy data and placeholder images for now** (`catalogue/sample/`). Codes 9001+ so they never clash with real products. Replace them with real shoots before Phase 13. |
| 0-h Independent reviewer shortlisted | Done |
| Razorpay, Shiprocket, Meta/WhatsApp applications | Submitted |

**Note on the domain (0-d).** Nothing needs to be *transferred*. The PRD keeps the domain registered at Hostinger and only points its nameservers at Cloudflare. Two things depend on it earlier than launch:

- **Razorpay/Cashfree/Meta checks.** If a reviewer asks for a live website with policy pages before the domain is connected, publish the coming-soon site (Task 2A.2) on its free `*.pages.dev` address and give them that link. If they insist on the real domain, connect the nameservers then. That takes about an hour and doesn't stop local development.
- **The webhook tunnel (Task 2A.4)** needs a hostname on a domain managed by Cloudflare (for example `dev-api.<domain>`). Until the domain is connected, use Cloudflare's free temporary "quick tunnel" address for testing (it changes every time it starts, so the webhook URL in the Razorpay test dashboard has to be updated each time), or connect the domain early just for this.

### 5 · Owner choices after the Phase 0 gate (21 Dec 2026)
- **The GitHub repository stays public.** This is the owner's choice. As a result, nothing private may ever be committed: no keys, `.env` files, customer data, real order exports, database dumps, invoices, KYC documents, or bank/UPI details. Test keys go only in the local `.env`, which Git ignores.
- **GitHub stays on the owner's personal account** (`shivawebsite07-max`). There is no organisation. This replaces "GitHub organisation" in step 0-c and decision 3.
- **The open questions (Part 4, Q6, Q7, Q9–Q14) are asked only when the phase that needs them starts**, not earlier.

### 6 · Owner choices at the start of Phase 2A (21 Dec 2026)
- **No domain until the end.** The store is built and tested locally; connecting the domain (nameservers to
  Cloudflare) is the last step before launch, or earlier only if a KYC reviewer insists. Until then: the
  coming-soon site runs on `*.pages.dev`, and webhooks use a Cloudflare quick tunnel. Steps:
  `infra/cloudflare/README-2A.md` part 10.
- **Email: Google (Gmail) SMTP, free** (`infra/email/README.md`). Replaces "email domain verified" in Phase 2A.
  Before launch, move to a sending address on the domain (SPF, DKIM, DMARC). Gmail sends about 500 emails a day.
- **OTP:** the owner also mentioned email for OTP. Decision 24 (WhatsApp OTP only) stays until the owner
  decides otherwise; **to settle at the start of Phase 4** (see Part 4, Q15).
- **Uptime monitor: UptimeRobot free plan** (5-minute checks). Terms checked by the owner on 22 Dec 2026:
  section 3 allows "any use, including commercial and business use" (since 26 May 2026; Fair Use Policy applies;
  one account per person). Better Stack free stays the fallback.
- **Phase 2A gate (22 Dec 2026): the owner keeps the original Prompt Book milestone**, including the domain,
  Resend email domain and `dev-api` tunnel. Phase 2A therefore stays open until the domain is connected; this
  overrides "domain last" for the purpose of closing Phase 2A.
- **Q6, Q7, Q11: dummy values for now.** `content/site.json` marks them `[DUMMY]`; the coming-soon site's live
  build refuses to publish them. *(Answered on 22 Dec 2026: see Part 4.)*
- **Policy drafts reached the lawyer**; publish them with the LAWYER/owner notes removed (the build does this).
- **Policy wording approved by the owner (22 Dec 2026).** Claude drafted terms section 10 "Limitation of liability"
  and answers to the 18 open policy points; the owner approved all of them and asked to go ahead without waiting for
  the lawyer. Claude is not a lawyer; a lawyer's check is still recommended, above all for the five points left as
  hidden `LAWYER:` notes in `content/policies/` (product disclosure and Legal Metrology list, the 30-day lowest price
  rule, the contact-page declarations, National Consumer Helpline details, the Data Protection Board's complaint
  channel). Changes made: section 10 written; courts at New Delhi plus consumer commissions and e-Daakhil; working days
  defined (Mon–Sat, not public holidays); undelivered prepaid parcels refunded in full including shipping; privacy
  notice available in English or any Eighth Schedule language; cross-border wording; GST invoices kept 72 months from
  the annual return's due date (CA to confirm); data requests answered within 30 days; children's data deleted if found.

### 7 · Owner answers at the start of Phase 3 (21 Dec 2026)
- **Q9 real 925 silver: "No"** (first "not sure yet", then confirmed by the owner). The import and admin refuse `real_metal = Y`. The fields for it
  exist but stay empty until this changes.
- **Prior price next to a discount: the lowest price in the 30 days before the sale began.** Example: ₹2,499 normally,
  ₹1,999 in a sale since 5 January shows ₹2,499 for the whole sale; an earlier sale inside those 30 days counts.
  The lawyer confirms the wording before launch.
- **Product numbers count per category** (SJ-NS-0142 and SJ-KD-0142 may both exist). A search for "0142" opens the
  product if only one has that number; if several do, the customer sees those few.
- **New packages allowed:** BullMQ, a CSV reader, a ZIP reader, `sharp` if needed; exact versions, nothing paid. Used:
  `csv-parse` and `yauzl`, plus `multer` (upload form; already inside Medusa). BullMQ and `sharp` weren't needed (ADR 0009).
- **Until the real sheet is ready, the 20 dummy products are used.** Confirmed on 22 Dec 2026: they stay until Phase 13.
- **Phase 3 leftovers (22 Dec 2026):** low-stock alert and stock change history (AD-02) in Phase 11; category banner and
  texts (PL-06) in Phase 13.

### 8 · Owner answers at the start of Phase 4 (22 Dec 2026)
- **Q15 and decision 24 changed: customers can log in with a code by email or by WhatsApp.** Email first, because it is
  free; WhatsApp is added later. The owner doesn't want to work on the Meta set-up now.
- **Until Phase 10, WhatsApp codes go only to the test inbox on the computer** (Mailpit), and WhatsApp login stays
  switched off for customers. The real WhatsApp sender and Meta's delivery reports (parts of Task 4.1) move to Phase 10.
  Both must work before the launch gate (Phase 14).
- **One account, two ways in.** A phone or email is added to an account only after a code proves it. Phone stays
  required at checkout; with email login it is not proven, so COD orders keep the planned confirmation or call.
- **Order tracking (TR-01):** the code goes to the order's email for now, and to its phone once WhatsApp is on. An order
  without an email shows only its status until then.
- **Limits:** 3 codes in 10 minutes and 10 a day per phone or email; 20 an hour per internet address; 300 email codes and
  500 WhatsApp codes a day for the whole shop. Customers stay logged in for 30 days. Order details opened with a tracking
  code stay open for 30 minutes.
- **Before launch the shop needs a working email account** (the Gmail app password is on hold). Resend's free plan allows
  100 emails a day (PRD §9), which may be too few for codes plus order emails.
- The owner approved the Phase 4 plan (Tasks 4.1–4.5) with these changes.

### 9 · Owner answers to the checkout design, Task 6.1 (24 Dec 2026)
Details: `docs/adr/0024-checkout-hold-confirmation.md`. **The owner skips the independent review before
the code** (24 Dec 2026); the review after Phase 6 (Prompt Book C.5) covers the design as well.
- **Safety lock on Medusa's stock tables: yes.** A rule in the database that refuses to promise a piece twice, and stock never
  below zero. It adds no column and changes no value (permission needed by rule 15 of CLAUDE.md).
- **Moves added to the PRD's order status list (section 10):** Out for delivery → Delivered or Delivery failed · On hold → back to
  Paid or COD confirmed, or Cancelled · Return rejected → Closed · QC failed → Closed (the piece goes back to the customer, with
  the reason).
- **Money that the bank confirms after the unpaid order has closed (about 60 minutes after Pay):** Razorpay sends it back by itself, in 5
  to 7 working days. No order is made.
- **The 15 faults that the review of Phase 6 found: correct all of them** (25 Dec 2026, "Fix all 15 faults"; ADR 0032). That includes the point above for a payment that a customer *starts* after the order has closed, for example in a window that
  was left open: the money goes back, no order, also if the piece is still there. A payment that was started in time and that reaches the shop later still makes the order.
- **Limits that Claude chose for it:** 3 cash orders per phone number and 20 per internet connection may wait for their confirmation at the same time. The owner can change them; they are numbers in the code (`apps/backend/src/checkout/holds.ts`).

### 10 · Owner answers at the gate of Phase 6 (26 Dec 2026)
- **"Direct settlement" at Razorpay: off.** The owner showed the page "Settlement Preferences" (test mode): Razorpay collects the money and then pays it to the shop's
  bank account, by a schedule (the same day, the next day, or after 2 days without a fee). Nothing there sends the money straight to the bank. To be looked at once more in live mode, before launch.
- **Cashback offers in Razorpay's window: not wanted.** "Upto ₹50 cashback on Navi" isn't listed under Offers in test mode, so it isn't the shop's. Before launch Razorpay's
  support is asked to switch it off.

### 11 · Owner answers at the start of Phase 7 (27 Dec 2026)
The owner approved the plan for Tasks 7.1 to 7.5 in one go ("All five in order"). It contains these choices:
- **Exchange:** the new piece goes out as an order of its own, paid with the value of the piece that came back. The customer pays a difference, or gets the rest as store credit. The same piece
  again for a damaged or wrong one is free, also if its price has changed since.
- **Damaged or wrong piece:** the customer chooses a replacement or the money back. The pickup is free. **Change of mind:** exchange or store credit, and the ₹99 for the pickup is taken off the credit or paid with the exchange.
- **"Quality issue" counts as damaged:** report within 48 hours, with photos, free pickup. After that, the rules for a change of mind apply.
- **A second return on the same order is possible** while the 7 days run. New moves for the PRD's status list (section 10): built in Task 7.4.
- **Cash from couriers:** the owner gets an alert when it hasn't arrived 10 days after the delivery (setting).
- **Two people for a refund above ₹2,500:** the one who asks can't approve. All refunds of an order count together. A second person needs their own staff login before launch.
- **An order paid with store credit and money** (built in 7.3, ADR 0036): when a piece comes back, first the credit part comes back as credit, the rest as money the way it was paid. An own rule of the build, not asked; the owner can change it.
- **Store credit ends with the account:** whoever deletes their account loses what is left. The page must say so before they confirm.
- **Exchanges and store credit need a customer account** (built in 7.4, ADR 0037), because credit belongs to an account. A guest with a damaged or wrong piece can always get the money back without one. An own rule of the build, not asked; the owner can change it.
- **7 days to pay the difference of an exchange.** After that the value stays store credit. An own rule too (`EXCHANGE_DAYS` in `apps/backend/src/returns/exchange.ts`).
- **Disputes** (built in 7.5, ADR 0038): the owner answers the bank, never the shop by itself. While a bank wants a payment back, refunds of it wait. Reminders from 3 days before the last day; an alert when money isn't paid out after 10 days.
  Own rules, not asked; the owner can change them.
- **Store credit counts as a way of paying, not as a discount** (so GST stays on the full price). Placeholder until the CA confirms it.
- **Review before the pull request** (the owner, 27 Dec 2026: "Review it first"): 22 faults found and corrected, then the gate (ADR 0039). Three own rules came out of it, not asked; the owner can change them:
  goodwill that was given earlier makes a later refund of the same order smaller, because together never more goes back than was paid; a cancelled order gives everything back, also what was still waiting for an approval; and secret API keys don't open the admin.

### 12 · Owner answers at the start of Phase 8 (28 Dec 2026)
- **There is no CA yet.** The invoice format, the number series, the HSN codes and the rates for delivery, COD fee and gift wrap are chosen by Claude for now. What a CA must look at is on the list for the launch gate (`docs/later.md`, Task 14.4),
  to be done just before the shop goes live. This replaces "before Phase 8" for Q4, Q5 and Q13.
- **The two test refunds of ₹478 and ₹949 went through at Razorpay** on 28 December.
- **After the review of Phase 8** (28 Dec 2026) the owner decided: all 15 findings are corrected, the new tests stay, the gate runs again, and pull request 25 isn't merged before the owner says so (ADR 0043).
- Own rules, not asked; the owner can change them:
  - **A cash order gets its invoice when it is packed,** not when it is confirmed as PRD §15 says. Many cash orders are cancelled between the two, and each would need an invoice and a credit note (ADR 0040).
  - **E-way bill:** the staff see the flag and the owner gets a message, but packing isn't stopped (ADR 0043).
  - **Goodwill was paid, and later everything comes back:** then the last credit note lowers the GST of the goodwill too (ADR 0043; a CA must confirm it).

---

## Part 1 · The 24 decisions

| # | Decision | Options | Draft choice (PRD recommendation) | Agreed / Changed to | What it means for the build |
|---|---|---|---|---|---|
| 1 | Platform | Custom (Next.js + Medusa) · Shopify · WordPress | **Custom code: Next.js + Medusa v2** | ☑ Agreed | The whole Prompt Book assumes this. Choosing Shopify instead would replace Phases 1–13 with a different, shorter plan. |
| 2 | Database | PostgreSQL · MongoDB | **PostgreSQL** | ☑ Agreed | Medusa requires it. The database itself enforces the stock, refund, ledger and invoice rules (CLAUDE.md rule 5). |
| 3 | Who builds it | Freelancer · agency · in-house | Experienced freelancer, fixed price by milestone, plus a retainer | **☑ Changed to: the owner builds it, using Claude Code and this Prompt Book** | The owner follows the Prompt Book task by task. Every account is still in the business's name; GitHub stays on the owner's personal account (Part 0, item 5). No developer contract, IP clause or milestone payments are needed. Still required: the paid independent human review of the payment, refund, stock and security code before launch (₹10–25K, Phase 14), and an experienced developer you can call for a few hours when stuck (see Part 0). |
| 4 | Server at launch and when to grow | KVM 1 · KVM 2 · KVM 4 | One KVM 2 (India), for production plus an on-demand staging copy; upgrade in place when the §8 triggers fire | **☑ Agreed, with a change: everything runs locally on the owner's computer until shortly before launch. The KVM 2 is bought only then.** | Saves the server bill during the build (the 24-month prepaid term starts later). Changes Phase 2 and how webhooks are tested: see Part 0. |
| 5 | Formal security test (VAPT) | Before launch · before first festive sale | **Before launch if the budget allows; otherwise before the first festive sale.** The automated scan and the human code review are mandatory either way. | ☑ Agreed | Before launch: add VAPT scope in Task 14.3 and about ₹30–100K to the budget. Later: put a calendar date in PROGRESS.md (see conflict C2). |
| 6 | Payment gateways | Razorpay · Cashfree · both | **Razorpay at launch. Open a Cashfree account now; integrate it in P2 (Task 16.4).** | ☑ Agreed | Phase 6 builds only the Razorpay module. The "active gateway" switch exists from day one (Task 5.1), so adding Cashfree later needs no checkout redesign. See conflict C1 about Cashfree's offer. |
| 7 | Domain name | shivajewel.in · shivajewels.in · .com | **Check availability; buy matching .in and .com, no hyphens.** Final name: ________ | ☑ Agreed | Needed before Phase 2: DNS on Cloudflare, email domain (SPF/DKIM/DMARC), Razorpay and Meta applications. The second domain redirects to the main one. |
| 8 | Launch catalogue size | 50 · 150–300 · everything | **150–300 bestsellers at launch, then 30–50 new a week** | ☑ Agreed | Sets the photo/data workload (start shooting in week 3). PostgreSQL search is enough until about 2,000 products. |
| 9 | Free-shipping threshold | Always free · ₹499 · ₹999 | **Free above ₹999; ₹79 below** | ☑ Agreed | Settings: threshold and fee. The threshold is checked on the cart **after** discounts (see open question Q1). Feeds the free-shipping progress bar (CT-06). |
| 10 | COD fee and limit | Free · ₹49 · ₹79; limit ₹3,000–₹10,000 | **₹49 fee, ₹5,000 limit** | ☑ Agreed | Settings: COD fee and maximum. The code has a hard legal floor: COD is never offered at ₹2 lakh or more, whatever the setting says (Task 5.4). |
| 11 | Prepaid saving | None · ₹50 · 5% | **₹50 off (or 5% with a cap) for UPI/card** | ☑ Agreed | Applied by the server only when an online payment method is selected, and removed if the customer switches to COD. Shown as its own line. |
| 12 | Return policy | Damage only · 7-day exchange · 7-day refund | **7-day exchange or store credit; full refund for damaged or wrong items** | ☑ Agreed | Return window = 7 days from delivery. Change-of-mind returns give exchange or credit only. The refund path is for damaged or wrong items. Earrings and customised pieces are excluded from change of mind (see conflict C5). |
| 13 | Refund approval limit | ₹1,000 · ₹2,500 · ₹5,000 | **Above ₹2,500, two different people approve. Below it, one person. Always logged.** | ☑ Agreed | Setting: single-approver limit. The database and code block the requester from approving their own refund. COD payouts are always approved by the owner. |
| 14 | Packing proof | Photos only · photos + video | **Numbered tag and weight on every piece; photos always; video for orders above ₹2,000** | ☑ Agreed | Packing screen (AD-19) blocks "Packed" until the tag, weight and photos are recorded. Setting: video threshold. Buy numbered tags and a 0.01 g scale. |
| 15 | Same-day Delhi NCR at launch | Yes · later | **Yes, booked by hand on Porter/Borzo, 1 pm cut-off, about ₹149** | ☑ Agreed | Settings: same-day fee, cut-off time, pincode list. There's no courier API at launch; staff record the booking reference by hand. |
| 16 | International orders at launch | Yes · later | **Later (P2); take WhatsApp enquiries until then** | ☑ Agreed | Checkout accepts Indian addresses and +91 numbers only. The site shows a "shipping abroad? WhatsApp us" note. |
| 17 | Wholesale / resellers online | Now · later · never | **Later (P3), once retail is stable** | ☑ Agreed | No B2B pricing or GSTIN invoices at launch. The invoice model leaves an optional buyer-GSTIN field for later. |
| 18 | Online vs store prices; stock buffer | Same · different; buffer 0 · 1 | **Same prices; online-only offers given as coupons. Keep 1 unit of each bestseller back from online.** | ☑ Agreed | The buffer applies only to products marked as bestsellers that have more than one unit (see conflict C4). Staff must enter every counter sale on the "Sold in store" screen. |
| 19 | Who runs daily operations and support | Owner · partner · hire | **One named person plus one backup; publish support hours.** | **☑ Changed to: the owner (me) runs daily operations and support.** Backup: ________ Hours: ________ | Their phones receive the Telegram owner alerts. They are trained on the packing, QC, counter-sale and COD screens (Task 11.4 staff guide). |
| 20 | Marketing budget, months 1–3 | ₹0 · ₹10K · ₹30K a month | **Start after the first 50 orders, at ₹10,000–₹30,000 a month** | ☑ Agreed | No build impact apart from analytics. Meta Pixel + Conversions API and GA4 must be working at launch, so ad money isn't wasted later. |
| 21 | Brand identity | Keep · refresh | **Refresh a simple logo kit before design starts** | ☑ Agreed | Phase 13 design tokens use the brand colours if they exist, otherwise the PRD palette. See conflict C6 about cost. |
| 22 | Plating promise on the anti-tarnish range | None · 3 months · 6 months | **Decide after testing supplier samples** | ☑ Agreed | If chosen, add a "plating promise" claim type to returns and a line in the policies. Until decided, the site makes no plating promise anywhere. |
| 23 | Real gold or silver online | Now · later · never | **Later, as the Phase 3 module. First confirm whether any current pieces (e.g. moissanite) are real 925 silver.** Answer: ________ | ☑ Agreed | Real-metal fields exist in the database but stay empty. Any 925 piece must not be listed until the real-metal rules (HUID if hallmarked, honest labelling) are handled. |
| 24 | OTP channel at launch | WhatsApp · SMS · both | **WhatsApp only. Add SMS if more than about 5% of logins fail.** | **☑ Changed to: email and WhatsApp; email first, WhatsApp from Phase 10** (Part 0, item 8) | No DLT registration needed now. The login screen explains that the code arrives on WhatsApp. Guest checkout stays available (see conflict C3). |

---

## Part 2 · Conflicts and risks to settle before building

These come from the PRD's own recommendations and dates, so they apply even if you agree to everything in Part 1.

**C1 · Noted. Cashfree's 0% offer will probably have expired by launch (decision 6).** The PRD notes Cashfree's new-merchant offer (0% on the first ₹20 lakh) runs only until 31 March 2027. A 16-week plan starting now puts public launch around mid-April 2027. So don't choose Cashfree as the first gateway because of that offer, unless the launch date moves earlier or Cashfree extends it. Recheck when signing up.

**C2 · "Before the first festive sale" may mean right after launch (decision 5).** Akshaya Tritiya and the summer wedding season fall around April–May, close to the planned launch. If you defer the VAPT, write down a fixed date for it now. **Date:** ________. Otherwise "before the first festive sale" quietly turns into "never".

**C3 · Guest checkout without WhatsApp (decisions 24 and 10).** Guests can check out without an OTP, but COD confirmation is sent on WhatsApp. A guest with no WhatsApp can't tap Confirm, so their COD order only gets confirmed by the 12-hour phone call, or is cancelled at 24 hours. That's acceptable, but the person in decision 19 must actually make those calls every day. Alternative: require a WhatsApp OTP for COD orders only (lowers fake orders, adds a little friction). **Decided:** ☑ keep as planned (the owner makes the 12-hour calls; the backup covers absences).

**C4 · The stock buffer would hide one-of-a-kind pieces (decision 18).** A buffer of 1 on a product with 1 unit leaves 0 to sell online. The build applies the buffer only to products marked "bestseller" that have more than one unit. **Decided:** ☑ yes.

**C5 · Agreed. Earrings are non-returnable for hygiene, but damaged or wrong earrings are still covered (decision 12).** Consumer rules don't let a hygiene exclusion cover a defective or wrong item. The policy text and the code treat earrings as "no change-of-mind return", while damage and wrong-item claims (reported within 48 hours) still get a replacement or refund. The lawyer confirms the final wording.

**C6 · The logo refresh vs the lean budget (decision 21 vs PRD §26).** §28 recommends refreshing the logo before design starts. The lean budget (§26) sets ₹0 for the logo and says "keep the current logo". **Decided:** ☑ refresh (decision 21 agreed). Add about ₹5–30K to the budget and finish the logo before the storefront design starts. Since the storefront is Phase 13, you have until about week 10.

**C7 · Noted. The 30-day "prior price" rule applies from day one.** From 1 January 2027, any discount must show the lowest price of the previous 30 days. That date is before launch, so the launch-offer coupon and any sale prices must be real discounts. Don't raise the MRP before a sale. The admin flags it if anyone does.

**C8 · Noted. DPDP duties start on 13 May 2027, right around launch.** The plan already builds consent records, the privacy notice and "delete my data" for launch (Phase 4). Just don't let anyone move them to "later".

**C9 · Change-of-mind pickup fee vs "fair returns" positioning (decisions 12 and PRD §21).** §21 charges the customer ₹99 for a change-of-mind reverse pickup. That's fair and legal if it's shown before payment (CO-08, §11). Damage and wrong-item returns must stay free. **Decided:** ☑ ₹99.

**C10 · Noted. Packing video threshold vs refund approval limit (decisions 14 and 13).** Video starts above ₹2,000 and the second approver above ₹2,500. That's consistent: every refund that needs two approvers also has packing video behind it. If you change either number, keep the video threshold at or below the approval limit.

---

## Part 3 · Settings the admin must be able to change

All defaults below, including the "Suggested" ones, were agreed on 21 Dec 2026. These become the defaults in the Store Settings module (Prompt Book Task 5.1). Each change in admin is audited. "Source" says where the default comes from: a decision number, the PRD section, or **Suggested** where the PRD gives no number (please confirm those).

| Setting | Default | Source |
|---|---|---|
| Free-shipping threshold | ₹999 | Decision 9 |
| Standard shipping fee (below threshold) | ₹79 | Decision 9 |
| Same-day NCR fee | ₹149 | Decision 15 / §21 |
| Same-day cut-off (IST) | 13:00 | Decision 15 |
| Same-day pincode list | NCR pincodes (list to supply) | Decision 15 |
| Dispatch time, ready stock | 24–48 hours | §21 |
| Holiday list for delivery estimates | Sundays + national holidays | Suggested |
| COD enabled | Yes | Decision 10 |
| COD maximum order value | ₹5,000 (hard ceiling: never at ₹2 lakh or more) | Decision 10 / §20 |
| COD fee | ₹49 | Decision 10 |
| COD blocked pincodes | Empty at launch | CO-07 |
| COD blocked after N refused deliveries | 2 | §21 |
| COD confirmation call after | 12 hours | OP-05 |
| COD auto-cancel after | 24 hours | OP-05 |
| Alert when a courier hasn't paid out COD cash after | 10 days from delivery | Part 0, item 11 |
| Prepaid saving | ₹50 flat (or 5% with cap ₹____) | Decision 11 |
| PAN / Form 97 required above | ₹2,00,000 | CO-16 (legal, not editable below) |
| E-way bill flag above | ₹50,000 | §20 |
| Stock hold at payment | 15 minutes | §10 |
| Unpaid order closes after | 60 minutes | CO-10 |
| Pay-now reminder after | 15 minutes (only if still in stock) | CO-10 |
| Bestseller stock buffer | 1 unit (bestsellers with more than 1 unit only) | Decision 18 / C4 |
| Low-stock alert threshold | 2 units | Suggested |
| “New” badge and New arrivals | 30 days after the product was added | Suggested (Phase 3, to confirm) |
| “Bestselling” order counts | Units sold in the last 90 days | Suggested (Phase 3, to confirm) |
| Popular searches | Last 30 days, searched by at least 3 visitors | Suggested (Phase 3, to confirm) |
| Return window | 7 days from delivery | Decision 12 |
| Damage / wrong-item report window | 48 hours from delivery | §21 |
| Change-of-mind reverse-pickup fee | ₹99 | §21 / C9 |
| Store credit ends after | never (0 days). A change counts only for credit given afterwards | Q3 |
| QC weight tolerance | ±0.5 g | §11 |
| Single-approver refund limit | ₹2,500 | Decision 13 |
| Packing video required above | ₹2,000 | Decision 14 |
| Shipment protection for parcels from | ₹2,500 | §9 / §17 |
| High-value order review (hold) above | ₹10,000 | Suggested (AD-17) |
| First-time COD review above | ₹3,000 | Suggested (AD-17) |
| Velocity hold: orders from same phone/address/IP in 24 h | 3 | Suggested (§12) |
| OTP: requests per phone number or email | 3 per 10 minutes, 10 a day | AC-01 / Part 0, item 8 |
| OTP: requests per internet address | 20 per hour | Part 0, item 8 |
| OTP: validity / attempts | 5 minutes / 5 attempts | §12 |
| OTP: daily send cap, WhatsApp (all numbers) | 500 a day (≈ ₹70) | Suggested (§12) |
| OTP: daily send cap, email (all addresses) | 300 a day | Part 0, item 8 |
| Customer stays logged in | 30 days | Part 0, item 8 |
| Order details open after a tracking code | 30 minutes | Part 0, item 8 |
| Gift wrap + message card price | ₹____ (one price per order; built in 5.6, not offered until a price is set in Shop settings) | CT-08 (to decide) |
| Apology coupon for a late payment on a sold piece | ₹100 | Suggested (§10) |
| Soft-launch thank-you coupon | ₹____ / ___% | §23 (to decide) |
| Plating promise | None until decision 22 | Decision 22 |
| Seller on invoices | Shiva Jewel's, 324, Ground Floor, Nawada Bazar, Najafgarh, New Delhi 110043, GSTIN 07AHFPM2872A1ZM | Q6 |
| Goodwill money lowers the GST | No (the careful way, until a CA has answered) | Part 0, item 12 |
| Monthly GST files to the accountant | Off, no address (there is no CA yet) | AD-05, AD-10 |
| Announcement bar | "Free shipping above ₹999 · COD available" | GL-02 |
| Switches (emergency) | Checkout on, online payment on, COD on, no methods hidden, active gateway Razorpay | AD-22 |

---

## Part 4 · Other questions the build will need answered (not in the 24)

The draft answers were agreed on 21 Dec 2026. The blanks (Q6, Q7, Q10) still need the owner's information.

| # | Question | Answer | Needed by |
|---|---|---|---|
| Q1 | Is the free-shipping threshold checked before or after coupon discounts? | After discounts. The saving for paying online isn't counted (ADR 0020) | Built (5.3, 5.5) |
| Q2 | Can a coupon be combined with the prepaid saving? | Yes, one coupon + prepaid saving; no coupon stacking (owner approved the plan of Task 5.5, 23 Dec 2026) | Built (5.5) |
| Q3 | Does store credit expire? | No expiry (a setting, ADR 0036) | Built (7.3) |
| Q4 | How is shipping, the COD fee and gift wrap taxed (HSN/SAC and rate)? | Same rate as the jewellery (3%) until the CA says otherwise | Before launch (CA; Part 0, item 12) |
| Q5 | Invoice number format | `SJ/26-27/000001` (16 characters max) | Built with this; CA before launch (Part 0, item 12) |
| Q6 | GSTIN, legal business name and entity type | GSTIN 07AHFPM2872A1ZM (check digit verified; PAN type P = individual), name "Shiva Jewel's", Proprietorship; address 324, Ground Floor, Nawada Bazar, Najafgarh, New Delhi 110043 (owner, 22 Dec 2026). Owner confirmed the GST certificate's "Legal Name" is the same | Phase 2A (policy pages, payment KYC) |
| Q7 | Grievance officer: name, email, phone | Shubham, Manager, +91 79821 23506, email shivawebsite07@gmail.com (owner, 22 Dec 2026) | Phase 2A (policy pages) |
| Q8 | How long to keep abandoned guest carts and their phone numbers | 90 days, then anonymise | Phase 8 |
| Q9 | Are any current pieces real 925 silver? (decision 23) | No (confirmed by the owner): real metal stays refused | Answered |
| Q10 | Which staff need admin logins at launch, and with which role (owner / staff)? | Owner (me) as owner; backup person as staff: ________ | Phase 11 |
| Q11 | Support hours (shown on policy pages, contact page and messages) | 11:00 am – 7:00 pm, every day, support and shop (owner, 22 Dec 2026). Support email shivawebsite07@gmail.com | Phase 2A (policy pages) |
| Q12 | Date for the independent security review (conflict C2) | ________ | Book during Phase 12; review in Phase 14 |
| Q13 | CA confirms GSTIN, HSN 7117 at 3%, and the tax on shipping / COD fee / gift wrap (Q4). Also: when the tax of a line is an odd number of paise, CGST gets the extra paisa (ADR 0019) | ________ (no CA yet) | Before launch (moved by the owner on 28 Dec 2026; 3% until then) |
| Q14 | Partner signature on this file | ________ | Before launch (Phase 15) |
| Q15 | OTP by email as well as WhatsApp? | Both: email first, WhatsApp from Phase 10 (owner, 22 Dec 2026; Part 0, item 8) | Answered |
| Q16 | CA: how the shop completes and files Form 97 when a buyer above ₹2 lakh has no PAN, and how long PANs and forms must be kept (ADR 0021) | ________ (until then such orders are held for staff) | Before launch (Phase 15) |

**Owner instruction (21 Dec 2026):** ask these only when the phase in "Needed by" actually needs them, not before. The list per task, and what is already answered: `docs/later.md`.

---

## Sign-off

| | Name | Date | Signature |
|---|---|---|---|
| Owner | | | |
| Partner | | | |

*When anything here changes later, update this file first. Then run the next Claude task, which reads it.*
