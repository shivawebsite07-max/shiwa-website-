#!/usr/bin/env python3
"""Check a Shiva Jewel catalogue CSV against the rules in catalogue/README.md.

Usage:
    python3 catalogue/tools/validate_catalogue.py catalogue/sample/products-dummy.csv [--images catalogue/sample/images]

Prints one line per problem and a summary. Exit code 1 if any row has an ERROR.
This is a quick pre-check for the catalogue person. The real importer (Prompt Book Task 3.3)
repeats every check on the server before anything is saved.
"""

import csv
import math
import os
import re
import sys

COLUMNS = [
    "product_code",
    "handle",
    "name",
    "category",
    "sub_category",
    "variant_group",
    "styles",
    "occasions",
    "finish_plating",
    "base_metal",
    "stones",
    "colour",
    "set_contents",
    "net_quantity",
    "weight_g",
    "dimensions",
    "closure",
    "size_options",
    "anti_tarnish",
    "mrp_inr",
    "selling_price_inr",
    "stock_qty",
    "hsn",
    "gst_percent",
    "country_of_origin",
    "maker_or_importer_name_address",
    "returnable",
    "made_to_order_days",
    "real_metal",
    "image_files",
    "video_url",
    "description",
    "care_notes",
    "seo_title",
    "seo_description",
]

CATEGORIES = {
    "Necklace Sets": {
        "Rajwadi / Rajwada sets": "NS",
        "Rani Haar": "NS",
        "Long sets": "NS",
        "Short & choker sets": "NS",
        "Kundan-Polki": "NS",
        "Moissanite & AD sets": "NS",
        "South Indian temple": "NS",
        "Layered (4-layer)": "NS",
        "Kitty-party sets": "NS",
        "Bead chokers": "NS",
    },
    "Bangles & Kadas": {
        "Rajwadi kadas": "KD",
        "Gram-gold bangles": "BG",
        "Micro-polish bangles": "BG",
        "Anti-tarnish bangles": "BG",
        "Bracelets": "BG",
    },
    "Chains & Pendants": {
        "Daily-wear chains": "CH",
        "Anti-tarnish adjustable chains": "CH",
        "Pendant sets": "PD",
        "Diamond-look pendants": "PD",
    },
    "Mangalsutra": {"Long": "MS", "Short": "MS", "Daily wear": "MS"},
    "Earrings": {"Jhumkas": "ER", "Studs": "ER", "Chandbali": "ER", "Danglers": "ER"},
    "Rings": {"Diamond-look / AD rings": "RG", "Adjustable rings": "RG"},
    "Accessories": {"Jewellery pouches and boxes": "AC", "Care kits": "AC"},
}
STYLES = {
    "Rajwadi",
    "South Indian / temple",
    "Kundan-Polki",
    "Moissanite / AD",
    "Gram gold / micro-polish",
    "Anti-tarnish",
}
OCCASIONS = {
    "Bridal & wedding",
    "Festive",
    "Daily wear & office",
    "Party & kitty",
    "Gifting",
}
FINISHES = {
    "Gold plated",
    "1-gram gold / micro-polish",
    "Antique / matte",
    "Rose gold",
    "Rhodium / silver tone",
    "Anti-tarnish",
}
STONES = {
    "Kundan",
    "Polki",
    "Moissanite",
    "AD / CZ",
    "Pearls",
    "Beads",
    "Meenakari",
    "Plain",
}
COLOURS = {
    "Red",
    "Green",
    "White",
    "Pink",
    "Blue",
    "Multi",
    "Gold tone",
    "Silver tone",
    "Rose gold tone",
    "Antique gold tone",
}
SIZES = {"2.2", "2.4", "2.6", "2.8", "2.10", "Adjustable", "Free size"}
YN = {"Y", "N"}

CODE_RE = re.compile(r"^SJ-([A-Z]{2})-(\d{4})(-[\w.]+)?$")
HANDLE_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
YOUTUBE_RE = re.compile(
    r"^https://(www\.)?(youtube\.com/(watch\?v=|shorts/)|youtu\.be/)[\w-]{6,}"
)
# Words that would make an imitation piece sound like real metal (PD-07, CLAUDE.md rule 19).
BANNED_CLAIMS = re.compile(
    r"\b(real gold|pure gold|solid gold|real silver|pure silver|sterling|hallmark(ed)?|bis|916|22k|22 ?kt|18k|925|huid)\b",
    re.IGNORECASE,
)
METAL_WORD = re.compile(r"\b(gold|silver)\b", re.IGNORECASE)
METAL_OK_CONTEXT = re.compile(
    r"\b(gold|silver)[- ]?(plated|plating|tone|toned|look|polish)\b|\bgram[- ]gold\b|\brose gold\b",
    re.IGNORECASE,
)


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def split(value):
    return [v.strip() for v in value.split("|") if v.strip()]


def check_row(n, row, image_dir, seen_codes, seen_handles):
    errs, warns = [], []
    E = lambda m: errs.append(m)
    W = lambda m: warns.append(m)

    code = row["product_code"].strip()
    m = CODE_RE.match(code)
    if not m:
        E(f"product_code '{code}' doesn't match SJ-XX-0000 (optional variant suffix)")
    if code in seen_codes:
        E(f"product_code '{code}' is used twice")
    seen_codes.add(code)

    name = row["name"].strip()
    if not (3 <= len(name) <= 80):
        E("name must be 3-80 characters")
    if re.search(r"#|\b\d{10}\b|whatsapp", name, re.IGNORECASE):
        E("name must not contain hashtags, phone numbers or 'WhatsApp'")

    handle = row["handle"].strip()
    expected = f"{slugify(name)}-{code.lower()}" if code else ""
    if not HANDLE_RE.match(handle):
        E("handle must be lowercase letters, numbers and single hyphens")
    elif handle != expected:
        W(f"handle '{handle}' differs from the suggested '{expected}'")
    if handle in seen_handles:
        E(f"handle '{handle}' is used twice")
    seen_handles.add(handle)

    cat, sub = row["category"].strip(), row["sub_category"].strip()
    if cat not in CATEGORIES:
        E(f"category '{cat}' not in the list")
    elif sub not in CATEGORIES[cat]:
        E(f"sub_category '{sub}' not allowed for '{cat}'")
    elif m and m.group(1) != CATEGORIES[cat][sub]:
        E(
            f"code prefix SJ-{m.group(1)} doesn't match sub-category (expected SJ-{CATEGORIES[cat][sub]})"
        )

    for col, allowed, required in [
        ("styles", STYLES, False),
        ("occasions", OCCASIONS, True),
        ("stones", STONES, True),
        ("colour", COLOURS, True),
    ]:
        vals = split(row[col])
        if required and not vals:
            E(f"{col} is required")
        for v in vals:
            if v not in allowed:
                E(f"{col} value '{v}' not in the list")
    if row["finish_plating"].strip() not in FINISHES:
        E(f"finish_plating '{row['finish_plating']}' not in the list")
    for col in [
        "base_metal",
        "set_contents",
        "net_quantity",
        "maker_or_importer_name_address",
        "description",
        "care_notes",
    ]:
        if not row[col].strip():
            E(f"{col} is required")

    try:
        w = float(row["weight_g"])
        if not math.isfinite(w) or w <= 0 or round(w, 1) != w:
            E("weight_g must be a positive number with at most 1 decimal")
    except ValueError:
        E("weight_g must be a number")

    sizes = split(row["size_options"])
    for s in sizes:
        if s not in SIZES:
            E(f"size '{s}' not in the list")
    stock = row["stock_qty"].strip()
    if sizes and len(sizes) > 1:
        entries = [p.split(":", 1) for p in split(stock) if ":" in p]
        pairs = dict(entries)
        if (
            len(entries) != len(split(stock))
            or len(entries) != len(pairs)
            or set(pairs) != set(sizes)
            or not all(v.isdigit() for v in pairs.values())
        ):
            E(
                "stock_qty must be 'size:qty' for every size in size_options, e.g. 2.4:3|2.6:5"
            )
    elif not stock.isdigit():
        E("stock_qty must be a whole number (0 or more)")

    for col in ["anti_tarnish", "returnable", "real_metal"]:
        if row[col].strip() not in YN:
            E(f"{col} must be Y or N")
    if row["real_metal"].strip() == "Y":
        E("real_metal = Y can't be imported until the Phase 3 real-metal module exists")
    if cat == "Earrings" and row["returnable"].strip() == "Y":
        E(
            "earrings must be returnable = N (hygiene rule; damage claims are still covered)"
        )
    mto = row["made_to_order_days"].strip()
    if mto:
        if not mto.isdigit() or not (1 <= int(mto) <= 60):
            E("made_to_order_days must be blank or 1-60")
        elif row["returnable"].strip() == "Y":
            E("made-to-order pieces must be returnable = N")

    try:
        mrp, price = int(row["mrp_inr"]), int(row["selling_price_inr"])
        if mrp <= 0 or price <= 0:
            E("prices must be positive")
        if price > mrp:
            E("selling_price_inr must be ≤ mrp_inr")
        if mrp >= 200000:
            W("price ≥ ₹2,00,000: PAN rules apply; check this is intended")
    except ValueError:
        E("mrp_inr and selling_price_inr must be whole rupees, without ₹ or commas")

    if row["hsn"].strip() != "7117":
        W(f"hsn '{row['hsn']}' isn't 7117 (imitation jewellery); CA to confirm")
    if row["gst_percent"].strip() != "3":
        W(f"gst_percent '{row['gst_percent']}' isn't 3; CA to confirm")
    if not row["country_of_origin"].strip():
        E("country_of_origin is required (Legal Metrology)")

    images = split(row["image_files"])
    img_re = re.compile(rf"^{re.escape(code)}_\d{{2}}\.(jpg|jpeg|png|webp)$")
    if not images:
        E("at least one image is required")
    elif len(images) < 5:
        W(f"only {len(images)} images; 5-8 are needed before 'ready'")
    for i, f in enumerate(images, 1):
        if not img_re.match(f):
            E(f"image '{f}' must be named {code}_01.jpg, {code}_02.jpg …")
        if image_dir and not os.path.exists(os.path.join(image_dir, f)):
            E(f"image file '{f}' not found in {image_dir}")

    video = row["video_url"].strip()
    if not video:
        W("no video_url (PD-02 needs a video before 'ready')")
    elif not YOUTUBE_RE.match(video):
        E("video_url must be a YouTube link")

    if len(row["seo_title"]) > 60:
        E("seo_title must be ≤ 60 characters")
    if len(row["seo_description"]) > 160:
        E("seo_description must be ≤ 160 characters")

    text = " ".join(
        row[c]
        for c in ["name", "description", "seo_title", "seo_description", "set_contents"]
    )
    claim = BANNED_CLAIMS.search(
        " . ".join([text, row["base_metal"], row["closure"], row["care_notes"]])
    )
    if claim:
        E(f"claims real metal/hallmark: '{claim.group(0)}' (PD-07)")
    # Here a bare "silver" is a claim too. "German silver" has no silver in it
    metal = re.sub(r"\bgerman silver\b", "", row["base_metal"], flags=re.IGNORECASE)
    if any(
        not METAL_OK_CONTEXT.search(metal[max(0, m.start() - 6) : m.end() + 10])
        for m in METAL_WORD.finditer(metal)
    ):
        E(f"base_metal '{row['base_metal']}' claims real metal (PD-07)")
    for mm in METAL_WORD.finditer(text):
        window = text[max(0, mm.start() - 6) : mm.end() + 10]
        if not METAL_OK_CONTEXT.search(window):
            W(
                f"'{mm.group(0)}' used without 'plated'/'tone' nearby: check wording (PD-07)"
            )
            break
    return errs, warns


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    path = sys.argv[1]
    image_dir = None
    if "--images" in sys.argv:
        i = sys.argv.index("--images")
        if i + 1 >= len(sys.argv):
            print("ERROR: --images needs a folder name after it")
            sys.exit(2)
        image_dir = sys.argv[i + 1]
    with open(path, newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh, restval=None)
        missing = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
        extra = [c for c in (reader.fieldnames or []) if c not in COLUMNS]
        if missing or extra:
            print(f"ERROR header: missing {missing}, unknown {extra}")
            sys.exit(1)
        total_e = total_w = rows = 0
        seen_codes, seen_handles = set(), set()
        for n, row in enumerate(reader, start=2):
            rows += 1
            if None in row or any(row.get(c) is None for c in COLUMNS):
                print(
                    f"ERROR   row {n}: wrong number of cells (check for a missing or extra comma)"
                )
                total_e += 1
                continue
            errs, warns = check_row(n, row, image_dir, seen_codes, seen_handles)
            for e in errs:
                print(f"ERROR   row {n} {row['product_code']}: {e}")
            for w in warns:
                print(f"warning row {n} {row['product_code']}: {w}")
            total_e += len(errs)
            total_w += len(warns)
    print(f"\n{rows} rows checked: {total_e} errors, {total_w} warnings")
    sys.exit(1 if total_e else 0)


if __name__ == "__main__":
    main()
