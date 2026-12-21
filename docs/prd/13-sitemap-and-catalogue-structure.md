# Section 13 · Sitemap and catalogue structure

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 27 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Every page on the site, and one clean way to organise the products, built from the categories already visible in Shiva Jewel's videos.

### Sitemap

- **Shopping**
  - Home
  - Category pages (8) and sub-categories
  - Shop by occasion, style and price
  - New arrivals · Bestsellers · Sale
  - Search results
  - Product page
  - Watch & Shop (video feed)
  - Wishlist
  - Cart
  - Checkout → Thank-you page
- **Customer service**
  - Login / sign-up (OTP)
  - My account: orders, addresses, returns, profile, privacy
  - Track order (no login needed)
  - Return / exchange request
  - Contact us + store location
  - FAQs
  - Size guides (bangle, ring, necklace length)
  - Jewellery care guide
- **Brand and legal**
  - About us (story, store, family)
  - Shipping policy
  - Returns, exchange and refund policy
  - Cancellation policy
  - Privacy policy
  - Terms and conditions
  - Grievance redressal
  - Blog / style guides (P2)
  - 404 page with search and bestsellers

### Main categories

Built from Shiva Jewel's video titles. Final list to be confirmed against actual stock.

| Category | Sub-categories | Code prefix |
|---|---|---|
| Necklace Sets | Rajwadi / Rajwada sets · Rani Haar · Long sets · Short & choker sets · Kundan-Polki · Moissanite & AD sets · South Indian temple · Layered (4-layer) · Kitty-party sets · Bead chokers | SJ-NS |
| Bangles & Kadas | Rajwadi kadas · Gram-gold bangles · Micro-polish bangles · Anti-tarnish bangles · Bracelets | SJ-BG / SJ-KD |
| Chains & Pendants | Daily-wear chains · Anti-tarnish adjustable chains · Pendant sets · Diamond-look pendants | SJ-CH / SJ-PD |
| Mangalsutra | Long · Short · Daily wear | SJ-MS |
| Earrings | Jhumkas · Studs · Chandbali · Danglers (confirm range) | SJ-ER |
| Rings | Diamond-look / AD rings · Adjustable rings | SJ-RG |
| Bridal | Complete bridal sets · Maang tikka · Bridal bangles (curated from other categories) | — |
| Accessories | Jewellery pouches and boxes · Care kits | SJ-AC |

### Other ways to shop

- **By occasion**: Bridal & wedding · Festive (Diwali, Karwa Chauth, Teej) · Daily wear & office · Party & kitty · Gifting
- **By style**: Rajwadi · South Indian / temple · Kundan-Polki · Moissanite / AD · Gram gold / micro-polish · Anti-tarnish
- **By price**: Under ₹499 · ₹500–₹999 · ₹1,000–₹2,499 · ₹2,500–₹4,999 · ₹5,000 and above

### Filters and sorting on listing pages

| Filter | Values |
|---|---|
| Category / sub-category | As above |
| Style and occasion | As above |
| Finish / plating | Gold plated · 1-gram gold / micro-polish · Antique / matte · Rose gold · Rhodium / silver tone · Anti-tarnish |
| Stones | Kundan · Polki · Moissanite · AD / CZ · Pearls · Beads · Meenakari · Plain |
| Colour | Metal tone and stone colour (red, green, white, pink, multi) |
| Size | Bangle size 2.2 · 2.4 · 2.6 · 2.8 · 2.10 · Adjustable |
| Price, discount, availability | Price slider · 10% / 20% / 30%+ off · In stock only |
| Country of origin | Made in India · Imported (with country). Required as a searchable filter for imported products from 1 July 2026 (Legal Metrology Rule 6(10A)). |
| Sort by | Featured · New arrivals · Bestselling · Price low to high · Price high to low · Biggest discount · Top rated |

### Product codes and URLs

- **Product code (SKU) format**
  - SJ-NS-0142 = Shiva Jewel, Necklace Set, design 142. Variants add a suffix: SJ-BG-0310-2.6 for bangle size 2.6. The code appears in the video title, on screen in the video, on the product page and on the packing slip.
- **Clean, readable URLs**
  - Category: /necklace-sets/rajwadi/
  - Product: /product/rajwadi-rani-haar-set-sj-ns-0142/
  - If a URL changes, a permanent (301) redirect is added so old links in video descriptions never break.

### Jewellery-specific rules: what applies to Shiva Jewel

The developer checklist includes rules written for real gold, silver and diamond jewellery. Shiva Jewel's current range is imitation and fashion jewellery at fixed prices. Some rules apply now; others apply only if real metal is added later as a Phase 3 module. The data model leaves room for them from day one.

| Topic | Our current range (imitation jewellery) | If real gold or silver is added (Phase 3) |
|---|---|---|
| Pricing | A fixed price per variant, set in admin. Any discount shows the lowest price of the last 30 days (PD-04). | Price = net metal weight × today's rate for that purity + making charges + stone value + GST, stored as separate parts. When the admin updates the daily rate, a background job reprices everything. The price is held for 10–15 minutes at checkout, re-checked on the server, and broken down on the product page. |
| GST | HSN 7117 at 3% on the full value (unchanged by the September 2025 GST reform). CGST + SGST inside Delhi, IGST elsewhere. Rate set per product. CA to confirm. | HSN 7113 at 3% on the full value, making charges included, when we sell our own jewellery. The 5% rate applies only to job work on a customer's own gold, which we don't do. |
| Tracking pieces | SKU + quantity for repeat designs. One-of-a-kind pieces have quantity 1 and are protected by reservations (section 10). Every piece gets a numbered tag at packing (section 11). | Every physical piece gets its own record: HUID, gross and net weight, purity, stone details, certificate number (IGI, GIA or SGL) and photos. |
| Hallmark (BIS) | Not applicable, and no hallmark-like marks may be used. Never call a piece "gold" or "silver" (PD-07). | Gold needs a 6-digit HUID and a BIS-registered jeweller. Silver hallmarking is voluntary, but a hallmarked piece must carry a HUID (since 1 September 2025). Show the HUID on the page and the invoice; buyers can check it in the BIS CARE app. |
| Big purchases | Above ₹2 lakh: PAN required; at ₹2 lakh or more: no COD (CO-16). Rare at our prices. | Same rules, and far more common. |
| Options | Bangle size, ring size (adjustable), necklace length, colour and stone variants. Made-to-order pieces show their lead time, and customised pieces can't be returned. | Also karat, metal colour, natural or lab-grown stones, and certificates. |
| Media and trust | 5–8 zoomable photos, the product video, on-model and scale shots; an honest "gold-plated imitation" line; tamper-evident packaging and numbered tags. 360° view and AR try-on in Phase 3. | Also downloadable certificates, a buyback and exchange policy, and insured shipping with a specialist valuables courier. |

> **Confirm with the owners**
>
> Are any pieces, for example moissanite, set in real 925 silver or gold? If so, they need the "real metal" rules above before they are sold online. Mark them clearly in the product sheet (Appendix D).
