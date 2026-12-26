import { describe, expect, it } from "vitest"
import * as c from "../catalogue"

const good: c.SheetRow = {
  product_code: "SJ-KD-9007",
  handle: "rajwadi-kada-pair-sj-kd-9007",
  name: "Rajwadi Kada Pair",
  category: "Bangles & Kadas",
  sub_category: "Rajwadi kadas",
  variant_group: "",
  styles: "Rajwadi",
  occasions: "Bridal & wedding|Festive",
  finish_plating: "Gold plated",
  base_metal: "Brass alloy",
  stones: "Kundan|AD / CZ",
  colour: "Red|Gold tone",
  set_contents: "2 kadas",
  net_quantity: "1 pair (2 pieces)",
  weight_g: "96.0",
  dimensions: "Width 2.5 cm",
  closure: "Screw opening",
  size_options: "2.4|2.6|2.8",
  anti_tarnish: "N",
  mrp_inr: "3299",
  selling_price_inr: "2399",
  stock_qty: "2.4:2|2.6:3|2.8:1",
  hsn: "7117",
  gst_percent: "3",
  country_of_origin: "India",
  maker_or_importer_name_address: "Packed and marketed by Shiva Jewel",
  returnable: "Y",
  made_to_order_days: "",
  real_metal: "N",
  image_files: [1, 2, 3, 4, 5].map((n) => `SJ-KD-9007_0${n}.jpg`).join("|"),
  video_url: "https://youtu.be/abcdefghijk",
  description: "A pair of broad Rajwadi kadas.",
  care_notes: "Keep away from water.",
  seo_title: "Rajwadi Kada Pair | Shiva Jewel",
  seo_description: "Imitation jewellery.",
}
const parse = (change: Partial<Record<c.SheetColumn, string>> = {}) =>
  c.sheetRowSchema.parse({ ...good, ...change })
/** Columns that a changed row complains about */
const problems = (change: Partial<Record<c.SheetColumn, string>>) => {
  const result = c.sheetRowSchema.safeParse({ ...good, ...change })
  return result.success ? [] : [...new Set(result.error.issues.map((i) => i.path.join(".")))].sort()
}

describe("product codes (PRD §13)", () => {
  it("reads and writes exact codes", () => {
    expect(c.readProductCode("SJ-NS-0142")).toEqual({ prefix: "NS", number: 142 })
    expect(c.formatProductCode("NS", 142)).toBe("SJ-NS-0142")
    for (const bad of ["SJ-XX-0142", "SJ-NS-142", "sj-ns-0142", "SJ-NS-0000", "SJ-NS-0142-2.6"]) {
      expect(c.readProductCode(bad)).toBeNull()
    }
    for (const bad of [0, 10_000, 1.5]) {
      expect(() => c.formatProductCode("NS", bad)).toThrow(RangeError)
    }
  })

  it.each([
    ["0142", { prefix: null, number: "0142", code: null, suffix: null }],
    ["#0142", { prefix: null, number: "0142", code: null, suffix: null }],
    ["sj-ns-0142", { prefix: "NS", number: "0142", code: "SJ-NS-0142", suffix: null }],
    ["SJ NS 0142", { prefix: "NS", number: "0142", code: "SJ-NS-0142", suffix: null }],
    ["  sjns0142 ", { prefix: "NS", number: "0142", code: "SJ-NS-0142", suffix: null }],
    ["ns 142", { prefix: "NS", number: "0142", code: "SJ-NS-0142", suffix: null }],
    ["SJ–NS–0142", { prefix: "NS", number: "0142", code: "SJ-NS-0142", suffix: null }],
    ["sj-bg-0310-2.6", { prefix: "BG", number: "0310", code: "SJ-BG-0310", suffix: "2.6" }],
    ["SJ BG 0310 2.10", { prefix: "BG", number: "0310", code: "SJ-BG-0310", suffix: "2.10" }],
  ])("understands %s", (typed, expected) => {
    expect(c.parseCodeQuery(typed)).toEqual(expected)
  })

  it.each([
    "",
    "142",
    "2.6",
    "jhumka",
    "xx 0142",
    "0000",
    "01425",
    "ns",
    "necklace 0142",
    "0142; DROP",
  ])("treats %j as a normal search", (typed) => {
    expect(c.parseCodeQuery(typed)).toBeNull()
  })

  it("builds variant codes", () => {
    expect(c.variantSku("SJ-BG-0310", "2.6", 3)).toBe("SJ-BG-0310-2.6")
    expect(c.variantSku("SJ-BG-0310", "Adjustable", 2)).toBe("SJ-BG-0310-ADJ")
    expect(c.variantSku("SJ-BG-0310", "Free size", 2)).toBe("SJ-BG-0310-FREE")
    expect(c.variantSku("SJ-BG-0310", "2.6", 1)).toBe("SJ-BG-0310")
  })
})

describe("URLs", () => {
  it("makes product and category paths", () => {
    expect(c.productHandle("Rajwadi Rani Haar Set", "SJ-NS-0142")).toBe(
      "rajwadi-rani-haar-set-sj-ns-0142",
    )
    expect(c.productHandle("झुमका", "SJ-ER-0001")).toBe("sj-er-0001")
    expect(c.slugify("  Été & Co. ")).toBe("ete-co")
    expect(c.productPath("a-sj-ns-0142")).toBe("/product/a-sj-ns-0142/")
    expect(c.categoryPath(["necklace-sets", "rajwadi"])).toBe("/necklace-sets/rajwadi/")
  })

  it("has 8 main categories with unique handles that never clash with a page of the site", () => {
    expect(c.CATEGORY_TREE).toHaveLength(8)
    const handles = c.CATEGORY_TREE.flatMap((cat) => [cat.handle, ...cat.subs.map((s) => s.handle)])
    expect(new Set(handles).size).toBe(handles.length)
    for (const handle of handles) expect(handle).toMatch(c.HANDLE_PATTERN)
    for (const cat of c.CATEGORY_TREE) expect(c.RESERVED_TOP_LEVEL).not.toContain(cat.handle)
  })

  it("finds the code type of a sub-category; Bridal is curated and has none", () => {
    expect(c.findSubCategory("Bangles & Kadas", "Rajwadi kadas")?.prefix).toBe("KD")
    expect(c.findSubCategory("Bridal", "Maang tikka")).toBeUndefined()
    expect(c.findSubCategory("Nope", "Maang tikka")).toBeUndefined()
  })
})

describe("countries and videos", () => {
  it("finds a country by name or code", () => {
    expect(c.findCountry("India")).toEqual({ code: "IN", name: "India" })
    expect(c.findCountry(" cn ")).toEqual({ code: "CN", name: "China" })
    for (const bad of ["Bharat", "", "ZZ", "EU"]) expect(c.findCountry(bad)).toBeNull()
  })

  it("accepts YouTube links only", () => {
    for (const link of [
      "https://youtu.be/abcdefghijk",
      "https://www.youtube.com/watch?v=abcdefghijk&t=5",
      "https://m.youtube.com/shorts/abcdefghijk",
    ]) {
      expect(c.youtubeVideoId(link)).toBe("abcdefghijk")
    }
    for (const link of [
      "nope",
      "http://youtu.be/abcdefghijk",
      "https://youtube.com.evil.test/watch?v=abcdefghijk",
      "https://user@youtube.com/watch?v=abcdefghijk",
      "https://youtube.com:8443/watch?v=abcdefghijk",
      "https://youtube.com/embed/abcdefghijk",
      "https://youtube.com/watch",
      "https://youtu.be/short",
      "https://vimeo.com/123",
    ]) {
      expect(c.youtubeVideoId(link)).toBeNull()
    }
  })
})

describe("honest wording (PD-07)", () => {
  it("finds banned claims and bare metal words", () => {
    expect(c.findBannedClaim("Made of Pure Gold")).toBe("Pure Gold")
    expect(c.findBannedClaim("gold-plated brass")).toBeNull()
  })

  it("rule 19: a base metal isn't gold or silver, and the disclosure line says what the piece is", () => {
    for (const metal of [
      "Brass alloy",
      "Gold-plated brass",
      "German silver",
      "Silver plated copper",
    ]) {
      expect(c.findMetalClaim(metal), metal).toBeNull()
    }
    for (const metal of ["Silver", "925 silver", "Gold and brass", "German silver and silver"]) {
      expect(c.findMetalClaim(metal), metal).not.toBeNull()
    }
    for (const finish of c.FINISHES) {
      expect(c.disclosureProblem(c.disclosureLineFor(finish)), finish).toBeNull()
    }
    expect(c.disclosureProblem("Imitation jewellery, not pure silver.")).toBeNull()
    expect(c.disclosureProblem("Real gold jewellery")).toContain("imitation")
    expect(c.disclosureProblem("Not imitation: pure gold")).toContain("pure gold")
    expect(c.disclosureProblem("Imitation of 22k jewellery")).toContain("22k")
  })

  it("the sheet: no claim in base metal, closure or care notes either", () => {
    for (const [column, text] of [
      ["base_metal", "Silver"],
      ["closure", "Sterling silver hook"],
      ["care_notes", "Hallmarked. Keep dry."],
    ] as const) {
      expect(problems({ [column]: text })).toEqual([column])
    }
    expect(c.hasBareMetalWord("gold-plated, silver tone, rose gold, 1-gram gold")).toBe(false)
    expect(c.hasBareMetalWord("a gold necklace")).toBe(true)
  })

  it("never calls a silver-tone piece gold-plated", () => {
    expect(c.disclosureLineFor("Gold plated")).toBe(
      "Gold-plated imitation jewellery. Not real gold.",
    )
    expect(c.disclosureLineFor("Rhodium / silver tone")).toBe(
      "Silver-tone imitation jewellery. Not real silver.",
    )
  })
})

describe("sheet rows (Appendix D)", () => {
  it("reads a good row", () => {
    expect(parse()).toMatchObject({
      code: "SJ-KD-9007",
      weightDecigrams: 960,
      mrpPaise: 329900,
      pricePaise: 239900,
      gstRateBp: 300,
      country: { code: "IN", name: "India" },
      sizes: [
        { size: "2.4", stock: 2 },
        { size: "2.6", stock: 3 },
        { size: "2.8", stock: 1 },
      ],
      madeToOrderDays: null,
      variantGroup: null,
    })
  })

  it("fills in what may be left blank", () => {
    const row = parse({
      handle: "",
      size_options: "",
      stock_qty: "4",
      dimensions: "",
      closure: "",
      seo_title: "",
      seo_description: "",
      video_url: "",
      variant_group: "kada-red-01",
      returnable: "N",
      made_to_order_days: "21",
      gst_percent: "0.25",
      selling_price_inr: "2399.50",
    })
    expect(row).toMatchObject({
      handle: "rajwadi-kada-pair-sj-kd-9007",
      sizes: [{ size: "Free size", stock: 4 }],
      variantGroup: "kada-red-01",
      madeToOrderDays: 21,
      gstRateBp: 25,
      pricePaise: 239950,
      seoTitle: null,
      videoUrl: null,
    })
    expect(c.toSheetRow(row)).toMatchObject({
      stock_qty: "4",
      made_to_order_days: "21",
      gst_percent: "0.25",
      selling_price_inr: "2399.50",
    })
  })

  it("export is the exact opposite of import", () => {
    const row = parse({ occasions: "Festive|Bridal & wedding", weight_g: "112.5" })
    const again = c.sheetRowSchema.parse(c.toSheetRow(row))
    expect(again).toEqual(row)
    expect(c.toSheetRow(again)).toEqual(c.toSheetRow(row))
    const { sizes: _sizes, ...rest } = row
    expect(c.toSheetRow({ ...rest, sizes: [] }).stock_qty).toBe("0")
  })

  it.each<[string, Partial<Record<c.SheetColumn, string>>, string[]]>([
    ["bad code", { product_code: "KD-9007", handle: "" }, ["handle", "product_code"]],
    ["wrong code type", { sub_category: "Bracelets" }, ["product_code"]],
    ["short name", { name: "ab" }, ["name"]],
    ["phone number in the name", { name: "Kada 9876543210" }, ["name"]],
    ["bad handle", { handle: "Bad Handle" }, ["handle"]],
    ["handle without the code", { handle: "rajwadi-kada" }, ["handle"]],
    ["unknown category", { category: "Shoes" }, ["category"]],
    ["curated category", { category: "Bridal", sub_category: "Maang tikka" }, ["category"]],
    ["unknown sub-category", { sub_category: "Nope" }, ["sub_category"]],
    ["bad group", { variant_group: "A B" }, ["variant_group"]],
    ["unknown style", { styles: "Retro" }, ["styles"]],
    ["no occasion", { occasions: "" }, ["occasions"]],
    ["same stone twice", { stones: "Kundan|Kundan" }, ["stones"]],
    ["unknown finish", { finish_plating: "Gold" }, ["finish_plating"]],
    ["weight with 2 decimals", { weight_g: "9.65" }, ["weight_g"]],
    ["zero weight", { weight_g: "0" }, ["weight_g"]],
    ["stock missing a size", { stock_qty: "2.4:2|2.6:3" }, ["stock_qty"]],
    ["stock without sizes", { stock_qty: "6" }, ["stock_qty"]],
    ["stock for a size twice", { stock_qty: "2.4:2|2.6:3|2.8:1|2.8:4" }, ["stock_qty"]],
    ["stock for an extra size", { stock_qty: "2.4:2|2.6:3|2.8:1|2.2:4" }, ["stock_qty"]],
    ["negative stock", { size_options: "2.4", stock_qty: "-1" }, ["stock_qty"]],
    ["MRP with a comma", { mrp_inr: "3,299" }, ["mrp_inr"]],
    ["free product", { selling_price_inr: "0" }, ["selling_price_inr"]],
    ["price as words", { selling_price_inr: "free" }, ["selling_price_inr"]],
    ["price above MRP", { selling_price_inr: "3300" }, ["selling_price_inr"]],
    ["bad HSN", { hsn: "71" }, ["hsn"]],
    ["GST over 100", { gst_percent: "101" }, ["gst_percent"]],
    ["GST as words", { gst_percent: "three" }, ["gst_percent"]],
    ["no country", { country_of_origin: "" }, ["country_of_origin"]],
    ["unknown country", { country_of_origin: "Jaipur" }, ["country_of_origin"]],
    ["yes instead of Y", { anti_tarnish: "yes" }, ["anti_tarnish"]],
    ["real metal", { real_metal: "Y" }, ["real_metal"]],
    ["made to order but returnable", { made_to_order_days: "5" }, ["returnable"]],
    [
      "made to order too long",
      { made_to_order_days: "61", returnable: "N" },
      ["made_to_order_days"],
    ],
    [
      "made to order as words",
      { made_to_order_days: "a week", returnable: "N" },
      ["made_to_order_days"],
    ],
    ["no photos", { image_files: "" }, ["image_files"]],
    ["photo of another product", { image_files: "SJ-NS-0001_01.jpg" }, ["image_files"]],
    ["photo number twice", { image_files: "SJ-KD-9007_01.jpg|SJ-KD-9007_01.png" }, ["image_files"]],
    [
      "13 photos",
      {
        image_files: Array.from(
          { length: 13 },
          (_, i) => `SJ-KD-9007_${String(i + 1).padStart(2, "0")}.jpg`,
        ).join("|"),
      },
      ["image_files"],
    ],
    ["not YouTube", { video_url: "https://example.com/v" }, ["video_url"]],
    ["long SEO title", { seo_title: "x".repeat(61) }, ["seo_title"]],
    ["long SEO text", { seo_description: "x".repeat(161) }, ["seo_description"]],
    ["no maker", { maker_or_importer_name_address: " " }, ["maker_or_importer_name_address"]],
    ["hallmark claim", { description: "BIS hallmark piece" }, ["description"]],
  ])("refuses: %s", (_name, change, columns) => {
    expect(problems(change)).toEqual(columns)
  })

  it("earrings can't be returned for a change of mind (decision 12, C5)", () => {
    const earring = {
      product_code: "SJ-ER-9015",
      handle: "",
      category: "Earrings",
      sub_category: "Jhumkas",
      image_files: "SJ-ER-9015_01.jpg",
    }
    expect(problems(earring)).toEqual(["returnable"])
    expect(problems({ ...earring, returnable: "N" })).toEqual([])
  })

  it("reads the photo number", () => {
    expect(c.imageNumber("SJ-NS-0142_03.jpg")).toBe(3)
    expect(c.imageNumber("photo.jpg")).toBe(0)
  })

  it("refuses unknown and missing columns", () => {
    expect(c.sheetRowSchema.safeParse({ ...good, extra: "x" }).success).toBe(false)
    const { hsn: _hsn, ...missing } = good
    expect(c.sheetRowSchema.safeParse(missing).success).toBe(false)
  })

  it("warns about things that don't stop an import", () => {
    expect(c.sheetRowWarnings(parse())).toEqual([])
    const warnings = c.sheetRowWarnings(
      parse({
        handle: "old-name-sj-kd-9007",
        image_files: "SJ-KD-9007_01.jpg",
        video_url: "",
        hsn: "711719",
        gst_percent: "5",
        mrp_inr: "250000",
        description: "A gold kada.",
      }),
    )
    expect(warnings).toHaveLength(7)
  })
})

describe("discount", () => {
  it("rounds down and is 0 without a discount", () => {
    expect(c.discountPercent(249900, 329900)).toBe(24)
    expect(c.discountPercent(2001, 4000)).toBe(49)
    expect(c.discountPercent(100, 100)).toBe(0)
    expect(c.discountPercent(200, 100)).toBe(0)
    expect(c.discountPercent(100, 0)).toBe(0)
  })
})
