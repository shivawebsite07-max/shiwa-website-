# Product catalogue: how to fill the sheet

Status: DRAFT v1 (Task 0.4), 21 Dec 2026. Based on PRD Appendix D (columns), §13 (categories and filters), PD-01 to PD-07.

| File | What it is |
|---|---|
| `product-template.csv` | The empty-ready template: header row and 3 example rows. Copy it, delete the examples, and fill it in. |
| `sample/products-dummy.csv` | 20 dummy products (codes 9001–9020) for building and testing locally. **Not real stock.** |
| `sample/images/` | 5 placeholder photos per dummy product, labelled "DUMMY IMAGE". |
| `tools/validate_catalogue.py` | Checks a sheet before import. Run it, fix every ERROR, then mark products ready. |

Import (after `pnpm dev:up`): admin → **Import catalogue**, or
`pnpm catalogue:import catalogue/sample/products-dummy.csv catalogue/sample/images confirm publish`.
Without `confirm` it only shows what would change. The stock in the sheet replaces the stock in the shop, so start from a
fresh export (`pnpm catalogue:export <file.csv>`, or the button in admin). A price drop in the sheet is a normal price
change; for a sale use Price Lists in admin.

Open the CSV in Google Sheets or Excel. Save as **CSV UTF-8** (Excel: File → Save As → "CSV UTF-8"), otherwise ₹ and Hindi text break.

## 1. One row = one product

- A set (necklace + earrings + tikka) is **one** row. `set_contents` says what is inside.
- Sizes of the same bangle are **one** row: put the sizes in `size_options` and the stock per size in `stock_qty`.
- Colours of the same design are **separate** rows that share a `variant_group` (shown as colour swatches). See SJ-ER-9015 / 9016.
- Lists inside a cell are separated by `|` (pipe), with no spaces around it, e.g. `Festive|Gifting`.

## 2. The columns

**Bold** columns are required.

| Column | What to write | Rules / example |
|---|---|---|
| **product_code** | The code on the tag | `SJ-` + type + `-` + 4 digits. Types: NS necklace set, KD kada, BG bangle/bracelet, CH chain, PD pendant, MS mangalsutra, ER earrings, RG ring, AC accessory. Never reuse a code, even for a sold-out product. Dummy data uses 9001+; real products start at 0001. |
| **handle** | Web address part | Lowercase name + code: `rajwadi-kundan-necklace-set-sj-ns-9001`. Never change it after launch (old links and Google break). |
| **name** | Product name | 3–80 characters. No hashtags, phone numbers, emojis or "WhatsApp". |
| **category** / **sub_category** | From the list in §3 | Must match exactly. The code type must match the sub-category. |
| variant_group | Same design, other colour | Short lowercase id shared by the colour rows, e.g. `jhumka-kundan-01`. Blank if none. |
| styles | Style filters | From §3, pipe-separated. Optional. |
| **occasions** | Occasion filters | From §3, at least one. |
| **finish_plating** | Plating | One of §3. |
| **base_metal** | What it is made of | e.g. `Brass alloy`, `Copper alloy`, `Stainless steel`. Legal Metrology needs this. |
| **stones** | Stones | From §3. Use `Plain` if none. |
| **colour** | Colour filters | From §3, pipe-separated. |
| **set_contents** | What's in the box | `1 necklace, 2 earrings, 1 maang tikka` |
| **net_quantity** | Count, for the label | `1 set (4 pieces)`, `1 pair`, `1 piece` |
| **weight_g** | Weight in grams | Number, 1 decimal max: `112.5`. Weigh it; used for shipping cost. |
| dimensions | Size for the buyer | `Necklace 24 cm drop; earrings 6 cm` |
| closure | Clasp type | `Dori (adjustable thread)`, `Lobster clasp`, `Screw opening`, `Push back`, `Hook` |
| size_options | Bangle/kada/ring sizes | `2.2`, `2.4`, `2.6`, `2.8`, `2.10`, `Adjustable`, `Free size`. Blank = Free size. |
| **anti_tarnish** | Has anti-tarnish coating? | `Y` or `N` |
| **mrp_inr** | MRP printed on the label | Whole rupees, no ₹ or commas: `4999` |
| **selling_price_inr** | Price on the site, GST included | Whole rupees. Must be ≤ MRP. The "% off" is calculated by the site; never type it. |
| **stock_qty** | Pieces in hand | One size: `4`. Several sizes: `2.4:2\|2.6:3\|2.8:1`, one entry per size. |
| **hsn** | Tax code | `7117` (imitation jewellery). CA to confirm. |
| **gst_percent** | GST rate | `3`. CA to confirm. |
| **country_of_origin** | Where it was made | `India` (Legal Metrology). |
| **maker_or_importer_name_address** | Who made / packed it | Full name and address. Until the CA and lawyer confirm, use: `Packed and marketed by Shiva Jewel, 324 Nawada Bazar, Najafgarh, New Delhi 110043`. |
| **returnable** | Can it be returned? | `Y`/`N`. **Earrings are always `N`** (hygiene). Made-to-order is always `N`. Damaged or wrong items are still covered for everything. |
| made_to_order_days | Days to make it | Blank for ready stock; 1–60 for made-to-order. Stock can be 0. |
| **real_metal** | Real gold/silver? | Always `N` for now. `Y` is refused until the real-metal module exists (decision Q9: not now). |
| **image_files** | Photo file names | `SJ-NS-9001_01.jpg\|SJ-NS-9001_02.jpg\|…`. 5–8 photos. `_01` is the main photo. |
| video_url | YouTube link | `https://youtu.be/…` or a Shorts link. Needed before "ready". |
| **description** | 2–4 plain sentences | What it is, the work, finish, what's included. No claims of real metal (see §4). |
| **care_notes** | Care instructions | Copy the standard text in the examples. |
| seo_title | Google title | Up to 60 characters. Default: `<name> \| Shiva Jewel`. |
| seo_description | Google snippet | Up to 160 characters. |

## 3. Allowed values (PRD §13)

**Categories → sub-categories (code type)**
- Necklace Sets: Rajwadi / Rajwada sets, Rani Haar, Long sets, Short & choker sets, Kundan-Polki, Moissanite & AD sets, South Indian temple, Layered (4-layer), Kitty-party sets, Bead chokers (NS)
- Bangles & Kadas: Rajwadi kadas (KD); Gram-gold bangles, Micro-polish bangles, Anti-tarnish bangles, Bracelets (BG)
- Chains & Pendants: Daily-wear chains, Anti-tarnish adjustable chains (CH); Pendant sets, Diamond-look pendants (PD)
- Mangalsutra: Long, Short, Daily wear (MS)
- Earrings: Jhumkas, Studs, Chandbali, Danglers (ER)
- Rings: Diamond-look / AD rings, Adjustable rings (RG)
- Accessories: Jewellery pouches and boxes, Care kits (AC)

**styles:** Rajwadi · South Indian / temple · Kundan-Polki · Moissanite / AD · Gram gold / micro-polish · Anti-tarnish
**occasions:** Bridal & wedding · Festive · Daily wear & office · Party & kitty · Gifting
**finish_plating:** Gold plated · 1-gram gold / micro-polish · Antique / matte · Rose gold · Rhodium / silver tone · Anti-tarnish
**stones:** Kundan · Polki · Moissanite · AD / CZ · Pearls · Beads · Meenakari · Plain
**colour:** Red · Green · White · Pink · Blue · Multi · Gold tone · Silver tone · Rose gold tone · Antique gold tone

Need a new value? Ask the owner first. It must be added to the site's filter list before it can be used.

## 4. Honest wording (PD-07, CLAUDE.md rule 19)

Our pieces are imitation jewellery. The site shows the disclosure line on every product automatically, so don't type it in the description.

- ✅ Write: "gold-plated", "gold tone", "silver tone", "rose gold-plated", "1-gram gold / micro-polish", "AD stones", "diamond look".
- ❌ Never write: "real gold", "pure gold", "solid gold", "silver" on its own, "sterling", "925", "916", "22K", "hallmark", "BIS", "HUID", "diamond" on its own.
- ❌ No fake urgency or claims you can't prove: "only 1 left!!", "best in Delhi", "lifetime colour guarantee".

The checker blocks the real-metal and hallmark words and warns on a bare "gold" or "silver". It cannot catch everything (for example a bare "diamond"), so read the text too.

## 5. Photos

- 4:5 portrait, at least 1600 × 2000 px, JPG or WebP, under 2 MB each. Plain light background, daylight, no filters that change the colour.
- 5–8 photos in this order: `_01` front (main), `_02` side, `_03` back / clasp, `_04` on a model or mannequin, `_05` next to a ₹10 coin or a ruler for scale. Then close-ups of the stones and the earrings.
- File names exactly `<product_code>_01.jpg`, `_02` …, all in one folder with the sheet.
- No watermark over the jewellery and no phone numbers on photos. A small logo in a corner is fine.
- Colour must match the real piece; a buyer returning "colour different" costs us both ways.

## 6. "Ready" checklist (run before you mark a product ready)

Tick every box. If one fails, the product stays as a draft.

1. ☐ The piece is in hand, tagged with its code, and the tag code matches `product_code`.
2. ☐ Counted the stock (per size) and it matches `stock_qty`.
3. ☐ Weighed it on the scale with its pouch; `weight_g` updated.
4. ☐ Measured it; `dimensions` and `size_options` are right.
5. ☐ `set_contents` matches what is physically in the box, and `net_quantity` counts the pieces.
6. ☐ MRP on the label = `mrp_inr`; selling price ≤ MRP, and the owner approved the price.
7. ☐ 5 or more photos taken, named correctly, colours true, main photo on a plain background.
8. ☐ Video uploaded to YouTube (unlisted is fine) and `video_url` filled.
9. ☐ Description read aloud once: no banned words (§4), no spelling mistakes, nothing we can't prove.
10. ☐ Earrings and made-to-order are `returnable = N`; `real_metal = N`.
11. ☐ Maker / packer address and country of origin are filled.
12. ☐ Ran the checker and it shows **0 errors** for this row:
    ```bash
    python3 catalogue/tools/validate_catalogue.py catalogue/my-sheet.csv --images catalogue/my-photos
    ```
13. ☐ A second person (the owner) spot-checked the row against the piece.

The checker is a helper. The real import (Prompt Book Task 3.3) repeats every check on the server and refuses bad rows, so a mistake can't reach customers.

## 7. Open points

- HSN 7117 and GST 3%: CA to confirm before Phase 8 / launch (decisions Part 0, item 4).
- Maker / packer wording and the disclosure line: lawyer to confirm (see `content/policies/README.md`).
- 925 silver (Q9): the owner confirmed there are no real silver pieces; `real_metal` is always `N`.
