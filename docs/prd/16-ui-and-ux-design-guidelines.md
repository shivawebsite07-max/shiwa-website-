# Section 16 · UI and UX design guidelines

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 40 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

The site should feel like a premium Indian jewellery house, while being as quick and simple to use as the best shopping apps. Six principles guide every design decision.

1. **Mobile first:** Design every screen at 360 px wide first, for Android visitors.
2. **Video sells:** Show every piece moving in light. We have about 890 videos.
3. **Clarity over clutter:** One main action per screen, white space, no stacked pop-ups.
4. **Trust at every step:** Real store, real reviews, honest labels, no surprise charges.
5. **Fast on 4G:** Every extra second loses buyers. Targets in section 19.
6. **Familiar patterns:** Bottom-sheet filters, sticky buy bar, UPI buttons, as in big apps.

### Brand look and feel

Proposed palette. If Shiva Jewel already has a logo, the final colours are taken from it.

| Colour | Hex · use |
|---|---|
| Sindoor maroon | #6E1A27 · buttons, headings, links |
| Antique gold | #B08A4E · accents, lines, icons (not body text) |
| Ivory | #FBF7F0 · page sections, cards |
| Charcoal | #231C19 · body text |
| Leaf green | #2E7D4F · success, discounts, WhatsApp |
| Alert red | #B3261E · errors only |

- **Typography**
  - Headings: an elegant serif such as Cormorant Garamond or Playfair Display.
  - Body and buttons: a clean sans-serif such as Inter or Manrope. Minimum 16 px body text on mobile.
  - Hindi (P2): Mukta or Noto Sans Devanagari.
  - Prices: bold, Indian number format (₹1,24,999), ₹ symbol always.
- **Photography and video standards**
  - Square or 4:5 photos, 2000 px, white or ivory background: front, angle, stone close-up, on-model, scale in hand.
  - True colours with no heavy filters. A mismatch causes returns.
  - Video: vertical 9:16, 15–40 seconds, daylight, slow rotation, code on screen.
  - File names follow the code: SJ-NS-0142_01.jpg.

### Components and interaction

| Element | Rule |
|---|---|
| Buttons and cards | Main button in maroon, full width on mobile, at least 48 px tall, one per screen. Product card: 4:5 image, 2- line name, price, rating, max 1 badge, wishlist heart. |
| Forms | Large fields with labels above; numeric keypad for phone and pincode; autofill on; errors shown next to the field. |
| Loading and motion | Skeleton placeholders, not spinners. Buttons can't be double-tapped. Motion subtle (150–250 ms); carousels move only when swiped. |
| Pop-ups | None in the first 15 seconds, at most one sign-up prompt per visit, never on checkout. |
| Accessibility | Contrast at least 4.5:1, alt text on all images, visible focus, tap targets at least 44 px, never colour alone. |

### Mobile wireframes: home, product, checkout

Low-detail layouts to agree the structure before visual design. Striped boxes are images or video.

*(Wireframe drawings, written out screen by screen.)*

- **Home** (HM-01 to HM-07 · GL-04): header "SHIVA JEWEL"; announcement "Free shipping above ₹999 · COD available"; hero "Bridal Rajwadi edit" with "Shop now"; trust strip "✓ COD ✓ 7-day exchange ✓ Secure UPI"; "Shop by category" tiles: Sets, Bangles, Chains, Mangalsutra, Rings; "Watch & Shop" reels (▶ ₹1,299, ▶ ₹2,499, ▶ ₹899); "New arrivals": Temple long set, Anti tarnish chain; small WhatsApp button ("WA").
- **Product page** (PD-01 to PD-10 · sticky buy bar): gallery "Photo 1 of 7", "▶ Watch video"; "Rajwadi Rani Haar Set", "SJ-NS-0142 · ★ 4.7 (38 reviews)"; "₹2,499 ₹3,299 24% off", "Inclusive of all taxes"; "Stone colour": Ruby, Emerald, White; pincode box "110043" with "Check": "Delivery by Tue, 23 Dec · COD available"; "Details": "Finish: Gold plated · Stones: Kundan, polki", "Weight: 86 g · Set: necklace + 2 earrings", "Gold-plated imitation jewellery"; sticky bar: ♡, Add to cart, Buy now.
- **Checkout** (CO-01 to CO-09): "🔒 Secure checkout"; steps "1 Address 2 Delivery 3 Payment"; "+91 98••• ••210 ✓ verified"; "Pincode 110043", "New Delhi", "Delhi", "House / flat, street"; Delivery: "● Standard · by 26 Dec FREE", "○ Same-day Delhi NCR ₹149"; Payment: "● UPI · GPay, PhonePe, Paytm Save ₹50", "○ Cards · Netbanking · Wallets", "○ Cash on delivery +₹49"; summary: Items ₹2,499, UPI saving −₹50, Shipping FREE, Total (incl. GST) ₹2,449; button "Pay ₹2,449".

Notes under the wireframes:

- Home: the first screen shows the offer, the hero and the trust strip without scrolling. Categories and reels are one swipe away.
- Home: the WhatsApp button stays visible but small, so it never covers product prices.
- Product: the video is the second item in the gallery and is labelled on the first photo.
- Product: the pincode check sits right under the price, where delivery doubts arise.
- Checkout: the phone number is verified once; pincode fills city and state.
- Checkout: UPI is pre-selected and shows its saving; the COD fee is visible before choosing.

### Mobile wireframes: category, cart, order tracking

- **Category listing** (PL-01 to PL-04 · filter bottom sheet): "Home › Necklace Sets › Rajwadi"; "Rajwadi Sets 137 products"; "Filter (2)", "Sort: Bestselling"; chips "Under ₹2,499 ✕", "Anti-tarnish ✕"; cards: Rani Haar set ₹2,499 24% ★ 4.7; Kundan choker ₹1,899 20% ★ 4.6; Polki long set ₹2,299 ★ 4.8; 4-layer haar ₹2,149 15% New; "Showing 24 of 137"; "Load more".
- **Cart** (CT-01 to CT-06): "Your cart (2)"; "You've unlocked FREE shipping"; Rani Haar set · Ruby, SJ-NS-0142, ₹2,499, −1+; Micro-polish bangles · 2.6, SJ-BG-0310, ₹799, −1+; "Coupon code" with "Apply"; "2 coupons available for you ›"; Subtotal ₹3,298, Shipping FREE, Total (incl. GST) ₹3,298; "Complete the look"; button "Checkout · ₹3,298".
- **Order tracking** (TR-01 to TR-03 · OP-03): "Order #SJ10482"; "Delhivery · AWB 1234567890 · Arriving today"; timeline: Order confirmed (20 Dec, 9:42 pm · Paid by UPI), Packed & quality checked (21 Dec, 12:10 pm), Shipped (21 Dec, 4:30 pm · Delhi hub), Out for delivery (23 Dec, 9:05 am), Delivered; "✓ You'll get WhatsApp updates at each step"; "Rani Haar set · Ruby Qty 1 · ₹2,449"; "Need help? WhatsApp us"; "Return / exchange (after delivery)"; "Download invoice".

Notes under the wireframes:

- Category: Filter and Sort are sticky at the top; active filters are chips that can be removed with one tap.
- Category: "Load more" instead of page numbers; the position is remembered when returning from a product.
- Cart: the free-shipping bar turns green once unlocked, and coupons the customer qualifies for are listed.
- Cart: "Complete the look" raises order value without blocking checkout.
- Tracking: a plain timeline with dates, courier and tracking number, open without login.
- Tracking: help is one tap away on WhatsApp; the return button activates after delivery.

> **Desktop**
>
> The same structure applies on desktop, with a left filter sidebar on listing pages, a two-column product page (gallery left, details right), and a two-column checkout (form left, order summary right). The designer delivers mobile and desktop versions of all six screens, plus account, search and empty states, for sign-off in week 4.

> **Design patterns we will never use**
>
> India's consumer regulator (CCPA) banned "dark patterns" in 2023. We do not use fake countdown timers, fake "23 people are viewing this", pre-ticked add-ons, fees revealed only at the last step, forced sign-up, guilt-trip wording ("No thanks, I don't like saving money"), or subscriptions that are hard to cancel. They are illegal, and they destroy trust.
