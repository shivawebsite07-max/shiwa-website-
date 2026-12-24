# Requirement trace

Every requirement ID in PRD sections 14 and 17 (GL-01 … AD-23, 137 IDs) and every test T01–T42 from PRD section 22.
The PRD is the source of truth; the text copies are in `docs/prd/`. Update this file at the end of every task.

Last updated: 24 Dec 2026 (Phase 6). Paths without a folder are under `apps/backend/`; `*.spec.ts` files are in its `integration-tests/http/`.

## How to read this file

- **Status:** `todo` · `content ready` (text or data exists, no code yet) · `in progress` · `done + tested` · `deferred` (with reason).
  A row is `done + tested` only when the code is merged **and** a named test proves it.
- **Priority and PRD phase** are copied from the PRD. Must = needed for launch. P1 = launch, P2 = months 1–4 after launch, P3 = month 5 onwards.
  - The §17 admin table (AD-) has no phase column. Its Must rows are launch items, so they show P1. AD-14 and AD-23 are marked "Could · P3" in the PRD.
  - Tests have no priority in the PRD. Section 22 makes "T01–T42 pass" a launch criterion, so they show "Launch gate". T23 is marked (P2) in the PRD.
- **Build phase** is the Prompt Book phase that builds it (Appendix D2 for requirements, Appendix D1 for tests). A note in brackets says which part, for example "4 (API), 13 (UI)".
- **Implementation** and **Tests** are filled in when the code and its tests exist: file paths and test names.
- `docs/tools/check_trace.py` checks that every ID in `docs/prd/` has exactly one row here, and that T01–T42 are all listed.

## Requirements (PRD §14 customer-facing, §17 admin)

| ID | Short description | Priority | PRD phase | Build phase | Status | Implementation | Tests |
|---|---|---|---|---|---|---|---|
| GL-01 | Sticky header with logo, search, account and cart icon showing the item count (wishlist icon added in P2). (§14.1) | Must | P1 | 13 | todo | | |
| GL-02 | Announcement bar editable from admin, for example "Free shipping above ₹999 · COD available". (§14.1) | Must | P1 | 13 | in progress (text editable in admin and served; the bar itself in Phase 13) | `src/settings/index.ts`, `src/api/store/settings/route.ts` | `settings.spec.ts`: "shows only what customers may know" |
| GL-03 | Navigation: mega menu on desktop; slide-in drawer on mobile with categories, occasions, styles, Track order … (§14.1) | Must | P1 | 13 | todo | | |
| GL-04 | Floating WhatsApp button. (§14.1) | Must | P1 | 13 | todo | | |
| GL-05 | Footer: about, policies, contact, store address with map link, hours, social links, payment icons, GSTIN and … (§14.1) | Must | P1 | 13 | in progress (coming-soon site footer done; storefront in Phase 13) | `apps/coming-soon/src/render.ts` (footer), `content/site.json` | `apps/coming-soon/src/__tests__/build.test.ts` |
| GL-06 | Small, non-blocking cookie and consent notice. (§14.1) | Must | P1 | 4 (API), 13 | in progress (records the choice; banner in Phase 13) | `src/api/store/consent/`, `src/privacy/consent.ts` | `privacy.spec.ts`: "cookie choices" |
| GL-07 | Everything works on screens from 320 px wide (small Android phones) up to 1920 px desktops. (§14.1) | Must | P1 | 13 | todo | | |
| GL-08 | "Recently viewed" products strip. (§14.1) | Should | P1 | 13 | todo | | |
| GL-09 | English / Hindi language switch for key pages. (§14.1) | Could | P2 | 16 | todo | | |
| HM-01 | Hero banner, maximum 3 slides, with separate mobile and desktop images, each linking to a collection. (§14.2) | Must | P1 | 13 | todo | | |
| HM-02 | Trust strip: COD available · 7-day exchange · Secure UPI and card payments · Same-day delivery in Delhi NCR. (§14.2) | Must | P1 | 13 | todo | | |
| HM-03 | Shop by category: round image tiles, swipeable on mobile. (§14.2) | Must | P1 | 13 | todo | | |
| HM-04 | New arrivals carousel. (§14.2) | Must | P1 | 13 | todo | | |
| HM-05 | Watch & Shop: a row of vertical (9:16) video reels from our YouTube and Instagram. (§14.2) | Must | P1 | 13 | todo | | |
| HM-06 | Shop by occasion: Bridal, Festive, Daily wear, Kitty party. (§14.2) | Must | P1 | 13 | todo | | |
| HM-07 | Bestsellers carousel. (§14.2) | Must | P1 | 13 | todo | | |
| HM-08 | Shop by price chips (under ₹499 … ₹5,000+). (§14.2) | Should | P1 | 13 | todo | | |
| HM-09 | Real customer reviews with photos, pulled automatically from verified reviews (switched on once reviews … (§14.2) | Should | P2 | 13, 16 | todo | | |
| HM-10 | "Visit our store in Najafgarh": store photo, map, hours, call and WhatsApp buttons. (§14.2) | Should | P1 | 13 | todo | | |
| HM-11 | WhatsApp / email sign-up for new arrivals, with an unticked consent checkbox. (§14.2) | Should | P1 | 4 (consent API), 13 | in progress (consent API; form in Phase 13) | `PUT /store/customers/me/preferences` with source `signup_form` | `privacy.spec.ts`: "message preferences" |
| HM-12 | YouTube channel block ("Join 29K+ viewers") with a subscribe link. (§14.2) | Could | P1 | 13 | todo | | |
| PL-01 | Product grid: 2 columns on mobile, 4 on desktop. (§14.3) | Must | P1 | 3 (API), 13 | in progress (API done; grid in Phase 13) | cards in `src/catalogue/listing.ts` | `listing.spec.ts`: sorts and pages; "uses the same few queries" |
| PL-02 | Filters from section 13. (§14.3) | Must | P1 | 3 (API), 13 | in progress (API done; UI in Phase 13) | `src/catalogue/listing.ts`, `src/api/store/catalog/*` | `listing.spec.ts`: "every filter finds the right pieces", "counts what each filter value would show" |
| PL-03 | Sort options from section 13. (§14.3) | Must | P1 | 3 (API), 13 | in progress (API done; UI in Phase 13) | `src/catalogue/listing.ts`, `src/api/store/catalog/*` | `listing.spec.ts`: "sorts, always with sold-out pieces last" |
| PL-04 | "Load more" button with a count ("Showing 24 of 137"). (§14.3) | Must | P1 | 3 (API), 13 | in progress (API done; UI in Phase 13) | `count`, `limit`, `offset` in `GET /store/catalog/products` | `listing.spec.ts`: "pages without repeats" |
| PL-05 | Empty state when no product matches, with "clear filters" and suggestions. (§14.3) | Must | P1 | 3 (API), 13 | in progress (API answers empty with counts; UI in Phase 13) | `src/catalogue/listing.ts`, `src/api/store/catalog/*` | `listing.spec.ts`: unknown category |
| PL-06 | Category banner and a short SEO description (collapsed by default). (§14.3) | Should | P1 | 3 (API), 11.4, 13 | in progress (category description in the API; banner and texts in 11.4 and 13) | `GET /store/catalog/categories` (`description`) | `listing.spec.ts`: "answers the menu tree" |
| PL-07 | Out-of-stock items move to the end of the list. (§14.3) | Should | P1 | 3 (API), 13 | in progress (API done; UI in Phase 13) | `src/catalogue/listing.ts`, `src/api/store/catalog/*` | `listing.spec.ts`: "sorts, always with sold-out pieces last" |
| PL-08 | Quick view (desktop) and quick-add with a variant picker (mobile). (§14.3) | Could | P2 | 13, 16 | todo | | |
| SR-01 | Instant suggestions after 2 letters: products (image and price) and categories. (§14.4) | Must | P1 | 3 (API), 13 (UI) | in progress (API done; UI in Phase 13) | `src/catalogue/postgres-search.ts`, `GET /store/search/suggest` | `search.spec.ts`: "suggests products and categories"; `catalogue-speed.spec.ts` (p95 49 ms) |
| SR-02 | Search by product code: "0142" or "SJ-NS-0142" opens that product directly. (§14.4) | Must | P1 | 3 (API), 13 (UI) | in progress (API done; UI in Phase 13) | `parseCodeQuery`, `GET /store/search` | `search.spec.ts`: T01; `catalogue.test.ts` |
| SR-03 | Spelling tolerance and Hinglish synonyms: jhumka/jhumki, kada/kade/kde, mangalsutra/mangalsutr, … (§14.4) | Must | P1 | 3 (API), 13 (UI) | in progress (API done; UI in Phase 13) | `src/catalogue/search-text.ts`, synonyms in admin "Search words" | `search.spec.ts`: T02, synonyms; `search-text.test.ts` |
| SR-04 | No-results page: suggestions plus "Send us a screenshot on WhatsApp and we'll find it". (§14.4) | Must | P1 | 3 (API), 13 (UI) | in progress (API answers 0 results plus popular searches; WhatsApp text and page in Phase 13) | `GET /store/search`, `GET /store/search/popular` | `search.spec.ts`: "treats anything typed as plain words" |
| SR-05 | Popular and recent searches shown when the search box opens. (§14.4) | Should | P1 | 3 (API), 13 (UI) | in progress (API done; UI in Phase 13) | `GET /store/search/popular` (recent searches live in the browser, Phase 13) | `search.spec.ts`: "counts searches without personal data" |
| SR-06 | Admin report of top searches and searches with zero results (tells us what to stock and how to name things). (§14.4) | Should | P1 | 3 (API), 13 (UI) | done + tested | `src/catalogue/search-log.ts`, admin page `routes/search-words` | `search.spec.ts`: "counts searches without personal data, and shows popular and failed ones" |
| PD-01 | Gallery of 5–8 photos: white background, on-model or neck shot, close-up of stones, and a scale shot in hand. (§14.5) | Must | P1 | 13 (UI) | content ready (Phase 0) | `catalogue/README.md` §5, checker | see Phase 0 table |
| PD-02 | Product video in the gallery. (§14.5) | Must | P1 | 13 (UI) | content ready (Phase 0) | checker | see Phase 0 table |
| PD-03 | Title and product code. (§14.5) | Must | P1 | 13 (UI) | todo | | |
| PD-04 | Price block: selling price, MRP, % off, "Inclusive of all taxes". (§14.5) | Must | P1 | 3 (prior price data), 13 (UI) | in progress (price block and prior price in the API; UI in Phase 13) | `src/catalogue/price-history.ts`, `prior-price.ts`, `priceBlock` | `prices.spec.ts`, `prior-price.test.ts`; `admin-catalogue.spec.ts`: "refuses to open an ended sale again" |
| PD-05 | Variant selectors: colour or stone swatches; bangle size with a "Size guide" link. (§14.5) | Must | P1 | 13 (UI) | in progress (sizes and colour siblings in the API; UI in Phase 13) | `src/catalogue/detail.ts` | `listing.spec.ts`: "shows a product page with sizes, sister colours" |
| PD-06 | Specification table: finish / plating, base metal, stones, weight (g), length / dimensions, closure type, set … (§14.5) | Must | P1 | 3, 13 (UI) | in progress (stored and served; table in Phase 13) | `src/modules/jewellery`, `src/catalogue/detail.ts`; template columns, checker | `jewellery.spec.ts`: "creates a product with all jewellery details"; Phase 0 table |
| PD-07 | Honest disclosure line, for example "Gold-plated imitation jewellery. (§14.5) | Must | P1 | 3, 13 (UI) | in progress (stored, served, banned words refused; UI in Phase 13) | `validation.ts`, `disclosureLineFor`; `catalogue/README.md` §4, checker | `admin-catalogue.spec.ts`: "saves the details"; `catalogue.test.ts`; Phase 0 table |
| PD-08 | Stock status ("In stock", "Only 2 left"), always from real stock counts. (§14.5) | Must | P1 | 3 (data), 13 (UI) | in progress (live stock and labels in the API; UI in Phase 13) | `stockInfo` in `src/catalogue/listing.ts` | `listing.spec.ts`: "says “Only N left” only when that is really so" |
| PD-09 | Pincode check: estimated delivery date, COD available or not, same-day eligibility. (§14.5) | Must | P1 | 4 (lookup, memory), 5, 9 (real data), 13 (UI) | in progress (place, remembered pincode, dates, same-day and COD; real courier data in Phase 9) | `src/pincodes/lookup.ts`, `src/shipping/`, `GET /store/pincode/:pin`, storefront `lib/data/pincode.ts` | `addresses.spec.ts`: "GET /store/pincode/:pin"; `delivery.spec.ts`: "(PD-09)"; by hand in a browser |
| PD-10 | Buttons: Add to cart (main), Buy now, and "Ask on WhatsApp" (pre-filled with code and link). (§14.5) | Must | P1 | 13 (UI) | todo | | |
| PD-11 | Share (WhatsApp, copy link). (§14.5) | Must | P1 | 13 (UI) | todo | | |
| PD-12 | Trust badges: Secure payment · COD available · 7-day exchange · Quality-checked before dispatch. (§14.5) | Must | P1 | 13 (UI) | todo | | |
| PD-13 | Accordions: Description · Care instructions · Shipping and delivery · Returns and exchange. (§14.5) | Must | P1 | 13 (UI) | todo | | |
| PD-14 | Reviews: star breakdown, photo reviews first, "Verified buyer" badge, sort by newest or with photos. (§14.5) | Should | P2 | 13 (UI), 16 | todo | | |
| PD-15 | Structured data for Google (price, stock, rating) so search results can show stars and price. (§14.5) | Must | P1 | 13 (UI) | todo | | |
| PD-16 | Offers box: applicable coupons and the prepaid saving. (§14.5) | Should | P1 | 5, 13 (UI) | in progress (API; box on the page in 13) | `src/offers`, `GET /store/offers` | `offers.spec.ts`: "CT-03, CO-13: shows what fits" |
| PD-17 | "Complete the look" (matching earrings or bangles) and "You may also like". (§14.5) | Should | P1 | 13 (UI) | todo | | |
| PD-18 | "Notify me when back in stock" for sold-out items. (§14.5) | Could | P2 | 16 | todo | | |
| CT-01 | Slide-out mini cart after Add to cart, with "View cart" and "Checkout". (§14.6) | Must | P1 | 13 (UI) | todo | | |
| CT-02 | Cart page: image, name, variant, code, price, quantity stepper, remove, move to wishlist. (§14.6) | Must | P1 | 13 (UI) | todo | | |
| CT-03 | Coupon field plus a list of coupons the customer qualifies for. (§14.6) | Must | P1 | 5, 13 (UI) | in progress (API and a simple coupon field; list on the page in 13) | `src/offers`, `/store/carts/:id/coupon`, `/offers` | `offers.spec.ts`: "T08", "CT-03, CO-13" |
| CT-04 | Price summary: subtotal, discount, shipping estimate, total, "Inclusive of GST". (§14.6) | Must | P1 | 5, 13 (UI) | in progress (works, simple summary in the cart; design in Phase 13) | `src/checkout/totals.ts`, `price-order.ts`, `GET /store/carts/:id/totals`, ADR 0023, `docs/pricing.md` | `price-order.test.ts`, `totals.spec.ts`: "CO-08, CT-04: …" |
| CT-05 | Stock is re-checked at checkout, with a clear message if an item sold out meanwhile. (§14.6) | Must | P1 | 5 (re-check), 13 (UI) | in progress (checked at every total, before paying, and pieces are set aside at Pay; design in Phase 13) | `src/checkout/totals.ts`, `before-payment.ts`, `start-payment.ts`, `POST /store/carts/:id/pay`, ADRs 0023, 0027 | `totals.spec.ts`: "CT-05: …"; `holds.spec.ts`, `stock-race.spec.ts` |
| CT-06 | Free-shipping progress bar ("Add ₹230 more for free shipping"). (§14.6) | Should | P1 | 5, 13 (UI) | in progress (amount and “unlocked” served; the bar in Phase 13) | `src/shipping/options.ts`, `GET /store/carts/:id/delivery` | `options.test.ts`, `delivery.spec.ts`: "CO-05, CT-06: …" |
| CT-07 | Cart is saved across devices for logged-in customers, and on the device for 30 days for guests. (§14.6) | Should | P1 | 13 (UI) | todo | | |
| CT-08 | Gift wrap and message card (paid add-on, never pre-ticked). (§14.6) | Should | P1 | 5, 13 (UI) | in progress (ready, not offered until the owner sets a price; buttons in Phase 13) | `src/checkout/gift-wrap.ts`, `src/modules/checkout`, `/store/carts/:id/gift-wrap`, ADR 0023 | `totals.spec.ts`: "CT-08: …" |
| CO-01 | Single-page, mobile-first checkout in three clear steps: Contact & address → Delivery → Payment. (§14.7) | Must | P1 | 13 (UI) | todo | | |
| CO-02 | Login with an OTP sent on WhatsApp (one-tap fill on Android) or continue as guest. (§14.7) | Must | P1 | 4, 13 (UI) | in progress (login by email works; WhatsApp login built, switched off until Phase 10; designed screens in Phase 13) | `src/auth/`, `src/api/store/auth/`, `src/messaging/`, storefront `src/lib/data/login.ts` | `login.spec.ts`, `messages.spec.ts`; browser: `apps/storefront/e2e/cart-links.spec.ts` |
| CO-03 | Address: pincode first, which auto-fills city and state. (§14.7) | Must | P1 | 4, 13 (UI) | in progress (works; design in Phase 13) | `packages/shared/src/address.ts`, `src/pincodes/`, storefront `address-fields` | `addresses.spec.ts`, `address.test.ts`; by hand in a browser |
| CO-04 | Validation: 10-digit Indian mobile, 6-digit serviceable pincode, required fields. (§14.7) | Must | P1 | 4, 13 (UI) | in progress (checked on both sides; "serviceable" in Phase 9) | `packages/shared/src/address.ts`, `checkSavedAddress` and `checkCartAddresses` in `src/api/_middlewares.ts` | `addresses.spec.ts`: "refuse mistakes…", `address.test.ts` |
| CO-05 | Delivery options with dates and costs: Standard (3–7 days) and Same-day / next-day in Delhi NCR (eligible … (§14.7) | Must | P1 | 5, 13 (UI) | in progress (options, fees, dates and rules work; design in Phase 13; Shiprocket’s real times in Phase 9) | `src/shipping/`, `src/modules/delivery/`, `src/workflows/hooks/shipping-rules.ts`, ADR 0020 | `delivery.spec.ts`, `dates.test.ts`, `options.test.ts` |
| CO-06 | Payment through Razorpay: UPI (app buttons on mobile, QR code on desktop), cards, netbanking, wallets, and … (§14.7) | Must | P1 | 6, 13 (UI) | in progress (Razorpay orders, status and signature work; starting to pay in 6.4, confirming in 6.5, the page in Phase 13) | `src/lib/razorpay/`, `src/modules/razorpay/`, `src/checkout/attempts.ts`, `razorpay-callback.ts`, ADR 0025 | `razorpay.test.ts`, `razorpay.spec.ts` |
| CO-07 | COD rules set from admin: maximum order value (for example ₹5,000), blocked pincodes, blocked numbers with … (§14.7) | Must | P1 | 5, 13 (UI) | in progress (rules, blocks and reasons work; applied when a cash order is placed, Phase 6; design in Phase 13) | `src/checkout/rules.ts`, `facts.ts`, `cod-blocks.ts`, `GET /store/carts/:id/checkout-rules`, admin page COD blocks, ADR 0021 | `rules.test.ts`, `checkout-rules.spec.ts` |
| CO-08 | Full price breakdown before paying: items, discount, shipping, COD fee, total. (§14.7) | Must | P1 | 5, 13 (UI) | in progress (works; the COD fee shows with the choice of payment in Phases 6 and 13) | `src/checkout/totals.ts`, `price-order.ts`, `GET /store/carts/:id/totals`, ADR 0023, `docs/pricing.md` | `price-order.test.ts`, `totals.spec.ts`: "CO-08, CT-04: …" |
| CO-09 | Terms acceptance with policy links, and a separate, unticked marketing-consent checkbox. (§14.7) | Must | P1 | 4 (consent API), 13 (UI) | in progress (marketing consent API; a guest confirms by an emailed link on `/offers`; boxes and terms in Phase 13) | `src/api/store/carts/[id]/consent/`, `src/api/store/consent/email/`, `src/privacy/marketing-link.ts`, storefront `src/modules/offers/` | `privacy.spec.ts`: "marketing box at checkout", "offers by email without an account"; `review-privacy.spec.ts` P2, P3; `apps/storefront/e2e/offers.spec.ts` |
| CO-10 | Payment failure: order stays "Pending payment" with Retry and Change method. (§14.7) | Must | P1 | 6, 13 (UI) | in progress (API: retry, reminder and closing work; change to cash in 6.8; page in Phase 13) | `src/checkout/start-payment.ts`, `expire-holds.ts`, `pay-reminder.ts`, `open-pay-link.ts`, storefront `/pay`, ADR 0027, 0028 | `holds.spec.ts`: "CO-10 …"; `confirm.spec.ts`: "T12 …"; `late-payments.spec.ts`: "T10 …" |
| CO-11 | Orders are confirmed only after Razorpay's signed webhook. (§14.7) | Must | P1 | 6, 13 (UI) | in progress (works through the API; Razorpay's window in Phase 13) | `src/checkout/confirm-payment.ts`, `finish-order.ts`, `make-order.ts`, ADR 0028 | `confirm.spec.ts`, `webhooks.spec.ts` |
| CO-12 | Checkout page loads in under 2 seconds on 4G. (§14.7) | Must | P1 | 13 (UI) | todo | | |
| CO-13 | Prepaid incentive message ("Save ₹50 with UPI"). (§14.7) | Should | P1 | 5, 13 (UI) | in progress (API; message on the page in 13) | `src/offers/rules.ts` `onlineSaving` | `src/offers/__tests__/rules.test.ts`, `offers.spec.ts` |
| CO-14 | One-click checkout with saved addresses across stores and COD risk scoring (Razorpay Magic Checkout, … (§14.7) | Could | P2 | 13 (UI), 16 | todo | | |
| CO-15 | The server recalculates every amount (prices, discounts, tax, shipping, COD fee) before creating the payment, … (§14.7) | Must | P1 | 5, 13 (UI) | in progress (rest designed in ADR 0024; total checked before a payment starts; the Razorpay order uses it from Phase 6) | `src/checkout/totals.ts`, `price-order.ts`, `GET /store/carts/:id/totals`, ADR 0023, `docs/pricing.md`, `checkTotalBeforePayment` | `totals.spec.ts`: "CO-15: …" |
| CO-16 | Orders above ₹2 lakh ask for the buyer's PAN, or Form 97 if they have none (Rule 159, Income-tax Rules 2026). (§14.7) | Must | P1 | 5, 13 (UI) | in progress (PAN works and payment waits for it; Form 97 by staff until the CA answers Q16; field at checkout in Phase 13) | `src/checkout/rules.ts`, `facts.ts`, `tax-identity.ts`, `POST /store/carts/:id/tax-identity`, ADR 0021, `docs/secret-keys.md` | `tax-identity.test.ts`, `checkout-rules.spec.ts`: "T13: above ₹2 lakh …" |
| OP-01 | Thank-you page: order number, items, payment status, expected delivery date, "Track order", "Continue … (§14.8) | Must | P1 | 13 | todo | | |
| OP-02 | Confirmation on WhatsApp and email within 1 minute. (§14.8) | Must | P1 | 10 | todo | | |
| OP-03 | GST invoice PDF created automatically, attached to the email and downloadable from the account. (§14.8) | Must | P1 | 8 | todo | | |
| OP-04 | Customer can cancel before dispatch from the account. (§14.8) | Must | P1 | 6 | todo (design: ADR 0024) | | |
| OP-05 | COD verification: a WhatsApp message with "Confirm / Cancel" buttons. (§14.8) | Must | P1 | 6, 10 (buttons) | todo (design: ADR 0024) | | |
| AC-01 | Login or sign-up with an OTP sent on WhatsApp (SMS fallback later, if needed). (§14.9) | Must | P1 | 4 | in progress (login by email works; WhatsApp login built, switched off until Phase 10; designed screens in Phase 13) | `src/auth/`, `src/api/store/auth/`, `src/messaging/`, storefront `src/lib/data/login.ts` | `login.spec.ts`, `messages.spec.ts`, `review-login.spec.ts` L1–L7; browser: `apps/storefront/e2e/account.spec.ts` |
| AC-02 | My orders: list, status, details, invoice download, track, reorder. (§14.9) | Must | P1 | 13 | todo | | |
| AC-03 | Saved addresses, and return / exchange requests with status (wishlist added in P2). (§14.9) | Must | P1 | 13 | todo | | |
| AC-04 | Profile and message preferences (opt out of WhatsApp, SMS or email marketing at any time). (§14.9) | Must | P1 | 4 | in progress (API done; screen in Phase 13) | `src/api/store/customers/me/preferences/`, `src/modules/privacy/` | `privacy.spec.ts`: "message preferences" |
| AC-05 | "Delete my account and data" request (privacy law requirement, section 20). (§14.9) | Must | P1 | 4 | in progress (API and deletion done; screen in Phase 13, invoices in Phase 8) | `src/privacy/`, `src/api/store/customers/me/delete-request/`, ADR 0017 | `privacy.spec.ts`: "T25: …"; `review-privacy.spec.ts` P1, P4–P7 |
| AC-06 | Google sign-in. (§14.9) | Could | P2 | 16 | todo | | |
| AC-07 | Loyalty points and referral code. (§14.9) | Could | P2 | 16 | todo | | |
| TR-01 | Public "Track order" page: order number + phone number shows a visual timeline. (§14.10) | Must | P1 | 4 (token), 13 (UI) | in progress (API done: status with order number + phone, details after a code; page in Phase 13, invoice in Phase 8) | `src/api/store/orders/`, `src/orders/`, `src/auth/order-access.ts` | `order-access.spec.ts`, `review-login.spec.ts` L3 |
| TR-02 | Live courier events from Shiprocket: courier name, tracking (AWB) number, each scan, expected delivery date. (§14.10) | Must | P1 | 9, 13 (UI) | todo | | |
| TR-03 | Failed-delivery (NDR) handling: customer gets a WhatsApp message with options to reattempt tomorrow, change … (§14.10) | Must | P1 | 9, 13 (UI) | todo | | |
| RX-01 | Request from My account or the Track page within the policy window (7 days from delivery). (§14.11) | Must | P1 | 7 | todo | | |
| RX-02 | Select item(s) and a reason (damaged, wrong item, quality issue, didn't like it). (§14.11) | Must | P1 | 7 | todo | | |
| RX-03 | Choose the outcome allowed by policy: exchange (same or another item), store credit, or refund. (§14.11) | Must | P1 | 7 | todo | | |
| RX-04 | Admin approves or rejects with a reason. (§14.11) | Must | P1 | 7 | todo | | |
| RX-05 | Refund to the original payment method for prepaid orders. (§14.11) | Must | P1 | 7 | todo | | |
| RX-06 | Every returned piece is checked against its packing record (tag number, weight, photos) before any refund or … (§14.11) | Must | P1 | 7 | todo | | |
| RV-01 | Automatic review request 3 days after delivery (WhatsApp and email) with a one-tap link. (§14.12) | Should | P2 | 16 | todo | | |
| RV-02 | Star rating, text, up to 5 photos. (§14.12) | Should | P2 | 16 | todo | | |
| WL-01 | Wishlist available to guests on the device; saved to the account after login. (§14.12) | Should | P2 | 16 | todo | | |
| OF-01 | Coupon types: % off, flat ₹ off, free shipping, buy X get Y, first order, prepaid only, category-specific, … (§14.12) | Must | P1 | 5 | done + tested | `src/offers`, admin page Coupons, ADR 0022 | `offers.spec.ts`: "OF-01: …" (4 tests), `rules.test.ts` |
| OF-02 | Scheduled sale prices with start and end times, without a code. (§14.12) | Must | P1 | 5 | done + tested (price lists; MRP warning, prior price) | `src/jobs/scheduled-sales.ts`, `widgets/sale-mrp-warning.tsx` | `prices.spec.ts`: "notices a scheduled sale starting and ending", "warns about a sale" |
| OF-03 | Countdown timers only when the sale really ends at that time. (§14.12) | Must | P1 | 5 | in progress (the API gives an end only if it is real; the countdown itself in 13) | `showCoupon`, `changeCoupon`, `src/catalogue/detail.ts` | `offers.spec.ts`: "OF-03: a sale price says when it ends", "AD-08: … can't move an end to later" |
| RV-03 | Small reward (for example a ₹50 coupon) for a review with photos, whatever the rating. (§14.12) | Could | P2 | 16 | todo | | |
| OF-04 | Referral: "Give ₹100, get ₹100". (§14.12) | Could | P2 | 16 | todo | | |
| CP-01 | About us: story, family, years in business, real store photos. (§14.13) | Must | P1 | 13 | todo | | |
| CP-02 | Contact: form, WhatsApp, phone, email, store address with Google Map, hours. (§14.13) | Must | P1 | 13 | content ready (Phase 0) | `content/policies/contact.md` | see Phase 0 table |
| CP-03 | FAQs: shipping, COD, what "gram gold", "micro-polish" and "anti-tarnish" mean, plating care, sizes, exchange. (§14.13) | Must | P1 | 13 | todo | | |
| CP-04 | All policy pages from section 21, plus grievance officer details. (§14.13) | Must | P1 | 13 | in progress (published on the coming-soon site, Phase 2A; storefront pages in Phase 13) | `content/policies/*.md`, `apps/coming-soon/` | `apps/coming-soon/src/__tests__/{markdown,build}.test.ts` |
| CP-05 | Watch & Shop page: all product videos, filterable by category, each linked to its product. (§14.13) | Must | P1 | 13 | todo | | |
| CP-06 | Size guides: bangle, ring, necklace length (Appendix D). (§14.13) | Must | P1 | 13 | content ready (Phase 0) | `size_options` rules in checker | see Phase 0 table |
| CP-07 | Jewellery care guide. (§14.13) | Should | P1 | 13 | todo | | |
| CP-08 | Blog and style guides (bridal looks, festive edits) for Google traffic. (§14.13) | Could | P2 | 16 | todo | | |
| AD-01 | Products: add and edit with every attribute (Appendix D), multiple photos, video link, auto-generated code, … (§17) | Must | P1 | 3 | done + tested | `src/admin/widgets/product-jewellery.tsx`, `routes/catalogue-import`, `src/catalogue/import/*` | `import.spec.ts`, `admin-catalogue.spec.ts`, `import-parts.test.ts`, `details-form.test.ts`, `image-clean.test.ts`; "never puts back stock that was sold", "starts only one of two imports" |
| AD-02 | Stock: quantity per variant, live reservations visible, low-stock alert threshold, stock change history. (§17) | Must | P1 | 3 (stock data), 11.2, 11.4 | in progress (stock per size, reserved pieces respected; stock change history in 11.2, low-stock alert in 11.4) | `src/catalogue/listing.ts`, `src/catalogue/import/compare.ts`, Medusa Inventory in admin | `listing.spec.ts`: "says “Only N left”"; `import.spec.ts`: "never puts back stock that was sold" |
| AD-03 | Orders: list with filters (status, payment method, date, pincode), order detail, only the status moves … (§17) | Must | P1 | 6 (status layer) | todo | | |
| AD-04 | Shipping: push orders to Shiprocket, choose a courier (cheapest or fastest), bulk-print labels and manifest, … (§17) | Must | P1 | 9 | todo | | |
| AD-05 | GST invoices and credit notes: sequential numbering per financial year with no gaps, GSTIN, HSN code, place … (§17) | Must | P1 | 8 | in progress (tax per line, CGST + SGST or IGST, HSN code; invoices in Phase 8) | `src/tax/gst.ts`, `src/modules/gst/`, ADR 0019 | `gst.test.ts`, `gst.spec.ts` |
| AD-06 | Returns: request queue, approve or reject with a reason, reverse pickup, QC (AD-20), then refund, replacement … (§17) | Must | P1 | 7 | todo | | |
| AD-07 | Customers: list, order history, total spent, tags (VIP, RTO risk, reseller), notes, block COD for a customer. (§17) | Must | P1 | 11 | todo | | |
| AD-08 | Coupons and sales: every type in OF-01 and OF-02, with usage reports. (§17) | Must | P1 | 5 | in progress (coupons with number of uses; reports in 11) | `routes/coupons`, `/admin/coupons` | `offers.spec.ts`: "AD-08: staff add coupons" |
| AD-09 | Store content: a simple page with fixed slots for hero slides, announcement bar, home-section order and menu … (§17) | Must | P1 | 11 | todo | | |
| AD-10 | Reports: daily and weekly sales; orders by status; prepaid vs COD; RTO %; top products and categories; low … (§17) | Must | P1 | 11 | todo | | |
| AD-11 | Staff roles and two-factor login. (§17) | Must | P1 | 11 | todo | | |
| AD-12 | On the phone: admin and staff screens work in a phone browser. (§17) | Must | P1 | 10 (alerts), 11 | in progress (Telegram alert client, Phase 2A; the alert events come in Phase 10) | `apps/backend/src/lib/telegram.ts` | `apps/backend/src/lib/__tests__/telegram.test.ts` |
| AD-13 | Settings: shipping zones and rates, COD rules, tax, payment methods, email and WhatsApp templates. (§17) | Must | P1 | 5 | in progress (shipping, COD, payment, returns, checks, catalogue and GST values, delivery times and holidays; templates in Phase 10) | `src/settings/`, `src/modules/shop-settings/`, admin page Shop settings, ADR 0018 | `settings.spec.ts`, `settings.test.ts`, `decisions.test.ts` (every value of decisions Part 3), `settings-form.test.ts` |
| AD-15 | Audit log: every admin action, recording who, what, the old and new values, the time and the IP address. (§17) | Must | P1 | 11 | todo | | |
| AD-16 | Refund approvals: request, then approve, with the two-person rule and the limit from section 11. (§17) | Must | P1 | 7, 11 (screens) | todo | | |
| AD-17 | Review queue: some orders are held before packing for a manual check. (§17) | Must | P1 | 6 (lean hold), 11 (screens) | in progress (hold, alert, block on packing and release work; screens in Phase 11) | `src/orders/order-ops.ts`, `src/api/admin/order-ops/`, `src/checkout/signals.ts`, ADR 0021, 0028 | `order-ops.spec.ts`, `confirm.spec.ts`, `checkout-rules.spec.ts`: "AD-17: …" |
| AD-18 | Exceptions dashboard: reconciliation mismatches, failed jobs and webhooks, orders stuck in a status, failed … (§17) | Must | P1 | 11 (screens) | in progress (list of payment webhooks with the failed ones, API only) | `src/api/admin/payment-events/route.ts` | `webhooks.spec.ts`: "staff can read the log …" |
| AD-19 | Packing screen: open the order, enter the tag number for each piece, the weight and photos (video above … (§17) | Must | P1 | 7, 11 (screens) | todo | | |
| AD-20 | Returns QC screen: check the tag number, weight and condition photos, and record the result. (§17) | Must | P1 | 7 (APIs), 11 (screens) | todo | | |
| AD-21 | "Sold in store" screen: type or scan the product code, enter the quantity, done in 10 seconds on a phone at … (§17) | Must | P1 | 6 (API), 11 (screens) | todo (design: ADR 0024) | | |
| AD-22 | Switches: turn COD off, pause checkout with a message, hide a payment method, or (P2) switch to the backup … (§17) | Must | P1 | 5 (settings), 11 (screens) | in progress (rest designed in ADR 0024; pausing checkout, online payment and COD work on the server; hidden methods go to Razorpay's window, which 13.3 opens) | `src/settings/index.ts`, `refuseWhilePaymentIsOff` in `src/api/_middlewares.ts`, admin page Shop settings | `settings.spec.ts`: "AD-22: the switches stop payments on the server" |
| AD-14 | In-store POS linked to the same stock. (§17) | Could | P3 | 17 | todo | | |
| AD-23 | Metal-rate pricing panel, only if real gold or silver is added (section 13). (§17) | Could | P3 | 17 | todo | | |

## Tests T01–T42 (PRD §22)

| ID | Short description | Priority | PRD phase | Build phase | Status | Implementation | Tests |
|---|---|---|---|---|---|---|---|
| T01 | Search "0142" → Opens product SJ-NS-0142 directly | Launch gate | P1 | Task 3.6 (API); again in 13.2 (UI), 14 | in progress (passes in the API; UI in 13.2) | `GET /store/search` | `search.spec.ts`: "T01: a product code opens the product" |
| T02 | Search "kde" and "mojonight" → Shows kadas and moissanite products | Launch gate | P1 | Task 3.6; again in 13.2, 14 | in progress (passes in the API; UI in 13.2) | `GET /store/search` | `search.spec.ts`: "T02: Hinglish words and common misspellings" |
| T03 | Apply 3 filters on mobile, then remove one chip → Results update correctly; the count matches | Launch gate | P1 | Task 3.5 (API facets); again in 13.2, 14 | in progress (filters and counts pass in the API; UI in 13.2) | `GET /store/catalog/products` | `listing.spec.ts`: "every filter", "counts what each filter value would show" |
| T04 | Open a product from page 2, press back → Returns to the same position in the list | Launch gate | P1 | Task 13.2; again in 14 | todo | | |
| T05 | Pincode check: Delhi NCR, another state, unserviceable → Correct date; same-day shown only in NCR; a clear "not deliverable" message | Launch gate | P1 | Task 5.3 (rules), 9.1 (real); again in 13.2, 14 | in progress (rules pass at API level; real courier data in 9.1, pages in 13.2) | `src/shipping/`, `GET /store/pincode/:pin` | `delivery.spec.ts`: "same-day only for listed pincodes …", "estimates with a typed pincode …"; `addresses.spec.ts`: "GET /store/pincode/:pin" |
| T06 | Tap the product video on 4G → Plays within 3 seconds; the page was fast before the tap | Launch gate | P1 | Task 13.2; again in 13.4, 14 | todo | | |
| T07 | 50 checkouts fired at the same moment for the last unit → Exactly one order; the other 49 see "sold out" before paying | Launch gate | P1 | Task 6.4; again in 14 (chaos) | done + tested (Task 6.4; again in 14) | `src/checkout/stock.ts`, `start-payment.ts`, trigger `reservation_within_stock` | `stock-race.spec.ts`: "T07 …" |
| T08 | Apply an expired, a valid, and a below-minimum coupon → The correct message for each; totals correct | Launch gate | P1 | Task 5.5; again in 13.3, 14 | in progress (passes at API level; on the pages in 13.3) | `src/offers/rules.ts` | `offers.spec.ts`: "T08: a valid coupon lowers the total" |
| T09 | Guest checkout with UPI (test success) → Order confirmed, stock reduced, invoice created, WhatsApp + email within 1 … | Launch gate | P1 | Task 6.5 (API), 10.1 (messages); again in 13.3, 14 | in progress (API: order, stock, invoice number and email; WhatsApp in 10.1, invoice in 8.1) | `src/checkout/finish-order.ts`, `src/orders/books.ts` | `confirm.spec.ts`: "T09 …" |
| T10 | UPI payment failure, then retry with card → One order, one payment; no duplicate | Launch gate | P1 | Task 6.6; again in 13.3, 14 | in progress (proven through the API; in the browser in 13.3) | `src/checkout/confirm-payment.ts` | `late-payments.spec.ts`: "T10 …" |
| T11 | Close the browser during payment; the payment succeeds → The webhook confirms the order anyway; customer notified | Launch gate | P1 | Task 6.5; again in 14 | in progress (proven with a signed webhook alone; a real one in 6.9 or 2B.2) | `src/checkout/process-event.ts`, `confirm-payment.ts` | `confirm.spec.ts`: "T11 …" |
| T12 | Unpaid order left alone → Stock released at 15 minutes; reminder only if still in stock; order closed at … | Launch gate | P1 | Task 6.4, 6.5; again in 13.3, 14 | in progress (proven through the API: 15 minutes, reminder, 60 minutes; again in 13.3) | `src/checkout/expire-holds.ts`, `pay-reminder.ts`, `src/jobs/checkout-timers.ts` | `holds.spec.ts` and `confirm.spec.ts`: "T12 …" |
| T13 | COD order above the COD limit, and an order above ₹2 lakh → COD hidden with an explanation; PAN asked above ₹2 lakh | Launch gate | P1 | Task 5.4; again in 13.3, 14 | in progress (passes at API level; on the pages in 13.3) | `src/checkout/rules.ts`, `facts.ts`, `tax-identity.ts` | `rules.test.ts`, `checkout-rules.spec.ts`: "T13: …" |
| T14 | COD order: customer taps Cancel on WhatsApp → Order cancelled, stock released, admin sees the reason | Launch gate | P1 | Task 6.8 (API), 10.2 (buttons); again in 14 | todo (design: ADR 0024) | | |
| T15 | Order to Delhi and to Maharashtra → Invoice shows CGST + SGST for Delhi and IGST for Maharashtra | Launch gate | P1 | Task 5.2 (tax), 8.1 (invoice); again in 14 | in progress (tax on carts and orders passes; the invoice in 8.1) | `src/tax/gst.ts`, `src/modules/gst/` | `gst.test.ts` and `gst.spec.ts`: "T15: …" |
| T16 | Order sent to Shiprocket, label printed, courier scan → Status changes to Shipped automatically; tracking page and WhatsApp updated | Launch gate | P1 | Task 9.3; again in 14 | todo | | |
| T17 | Failed delivery (NDR) → Customer gets reattempt options; admin sees it in the daily list | Launch gate | P1 | Task 9.3, 10.2; again in 14 | todo | | |
| T18 | Return request on day 6 and on day 8 → Allowed on day 6; not offered on day 8 | Launch gate | P1 | Task 7.4; again in 13.3, 14 | todo | | |
| T19 | Return with a wrong tag number or a weight outside tolerance → QC fails; no refund; the piece is sent back with photos | Launch gate | P1 | Task 7.4; again in 11.3, 14 | todo | | |
| T20 | Customer cancels a prepaid order before dispatch → Automatic full refund; stock restored; ledger and credit note correct | Launch gate | P1 | Task 6.8, 7.2; again in 14 | todo | | |
| T21 | Request an OTP 4 times in 5 minutes → The fourth request is blocked with a wait message | Launch gate | P1 | Task 4.2; again in 13.3, 14 | in progress (passes at API level; again later) | `src/auth/codes.ts`, `src/modules/logins/` | `login.spec.ts`: "T21: …" |
| T22 | A packer opens settings, exports customers, or calls an admin API directly → Denied, and logged in the audit log | Launch gate | P1 | Task 11.1; again in 14 | todo | | |
| T23 | (P2) Review submitted by a non-buyer → Not allowed; buyer reviews show "Verified buyer" | P2 gate | P2 | Task 16.1; again in — | todo | | |
| T24 | Counter sale entered on the phone screen → Online stock drops at once; entry is in the audit log | Launch gate | P1 | Task 6.8 (API), 11.3 (screen); again in 14 | todo | | |
| T25 | "Delete my data" request → Personal data erased; invoices kept as tax law requires; confirmation sent | Launch gate | P1 | Task 4.5; again in 8.3, 14 | in progress (passes at API level; again with invoices in 8.3, and in 14) | `src/privacy/erase.ts` | `privacy.spec.ts`: "T25: …" (searches every table); `review-privacy.spec.ts` |
| T26 | Old product URL after renaming → Redirects (301) to the new URL | Launch gate | P1 | Task 3.2 (API); again in 13.4, 14 | in progress (passes in the API; the 301 itself in 13.4) | `src/modules/redirects`, `GET /store/redirects/resolve` | `jewellery.spec.ts`: T26 for products and categories; `admin-catalogue.spec.ts` |
| T27 | GA4 purchase event for a test order → Fires once with the correct value and items | Launch gate | P1 | Task 13.4; again in 14 | todo | | |
| T28 | Restore a production backup onto a fresh VPS, timed → Store works; data within 5 minutes of the failure point; time under 4 hours … | Launch gate | P1 | Task 2B.5; again in 14, monthly × 3, then quarterly | todo | | |
| T29 | The same webhook sent 3 times → One order, one ledger row, one message | Launch gate | P1 | Task 6.3; again in 14 (chaos) | in progress (proven through the API; chaos test in 14) | `src/checkout/payment-events.ts`, `confirm-payment.ts` | `webhooks.spec.ts` and `confirm.spec.ts`: "T29 …" |
| T30 | Customer pays twice for one checkout (two tabs) → One order; the second payment refunded automatically; customer told | Launch gate | P1 | Task 6.6 (+7.2 executes); again in 14 | in progress (one order, refund request, alert and message; Task 7.2 sends the refund) | `src/checkout/confirm-payment.ts`, `gateway-payments.ts`, `tell.ts` | `late-payments.spec.ts`: "T30 …" |
| T31 | Server stopped after payment, before the order is created → After restart, the webhook retry or the 15-minute check creates the order; … | Launch gate | P1 | Task 6.5, 6.7; again in 14 (chaos) | in progress (proven through the API: a stop at every step, and the 15-minute check without any webhook; chaos test in 14) | `src/checkout/finish-order.ts`, `unfinished.ts`, `src/reconciliation/payments.ts` | `confirm.spec.ts`: "T31 …"; `reconciliation.spec.ts` |
| T32 | Payment arrives after the reservation expired and the piece sold → Automatic full refund and an apology message; no second order | Launch gate | P1 | Task 6.6; again in 14 | in progress (refund request, alert, message and apology coupon; Task 7.2 sends the refund) | `src/checkout/finish-order.ts`, `src/offers/apology.ts`, `tell.ts` | `late-payments.spec.ts`: "T32 …" |
| T33 | Browser sends a lowered price or total → Ignored; the Razorpay order has the correct amount; attempt logged | Launch gate | P1 | Task 5.6, 6.5; again in 14 | in progress (proven through the API; again in 14) | `refusePrices` in `src/api/_middlewares.ts`, `src/lib/razorpay/verdict.ts`, `src/modules/razorpay/service.ts` | `totals.spec.ts`, `razorpay.spec.ts` and `confirm.spec.ts`: "T33 …" |
| T34 | Customer A changes the ID in the URL to open customer B's order, invoice or … → "Not found"; attempt logged | Launch gate | P1 | Task 4.3; again in 12.1, 14 | in progress (passes at API level for orders, carts, payments and addresses; invoices and reviews when they exist) | `src/api/_guards/` | `ownership.spec.ts`: "T34: …"; `review-cart.spec.ts`; `apps/storefront/e2e/cart-links.spec.ts` |
| T35 | A single-use coupon used from two tabs at once → Exactly one succeeds | Launch gate | P1 | Task 5.5; again in 14 | in progress (passes at API level; again in 14) | `holdCoupon` | `offers.spec.ts`: "T35: one single-use coupon" |
| T36 | Refund double-clicked, retried after a timeout, and an over-refund attempted → Exactly one refund; the over-refund is rejected by the database | Launch gate | P1 | Task 7.2; again in 14 (chaos) | todo | | |
| T37 | OTP requested 50 times from one IP for different numbers → Blocked; Turnstile challenge; alert sent | Launch gate | P1 | Task 4.2; again in 14 | in progress (passes at API level; again later) | `src/auth/codes.ts`, `src/lib/turnstile.ts` | `login.spec.ts`: "T37: …" (2) |
| T38 | Admin or staging opened without a Cloudflare Access login → Blocked before reaching the server | Launch gate | P1 | Task 2B.3; again in 14 | todo | | |
| T39 | Refund and shipping webhooks arrive out of order → Final status correct; no invalid status move | Launch gate | P1 | Task 6.3, 7.2, 9.3; again in 14 | in progress (payment events in any order give the same result; refunds: 7.2, shipping: 9.3) | `src/checkout/process-event.ts` | `webhooks.spec.ts`: "T39: …" |
| T40 | k6 load test: 100 shoppers at once with 10 orders a minute, then raised to 3–5× → At 100: errors under 1%, checkout p95 under 1.5 s. | Launch gate | P1 | Task 14.2; again in Before every festive sale | todo | | |
| T41 | Payment-outage drill: switch hides online payment (AD-22) → A clear message; COD within limits still works; switching back restores payment | Launch gate | P1 | Task 5.1, 11.3; again in 14, 16.4 | in progress (rest designed in ADR 0024; the switch stops online payment on the server and comes back; COD during an outage can only be tried when cash orders exist, Phase 6) | `refuseWhilePaymentIsOff` in `src/api/_middlewares.ts` | `settings.spec.ts`: "AD-22: the switches …"; `totals.spec.ts`: "delivery, switches and COD rules …" |
| T42 | Counter sale entered while an online customer pays for the last unit → Only one sale succeeds; the other side sees "sold out" or is refunded … | Launch gate | P1 | Task 6.4, 6.8; again in 14 | in progress (the race is proven; route in 6.8, late payment in 6.6) | `src/checkout/counter-sale.ts`, `stock.ts` | `stock-race.spec.ts`: "T42 …" |

## Phase 0 · Groundwork (PRD milestone M1)

Phase 0 builds no store code. It produces the decisions, rules, text and data that later phases turn into code.

| ID / section | What | Files | Tests | Status |
|---|---|---|---|---|
| §28 decisions 1–24 | Business decisions and setting defaults | `docs/decisions.md`, `docs/Shiva-Jewel-Decisions.pdf` | n/a (document) | content ready: agreed 21 Dec 2026; partner signature pending |
| §2 "What we still need" | Owner inputs | `docs/decisions.md` Part 4 | n/a | **partial**: Q6, Q7, Q9, Q10 blank |
| CP-04 | Policy pages from §21 + grievance officer | `content/policies/*.md` | n/a (legal text; lawyer review) | content ready (DRAFT). Pages are built in Phase 13 |
| CP-02 | Contact page text (Legal Metrology consumer care) | `content/policies/contact.md` | n/a | content ready (DRAFT, placeholders) |
| §20 / §21 | Legal + store policies (DPDP notice, E-Commerce Rules, returns, COD) | `content/policies/*.md` | n/a | content ready; LAWYER: points open |
| §14.14 | WhatsApp templates (OTP + utility + P2 marketing) | `docs/whatsapp-templates.md` | n/a | content ready; submit to Meta when the WhatsApp account is verified (Phase 10 sends them) |
| Appendix D | Product data sheet columns and rules | `catalogue/README.md`, `catalogue/product-template.csv` | `catalogue/tools/test_validate_catalogue.py` | content ready; server import = AD-01 in Phase 3 |
| PD-01 | 5–8 photos per product (data rule) | `catalogue/README.md` §5, checker | `test_image_names_must_follow_code`, `test_image_file_must_exist` | content ready (warns under 5 photos); gallery UI in Phase 13 |
| PD-02 | Product video (data rule) | checker | `test_video_must_be_youtube` | content ready; player in Phase 13 |
| PD-06 | Specification fields (finish, base metal, stones, weight, dimensions, closure) | template columns, checker | `test_weight_not_finite`, `test_unknown_filter_value`, `test_valid_rows_pass` | content ready; spec table in Phase 13 |
| PD-07 | Honest disclosure, no real-metal claims | `catalogue/README.md` §4, checker, `CLAUDE.md` rule 19 | `test_banned_real_metal_words`, `test_bare_gold_is_a_warning`, `test_gold_plated_is_fine`, `test_real_metal_blocked` | content ready; the server-side check and the disclosure line on the page come in Phases 3 and 13 |
| CP-06 | Size guide data (bangle sizes) | `size_options` rules | `test_stock_must_cover_every_size`, `test_stock_duplicate_size` | partial: size list only; size-guide page in Phase 13 |
| §21 returns (earrings, made-to-order) | Non-returnable flags | checker | `test_earrings_never_returnable`, `test_made_to_order_never_returnable` | content ready; enforced in returns logic, Phase 7 |

### Outside-the-code items for M1 (owner)
| Item | Status (owner-reported unless noted) |
|---|---|
| Accounts in business name, Bitwarden, 2FA | Owner says done; not verifiable by Claude |
| Razorpay / Shiprocket / Meta applications | Owner says submitted; Razorpay may wait for the Phase 2A site |
| Lawyer booked | Done (owner) |
| Reviewer shortlisted | Done (owner) |
| CA confirmation (GSTIN, HSN 7117, 3%) | **Deferred** by owner; needed before Phase 8 |
| Domain on Cloudflare | **Deferred** by owner (decision 4); only a nameserver change |
| First 20 real products | **Replaced by 20 dummy products** (codes 9001–9020) by owner choice |

## Phase 1 · Repository and local foundation

Phase 1 builds no PRD requirement ID. It builds the base that every later ID stands on (PRD §7, §8, §19).

| Item | Task | Files | Proof | Status |
|---|---|---|---|---|
| Repo skeleton, PRD text copies, this trace, ADR folder | 1.1 | `docs/prd/`, `docs/tools/check_trace.py`, `docs/adr/` | `docs/tools/test_check_trace.py` (17 tests) | done + tested |
| Monorepo, pinned versions, strict TypeScript, ESLint/Prettier, `pnpm check` | 1.2 | `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `apps/*`, `packages/shared`, ADR 0002 | `pnpm check` (6/6 green), `pnpm build` (both apps), both run in CI on every push and pull request | done + tested |
| Medusa config: Postgres/Redis from env, Redis event bus, workflow engine, locking, caching, worker mode, R2/local files | 1.2 | `apps/backend/medusa-config.ts`, `apps/backend/src/lib/env.ts`, `apps/backend/src/lib/storage-check.ts` (passed on real R2, 22 Dec 2026, ADR 0012) | backend started against local Postgres 17 and Redis 7.4; `apps/backend/src/lib/__tests__/env.test.ts` (incl. `secretEnv`: weak secrets refused in production) | done + tested |
| Idempotent base seed: India region, INR, tax-inclusive, placeholder 3% GST, "Website" channel, "Najafgarh store" | 1.2 | `apps/backend/src/scripts/seed-base.ts` | `apps/backend/integration-tests/http/seed-base.spec.ts` (idempotent; store API returns India/INR; no payment provider; location linked to manual fulfilment) | done + tested |
| Docker dev environment and `pnpm dev:*` scripts | 1.3 | `docker-compose.dev.yml`, `docker/`, `scripts/dev.mjs`, `.env.example`, ADR 0005 | clean-copy run, screenshots in `docs/evidence/task-1.3/`; `apps/storefront/e2e/smoke.spec.ts`; `packages/shared/src/__tests__/backend-url.test.ts` | done + tested |
| Test foundation: Vitest, Medusa integration runner, concurrency helper, msw, Playwright; ADR 0004 | 1.4 | `apps/backend/vitest.config.mts`, `jest.config.js`, `tests/helpers/`, `apps/storefront/playwright.config.ts` | `tests/helpers/concurrency.test.ts`, `tests/concurrency-demo.int.test.ts`, `tests/helpers/msw.test.ts`, `e2e/smoke.spec.ts` | done + tested |
| Money: paise, ₹ format, GST from inclusive prices, Medusa converters; ADR 0003 (CLAUDE.md rule 1) | 1.4 | `apps/backend/src/lib/money.ts` | `apps/backend/src/lib/__tests__/money.test.ts` (100% coverage, enforced) | done + tested |
| CI, dependency audit gate, secret scan, Dependabot, PR template, CODEOWNERS, branch protection guide | 1.5 | `.github/`, `scripts/audit-check.mjs`, `audit-allowlist.json`, `docs/github-setup.md` | `scripts/audit-check.test.mjs`; `scripts/check-pins.test.mjs` (CI, Docker and `.nvmrc` versions agree); actionlint; CI green on pull request #1 | done + tested (branch protection deferred by owner) |

## Phase 2A · Cloudflare, coming-soon site, email, tunnel, monitoring

Builds parts of GL-05, CP-04 and AD-12 (rows above) and the base for PRD §9, §12, §19 and §20. Set-up guide for
the owner: `infra/cloudflare/README-2A.md`. Decisions: `docs/decisions.md` Part 0 item 6, ADR 0006.

| Item | Task | Files | Proof | Status |
|---|---|---|---|---|
| Cloudflare account, R2 buckets and least-permission keys, Turnstile, free limits, Pages, domain last | 2A.1 | `infra/cloudflare/README-2A.md` | owner follows the guide (no code) | guide done; owner steps open |
| Coming-soon site from `content/` (footer, policies, grievance, `_headers`, robots, sitemap); live build refuses `[DUMMY]` | 2A.2 | `apps/coming-soon/`, `content/site.json` | 72 tests in `apps/coming-soon/src/__tests__/`; Pages build command tested from a clean copy; screenshots `docs/evidence/task-2a.2/` | done + tested (goes live after Q6, Q7, Q11) |
| Email through SMTP: Mailpit locally, Gmail when configured; `pnpm email:test` | 2A.3 | `apps/backend/src/lib/email.ts`, `src/scripts/send-test-email.ts`, `infra/email/README.md` | `email.test.ts` (22), `email.int.test.ts` (real Mailpit) | done + tested |
| Live-key guard and `APP_ENV` | 2A.4 | `apps/backend/src/lib/live-key-guard.ts`, `medusa-config.ts` | `live-key-guard.test.ts` (18); manual: `rzp_live_` key stops `db:migrate` | done + tested |
| Webhook tunnel: quick tunnel + Caddy `/hooks/*`-only gate, `pnpm tunnel:*`, `/hooks/ping` | 2A.4 | `infra/tunnel/Caddyfile`, `docker-compose.dev.yml` (profile `tunnel`), `scripts/dev.mjs`, `scripts/tunnel-lib.mjs`, `src/api/hooks/ping/route.ts` | `scripts/tunnel-lib.test.mjs`; gate probe of 11 paths on every start; 1 MB body limit (413, checked by hand); `health-and-hooks.spec.ts` | done + tested (public URL not reachable from the build sandbox; owner checks on their computer) |
| Health: `/health` (Medusa), `/health/ready` (DB, Redis, migrations; failure logs scrubbed), storefront `/api/health` | 2A.5 | `src/lib/health.ts`, `src/api/health/ready/route.ts`, `apps/storefront/src/app/api/health/route.ts` | `health.test.ts`, `health-and-hooks.spec.ts` (503 then 200), `e2e/smoke.spec.ts` | done + tested |
| Sentry on backend and storefront, PII scrubbing (phones, emails, PIN codes, tokens, URL credentials, Telegram tokens, IPv4), release = git SHA, off in dev | 2A.5 | `apps/backend/instrumentation.ts`, `src/lib/sentry.ts`, `src/api/middlewares.ts`, `packages/shared/src/{scrub,sentry-config}.ts`, `apps/storefront/src/instrumentation*.ts` | `sentry.test.ts`, `packages/shared` scrub + sentry-config tests (62, 100% coverage) | done + tested (Sentry projects created by the owner, 22 Dec 2026; receiving an error from local dev not yet shown) |
| Telegram owner alerts with levels, per-incident rate limit (expired incidents forgotten), hourly cap; IST times; `pnpm alert:test` | 2A.5 | `src/lib/telegram.ts`, `src/lib/time.ts`, `src/scripts/send-test-alert.ts` | `telegram.test.ts` (12), `time.test.ts` (2), 100% coverage | done + tested (bot created by the owner; test message from the owner's computer still to do) |
| UptimeRobot monitors | 2A.5 | `infra/cloudflare/README-2A.md` part 8 | owner sets up; server monitors after Phase 2B | guide done |

## Phase 4 · Customer identity and privacy

Decisions: `docs/decisions.md` Part 0 item 8 (email codes first, WhatsApp from Phase 10).

| Item | Task | Files | Proof | Status |
|---|---|---|---|---|
| Messages through the queue, sent once, 3 tries, failed list and owner alert (PRD §10 jobs, §14.14) | 4.1 | `src/messaging/`, `src/subscribers/message-send.ts`, `src/jobs/stuck-messages.ts`, ADR 0013 | `messages.spec.ts` (21, real queue, database and Mailpit) | done + tested |
| Message log without text, code or full receiver (PRD §18, §12 logs) | 4.1 | `src/modules/messages/` | `messages.spec.ts`: "the database refuses …", "logs neither the code nor the address" | done + tested |
| WhatsApp behind an interface; test inbox until Phase 10; live shop refuses the test inbox | 4.1 | `src/lib/whatsapp/`, `medusa-config.ts` | `whatsapp.test.ts`; by hand: `APP_ENV=production` stops the start | done + tested |
| Real WhatsApp Cloud API sender, its error names, `POST /hooks/whatsapp` with signature check | 4.1 → 10 | — | — | deferred (owner, 22 Dec 2026): Phase 10, before the launch gate |
| Login codes: limits per receiver, internet address and day, 5 minutes and 5 tries (settings), one use, only hashes saved, Turnstile, one alert per full limit (PRD §12) | 4.2 | `src/auth/codes.ts`, `src/modules/logins/`, `src/lib/turnstile.ts`, ADR 0014 | `login.spec.ts` (42), `auth.test.ts`, `turnstile.test.ts`, `indian-mobile.test.ts`; by hand in a browser with Cloudflare's real test service | done + tested |
| Sessions of 30 days (a setting), log out on one or all devices at once; Medusa's `/auth` closed for customers | 4.2 | `src/auth/session.ts`, `medusa-config.ts` | `login.spec.ts`: "staying logged in", "Medusa's own ways in" | done + tested ("all devices" button: Phase 13) |
| Second way to log in after a code; guest cart comes along | 4.2 | `src/auth/account.ts`, `src/auth/cart.ts` | `login.spec.ts`: "a second way to log in", "the cart" | done + tested (screen: Phase 13) |
| Shop settings with a record of every change; admin page "Login codes" with today's count (rule 13) | 4.2 | `src/settings/`, `src/modules/shop-settings/`, `src/admin/routes/login-codes/` | `login.spec.ts`: "the owner's page" | done + tested |
| Ownership guard on every `/store` route: closed unless listed, same 404 for "not yours" and "unknown", attempts logged, owner alert at 20 an hour (PRD §12, rule 7) | 4.3 | `src/api/_guards/`, `src/lib/security-log.ts`, ADR 0015 | `ownership.spec.ts` (sweep over Medusa's real route list) | done + tested |
| Guest's pass for one order, 30 minutes (a setting), after buying or after a tracking code | 4.3 | `src/auth/order-access.ts`, `src/api/store/carts/[id]/order-access/` | `order-access.spec.ts`, `order-access.test.ts`; by hand in a browser | done + tested |
| India Post's pincode list in our database, reproducible import, GST state code per state, no outside service (Task 4.4) | 4.4 | `src/pincodes/`, `src/modules/pincodes/`, `src/lib/gst-states.ts`, `docs/pincode-list.md`, ADR 0016 | `read-list.test.ts`, `gst-states.test.ts`, `addresses.spec.ts`: "the import" | done + tested (with sample and made-up lists; the real file is still to be loaded) |
| An order keeps its own copy of the address (PRD §18) | 4.4 | Medusa's order address, landmark and state code included | `addresses.spec.ts`: "an order keeps its own copy" | done + tested |
| Copy of the customer's data as a JSON file (right of access, PRD §20) | 4.5 | `src/privacy/export.ts`, `GET /store/customers/me/export` | `privacy.spec.ts`: "copy of my data" | done + tested (button: Phase 13) |
| Consent history that can't be changed, and an audit log of deletions and copies (PRD §18, §20, rule 5) | 4.5 | `src/modules/privacy/` (triggers in the migration), ADR 0017 | `privacy.spec.ts`: "never changes a row" | done + tested |
| Nightly clean-up with one list of keeping times (PRD §19) | 4.5 → 8.3 | `src/privacy/retention.ts`, `src/jobs/daily-retention.ts` | `privacy.spec.ts`: "daily clean-up" | in progress (message log works; server logs, return photos and bank details in Phases 7–8) |
| Own order status with allowed moves in code and database, history written by the database (PRD §10, rule 6) | 6.5 | `src/orders/moves.ts`, `order-ops.ts`, `src/modules/order-ops/`, ADR 0028 | `order-ops.spec.ts` (every pair), `orders.test.ts` | done + tested |
| Ledger that only grows and invoice numbers without gaps (PRD §11, §13, rule 5) | 6.5 | `src/orders/books.ts`, triggers in the migration | `order-ops.spec.ts`: 20 at once with failures | done + tested (more kinds of rows in 7.1, invoices in 8.1) |
| Points for a person to look at, and requests to send money back (PRD §10) | 6.6 | `src/checkout/gateway-payments.ts`, `src/api/admin/checkout-exceptions/`, `refund-requests/` | `late-payments.spec.ts`, `order-ops.spec.ts` | done + tested (screens in Phase 11, sending in 7.2) |
| Regular checks: payments against Razorpay, reserved pieces, a record of every run (PRD §10, §11, §19) | 6.7 | `src/reconciliation/`, `src/jobs/reconcile-*.ts`, ADR 0029, `docs/runbooks/04-money-taken-no-order.md` | `reconciliation.spec.ts` | done + tested (parcels in 9.3, refunds in 7.2, cash and settlements in 7.1) |
