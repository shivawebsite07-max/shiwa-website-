# Section 14 · Customer-facing requirements

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 30 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Every page and feature the customer sees, with an ID the developer and tester can refer to, a priority, and a phase. "Must" items are needed for launch.

## 14.1 Global: on every page

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| GL-01 | Sticky header with logo, search, account and cart icon showing the item count (wishlist icon added in P2). On mobile it shrinks on scroll. | Must | P1 |
| GL-02 | Announcement bar editable from admin, for example "Free shipping above ₹999 · COD available". | Must | P1 |
| GL-03 | Navigation: mega menu on desktop; slide-in drawer on mobile with categories, occasions, styles, Track order and WhatsApp. | Must | P1 |
| GL-04 | Floating WhatsApp button. It opens a chat with a pre-filled message that includes the current page or product code. | Must | P1 |
| GL-05 | Footer: about, policies, contact, store address with map link, hours, social links, payment icons, GSTIN and grievance officer. | Must | P1 |
| GL-06 | Small, non-blocking cookie and consent notice. Analytics and ad cookies load only after consent. | Must | P1 |
| GL-07 | Everything works on screens from 320 px wide (small Android phones) up to 1920 px desktops. | Must | P1 |
| GL-08 | "Recently viewed" products strip. | Should | P1 |
| GL-09 | English / Hindi language switch for key pages. | Could | P2 |

## 14.2 Home page

Sections in this order, top to bottom. Each section can be switched on or off and reordered from admin without code.

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| HM-01 | Hero banner, maximum 3 slides, with separate mobile and desktop images, each linking to a collection. The first image loads immediately (not lazy-loaded). | Must | P1 |
| HM-02 | Trust strip: COD available · 7-day exchange · Secure UPI and card payments · Same-day delivery in Delhi NCR. | Must | P1 |
| HM-03 | Shop by category: round image tiles, swipeable on mobile. | Must | P1 |
| HM-04 | New arrivals carousel. | Must | P1 |
| HM-05 | Watch & Shop: a row of vertical (9:16) video reels from our YouTube and Instagram. Each is tagged with its product and price, with an Add to cart button. | Must | P1 |
| HM-06 | Shop by occasion: Bridal, Festive, Daily wear, Kitty party. | Must | P1 |
| HM-07 | Bestsellers carousel. | Must | P1 |
| HM-08 | Shop by price chips (under ₹499 … ₹5,000+). | Should | P1 |
| HM-09 | Real customer reviews with photos, pulled automatically from verified reviews (switched on once reviews exist). | Should | P2 |
| HM-10 | "Visit our store in Najafgarh": store photo, map, hours, call and WhatsApp buttons. | Should | P1 |
| HM-11 | WhatsApp / email sign-up for new arrivals, with an unticked consent checkbox. | Should | P1 |
| HM-12 | YouTube channel block ("Join 29K+ viewers") with a subscribe link. | Could | P1 |

## 14.3 Category and listing pages

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| PL-01 | Product grid: 2 columns on mobile, 4 on desktop. Each card shows image (second image on hover on desktop), name, price, crossed-out MRP, % off, rating and count once reviews exist, badges (New, Bestseller, Anti-tarnish, "Only 2 left" from real stock) and a wishlist heart (P2). | Must | P1 |
| PL-02 | Filters from section 13. On mobile they open in a bottom sheet with an "Apply (37 results)" button; on desktop they sit in a left sidebar. Active filters show as removable chips. | Must | P1 |
| PL-03 | Sort options from section 13. | Must | P1 |
| PL-04 | "Load more" button with a count ("Showing 24 of 137"). Pressing back from a product returns to the same scroll position. | Must | P1 |
| PL-05 | Empty state when no product matches, with "clear filters" and suggestions. | Must | P1 |
| PL-06 | Category banner and a short SEO description (collapsed by default). | Should | P1 |
| PL-07 | Out-of-stock items move to the end of the list. | Should | P1 |
| PL-08 | Quick view (desktop) and quick-add with a variant picker (mobile). | Could | P2 |

## 14.4 Search

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| SR-01 | Instant suggestions after 2 letters: products (image and price) and categories. | Must | P1 |
| SR-02 | Search by product code: "0142" or "SJ-NS-0142" opens that product directly. | Must | P1 |
| SR-03 | Spelling tolerance and Hinglish synonyms: jhumka/jhumki, kada/kade/kde, mangalsutra/mangalsutr, haar/necklace, AD/american diamond, mojonight/moissanite, pandant/pendant, neckless/necklace. | Must | P1 |
| SR-04 | No-results page: suggestions plus "Send us a screenshot on WhatsApp and we'll find it". | Must | P1 |
| SR-05 | Popular and recent searches shown when the search box opens. | Should | P1 |
| SR-06 | Admin report of top searches and searches with zero results (tells us what to stock and how to name things). | Should | P1 |

## 14.5 Product page

The most important page on the site. It must answer every question a customer would otherwise ask on WhatsApp.

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| PD-01 | Gallery of 5–8 photos: white background, on-model or neck shot, close-up of stones, and a scale shot in hand. Swipe and pinch-zoom on mobile; the first image loads first. | Must | P1 |
| PD-02 | Product video in the gallery. It shows a thumbnail and loads the YouTube player only when tapped, so the page stays fast. | Must | P1 |
| PD-03 | Title and product code. A rating summary ("★ 4.7 · 38 reviews", which jumps to reviews) appears once reviews exist. | Must | P1 |
| PD-04 | Price block: selling price, MRP, % off, "Inclusive of all taxes". From 1 January 2027, any discount must also show the "prior price": the lowest price in the previous 30 days (E-Commerce Amendment Rules 2026), so the store keeps a price history. | Must | P1 |
| PD-05 | Variant selectors: colour or stone swatches; bangle size with a "Size guide" link. | Must | P1 |
| PD-06 | Specification table: finish / plating, base metal, stones, weight (g), length / dimensions, closure type, set contents (for example necklace + 2 earrings + maang tikka), anti-tarnish yes/no, country of origin. | Must | P1 |
| PD-07 | Honest disclosure line, for example "Gold-plated imitation jewellery. Not real gold." | Must | P1 |
| PD-08 | Stock status ("In stock", "Only 2 left"), always from real stock counts. | Must | P1 |
| PD-09 | Pincode check: estimated delivery date, COD available or not, same-day eligibility. Remembers the pincode for the session. | Must | P1 |
| PD-10 | Buttons: Add to cart (main), Buy now, and "Ask on WhatsApp" (pre-filled with code and link). On mobile a sticky bar keeps Add to cart visible while scrolling. | Must | P1 |
| PD-11 | Share (WhatsApp, copy link). Wishlist heart in P2 (WL-01). | Must | P1 |
| PD-12 | Trust badges: Secure payment · COD available · 7-day exchange · Quality-checked before dispatch. | Must | P1 |
| PD-13 | Accordions: Description · Care instructions · Shipping and delivery · Returns and exchange. | Must | P1 |
| PD-14 | Reviews: star breakdown, photo reviews first, "Verified buyer" badge, sort by newest or with photos. Only buyers can write reviews. | Should | P2 |
| PD-15 | Structured data for Google (price, stock, rating) so search results can show stars and price. | Must | P1 |
| PD-16 | Offers box: applicable coupons and the prepaid saving. | Should | P1 |
| PD-17 | "Complete the look" (matching earrings or bangles) and "You may also like". | Should | P1 |
| PD-18 | "Notify me when back in stock" for sold-out items. | Could | P2 |

## 14.6 Cart

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| CT-01 | Slide-out mini cart after Add to cart, with "View cart" and "Checkout". | Must | P1 |
| CT-02 | Cart page: image, name, variant, code, price, quantity stepper, remove, move to wishlist. | Must | P1 |
| CT-03 | Coupon field plus a list of coupons the customer qualifies for. | Must | P1 |
| CT-04 | Price summary: subtotal, discount, shipping estimate, total, "Inclusive of GST". | Must | P1 |
| CT-05 | Stock is re-checked at checkout, with a clear message if an item sold out meanwhile. When the customer starts payment, the stock is reserved for 15 minutes (section 10). | Must | P1 |
| CT-06 | Free-shipping progress bar ("Add ₹230 more for free shipping"). | Should | P1 |
| CT-07 | Cart is saved across devices for logged-in customers, and on the device for 30 days for guests. | Should | P1 |
| CT-08 | Gift wrap and message card (paid add-on, never pre-ticked). | Should | P1 |

## 14.7 Checkout: the most important flow

Target: a returning customer can pay in under 60 seconds and a new customer in under 2 minutes. The checkout hides the main menu and shows no pop-ups.

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| CO-01 | Single-page, mobile-first checkout in three clear steps: Contact & address → Delivery → Payment. | Must | P1 |
| CO-02 | Login with an OTP sent on WhatsApp (one-tap fill on Android) or continue as guest. Phone is required, email optional. No forced account creation. | Must | P1 |
| CO-03 | Address: pincode first, which auto-fills city and state. Then name, phone, house / flat, area / street, landmark. Saved addresses for returning customers. Numeric keypad for phone and pincode. | Must | P1 |
| CO-04 | Validation: 10-digit Indian mobile, 6-digit serviceable pincode, required fields. Clear inline errors in plain language. | Must | P1 |
| CO-05 | Delivery options with dates and costs: Standard (3–7 days) and Same-day / next-day in Delhi NCR (eligible pincodes, 1 pm cut-off). | Must | P1 |
| CO-06 | Payment through Razorpay: UPI (app buttons on mobile, QR code on desktop), cards, netbanking, wallets, and EMI / pay-later where available. COD shown with its fee upfront. | Must | P1 |
| CO-07 | COD rules set from admin: maximum order value (for example ₹5,000), blocked pincodes, blocked numbers with earlier refused deliveries. COD is never offered at ₹2 lakh or more (CO-16). | Must | P1 |
| CO-08 | Full price breakdown before paying: items, discount, shipping, COD fee, total. Nothing is added after this screen. | Must | P1 |
| CO-09 | Terms acceptance with policy links, and a separate, unticked marketing-consent checkbox. | Must | P1 |
| CO-10 | Payment failure: order stays "Pending payment" with Retry and Change method. Stock stays reserved for 15 minutes; after that it is released and a retry re-checks stock. A WhatsApp "complete your payment" link goes out after 15 minutes only if the item is still in stock. Unpaid orders close after 60 minutes. | Must | P1 |
| CO-11 | Orders are confirmed only after Razorpay's signed webhook. Duplicate webhooks never create duplicate orders or double charges. | Must | P1 |
| CO-12 | Checkout page loads in under 2 seconds on 4G. | Must | P1 |
| CO-13 | Prepaid incentive message ("Save ₹50 with UPI"). | Should | P1 |
| CO-14 | One-click checkout with saved addresses across stores and COD risk scoring (Razorpay Magic Checkout, Shiprocket Checkout or GoKwik). | Could | P2 |
| CO-15 | The server recalculates every amount (prices, discounts, tax, shipping, COD fee) before creating the payment, and never trusts a total sent by the browser. If anything changed since the cart (price, stock, coupon expiry), the customer sees the new total before paying. | Must | P1 |
| CO-16 | Orders above ₹2 lakh ask for the buyer's PAN, or Form 97 if they have none (Rule 159, Income-tax Rules 2026). Orders of ₹2 lakh or more never allow cash on delivery (section 186, Income-tax Act 2025). Rare at our prices, but cheap to build. | Must | P1 |

## 14.8 After the order

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| OP-01 | Thank-you page: order number, items, payment status, expected delivery date, "Track order", "Continue shopping". Guests are invited to save an account with one tap. | Must | P1 |
| OP-02 | Confirmation on WhatsApp and email within 1 minute. | Must | P1 |
| OP-03 | GST invoice PDF created automatically, attached to the email and downloadable from the account. | Must | P1 |
| OP-04 | Customer can cancel before dispatch from the account. Prepaid orders are refunded automatically. | Must | P1 |
| OP-05 | COD verification: a WhatsApp message with "Confirm / Cancel" buttons. Unconfirmed orders get a call after 12 hours and are cancelled after 24 hours. | Must | P1 |

## 14.9 My account

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| AC-01 | Login or sign-up with an OTP sent on WhatsApp (SMS fallback later, if needed). Email and password is optional. OTP is limited to 3 requests per 10 minutes per number, with caps per IP address and per day, an invisible bot check (Cloudflare Turnstile), and Indian numbers only. | Must | P1 |
| AC-02 | My orders: list, status, details, invoice download, track, reorder. | Must | P1 |
| AC-03 | Saved addresses, and return / exchange requests with status (wishlist added in P2). | Must | P1 |
| AC-04 | Profile and message preferences (opt out of WhatsApp, SMS or email marketing at any time). | Must | P1 |
| AC-05 | "Delete my account and data" request (privacy law requirement, section 20). | Must | P1 |
| AC-06 | Google sign-in. | Could | P2 |
| AC-07 | Loyalty points and referral code. | Could | P2 |

## 14.10 Order tracking

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| TR-01 | Public "Track order" page: order number + phone number shows a visual timeline. No login needed. The full address and invoice appear only after an OTP to that phone, so nobody can look up a stranger's order. | Must | P1 |
| TR-02 | Live courier events from Shiprocket: courier name, tracking (AWB) number, each scan, expected delivery date. | Must | P1 |
| TR-03 | Failed-delivery (NDR) handling: customer gets a WhatsApp message with options to reattempt tomorrow, change address or phone, or cancel. | Must | P1 |

## 14.11 Returns and exchange

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| RX-01 | Request from My account or the Track page within the policy window (7 days from delivery). The button disappears after the window. | Must | P1 |
| RX-02 | Select item(s) and a reason (damaged, wrong item, quality issue, didn't like it). Upload photos and an unboxing video for damage claims. The piece must come back with its numbered Shiva Jewel tag intact. | Must | P1 |
| RX-03 | Choose the outcome allowed by policy: exchange (same or another item), store credit, or refund. | Must | P1 |
| RX-04 | Admin approves or rejects with a reason. A reverse pickup is booked in Shiprocket. The customer is notified at each step. | Must | P1 |
| RX-05 | Refund to the original payment method for prepaid orders. For COD orders: instant store credit, or a refund to a verified UPI ID or bank account. Within 5–7 working days after quality check. | Must | P1 |
| RX-06 | Every returned piece is checked against its packing record (tag number, weight, photos) before any refund or credit, so a swapped or fake piece is caught (section 11). | Must | P1 |

## 14.12 Reviews, wishlist and offers

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| RV-01 | Automatic review request 3 days after delivery (WhatsApp and email) with a one-tap link. Built in the first month after launch, as the first orders are delivered. | Should | P2 |
| RV-02 | Star rating, text, up to 5 photos. "Verified buyer" badge. Admin moderation to hide abuse only. Genuine negative reviews stay up; fake reviews are never posted (it is illegal). | Should | P2 |
| WL-01 | Wishlist available to guests on the device; saved to the account after login. | Should | P2 |
| OF-01 | Coupon types: % off, flat ₹ off, free shipping, buy X get Y, first order, prepaid only, category-specific, minimum cart value, per-customer limit, expiry date. | Must | P1 |
| OF-02 | Scheduled sale prices with start and end times, without a code. | Must | P1 |
| OF-03 | Countdown timers only when the sale really ends at that time. No fake urgency. | Must | P1 |
| RV-03 | Small reward (for example a ₹50 coupon) for a review with photos, whatever the rating. | Could | P2 |
| OF-04 | Referral: "Give ₹100, get ₹100". | Could | P2 |

## 14.13 Content and trust pages

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| CP-01 | About us: story, family, years in business, real store photos. | Must | P1 |
| CP-02 | Contact: form, WhatsApp, phone, email, store address with Google Map, hours. | Must | P1 |
| CP-03 | FAQs: shipping, COD, what "gram gold", "micro-polish" and "anti-tarnish" mean, plating care, sizes, exchange. | Must | P1 |
| CP-04 | All policy pages from section 21, plus grievance officer details. | Must | P1 |
| CP-05 | Watch & Shop page: all product videos, filterable by category, each linked to its product. | Must | P1 |
| CP-06 | Size guides: bangle, ring, necklace length (Appendix D). | Must | P1 |
| CP-07 | Jewellery care guide. | Should | P1 |
| CP-08 | Blog and style guides (bridal looks, festive edits) for Google traffic. | Could | P2 |

## 14.14 Notifications: who gets what, and where

WhatsApp is the main channel because customers read it. Email keeps a written record. SMS is the fallback. Marketing messages go only to customers who opted in. "Owner alert" means an instant message to the owner's phone (a free Telegram bot, or WhatsApp) plus the admin dashboard.

| Event | WhatsApp | SMS | Email | Shop team alert |
|---|---|---|---|---|
| Login / checkout OTP | Yes | Later, as fallback | — | — |
| Prepaid order confirmed | Yes | Fallback | Yes + invoice | Owner alert |
| COD order placed | Confirm / Cancel buttons | Fallback | Yes | Owner alert |
| Payment pending (15 min) | Pay-now link | — | Yes | — |
| Shipped | Tracking link | Fallback | Yes | — |
| Out for delivery / Delivered | Yes | — | Delivered only | — |
| Delivery failed (NDR) | Reattempt options | Yes | — | Daily list |
| Cancelled / refunded | Yes | — | Yes | Yes |
| Return requested / approved / refunded | Yes | — | Yes | On request |
| Abandoned cart (1 hour, 24 hours) · P2 | Opted-in only | — | Yes | — |
| Review request (3 days after delivery) · P2 | Yes | — | Yes | — |
| Low stock (below threshold) | — | — | — | Daily email |
| Back in stock (P2) | Subscribers | — | Subscribers | — |

> **WhatsApp templates**
>
> Every automated WhatsApp message must use a template approved by Meta. Write and submit about 12 templates (confirmation, COD confirm, shipped, out for delivery, delivered, NDR, payment link, cancelled, refund, return update, abandoned cart, review request) in week 2 so approval doesn't delay launch.
