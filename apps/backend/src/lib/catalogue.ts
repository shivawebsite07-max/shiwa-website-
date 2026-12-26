/**
 * Catalogue rules shared by the storefront, the backend and the admin (Phase 3; PRD §13, §18, Appendix D).
 *
 * This file is copied byte for byte to apps/backend/src/lib/catalogue.ts (a test compares them): change this one,
 * then copy it. It may import only Zod.
 *
 * It mirrors catalogue/README.md and catalogue/tools/validate_catalogue.py. Need a new filter value? Ask the
 * owner first, then add it here, in the README and in the Python checker.
 */
import { z } from "zod"

// ---------------------------------------------------------------------------------------------------------------
// Allowed values (PRD §13 "Filters and sorting on listing pages")
// ---------------------------------------------------------------------------------------------------------------

export const CODE_PREFIXES = ["NS", "KD", "BG", "CH", "PD", "MS", "ER", "RG", "AC"] as const
export type CodePrefix = (typeof CODE_PREFIXES)[number]

export const STYLES = [
  "Rajwadi",
  "South Indian / temple",
  "Kundan-Polki",
  "Moissanite / AD",
  "Gram gold / micro-polish",
  "Anti-tarnish",
] as const

export const OCCASIONS = [
  "Bridal & wedding",
  "Festive",
  "Daily wear & office",
  "Party & kitty",
  "Gifting",
] as const

export const FINISHES = [
  "Gold plated",
  "1-gram gold / micro-polish",
  "Antique / matte",
  "Rose gold",
  "Rhodium / silver tone",
  "Anti-tarnish",
] as const

export const STONES = [
  "Kundan",
  "Polki",
  "Moissanite",
  "AD / CZ",
  "Pearls",
  "Beads",
  "Meenakari",
  "Plain",
] as const

export const COLOURS = [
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
] as const

/** Bangle sizes in wearing order, then the sizes that fit everyone. */
export const SIZES = ["2.2", "2.4", "2.6", "2.8", "2.10", "Adjustable", "Free size"] as const
export type Size = (typeof SIZES)[number]
export const DEFAULT_SIZE: Size = "Free size"

export type SubCategory = { name: string; handle: string; prefix: CodePrefix | null }
export type Category = {
  name: string
  handle: string
  /** Bridal is filled by hand with products from other categories, so it has no code of its own. */
  curated: boolean
  subs: SubCategory[]
}

const sub = (name: string, handle: string, prefix: CodePrefix | null): SubCategory => ({
  name,
  handle,
  prefix,
})

/** PRD §13 "Main categories". Handles are the URL parts: /necklace-sets/rajwadi/ */
export const CATEGORY_TREE: Category[] = [
  {
    name: "Necklace Sets",
    handle: "necklace-sets",
    curated: false,
    subs: [
      sub("Rajwadi / Rajwada sets", "rajwadi", "NS"),
      sub("Rani Haar", "rani-haar", "NS"),
      sub("Long sets", "long-sets", "NS"),
      sub("Short & choker sets", "short-choker-sets", "NS"),
      sub("Kundan-Polki", "kundan-polki", "NS"),
      sub("Moissanite & AD sets", "moissanite-ad-sets", "NS"),
      sub("South Indian temple", "south-indian-temple", "NS"),
      sub("Layered (4-layer)", "layered", "NS"),
      sub("Kitty-party sets", "kitty-party-sets", "NS"),
      sub("Bead chokers", "bead-chokers", "NS"),
    ],
  },
  {
    name: "Bangles & Kadas",
    handle: "bangles-kadas",
    curated: false,
    subs: [
      sub("Rajwadi kadas", "rajwadi-kadas", "KD"),
      sub("Gram-gold bangles", "gram-gold-bangles", "BG"),
      sub("Micro-polish bangles", "micro-polish-bangles", "BG"),
      sub("Anti-tarnish bangles", "anti-tarnish-bangles", "BG"),
      sub("Bracelets", "bracelets", "BG"),
    ],
  },
  {
    name: "Chains & Pendants",
    handle: "chains-pendants",
    curated: false,
    subs: [
      sub("Daily-wear chains", "daily-wear-chains", "CH"),
      sub("Anti-tarnish adjustable chains", "anti-tarnish-adjustable-chains", "CH"),
      sub("Pendant sets", "pendant-sets", "PD"),
      sub("Diamond-look pendants", "diamond-look-pendants", "PD"),
    ],
  },
  {
    name: "Mangalsutra",
    handle: "mangalsutra",
    curated: false,
    subs: [
      sub("Long", "long-mangalsutra", "MS"),
      sub("Short", "short-mangalsutra", "MS"),
      sub("Daily wear", "daily-wear-mangalsutra", "MS"),
    ],
  },
  {
    name: "Earrings",
    handle: "earrings",
    curated: false,
    subs: [
      sub("Jhumkas", "jhumkas", "ER"),
      sub("Studs", "studs", "ER"),
      sub("Chandbali", "chandbali", "ER"),
      sub("Danglers", "danglers", "ER"),
    ],
  },
  {
    name: "Rings",
    handle: "rings",
    curated: false,
    subs: [
      sub("Diamond-look / AD rings", "diamond-look-ad-rings", "RG"),
      sub("Adjustable rings", "adjustable-rings", "RG"),
    ],
  },
  {
    name: "Bridal",
    handle: "bridal",
    curated: true,
    subs: [
      sub("Complete bridal sets", "complete-bridal-sets", null),
      sub("Maang tikka", "maang-tikka", null),
      sub("Bridal bangles", "bridal-bangles", null),
    ],
  },
  {
    name: "Accessories",
    handle: "accessories",
    curated: false,
    subs: [
      sub("Jewellery pouches and boxes", "jewellery-pouches-boxes", "AC"),
      sub("Care kits", "care-kits", "AC"),
    ],
  },
]

/** The sub-category a sheet row names, or undefined. Bridal is curated by hand, so it can't be a row's category. */
export function findSubCategory(category: string, subCategory: string): SubCategory | undefined {
  return CATEGORY_TREE.find((c) => !c.curated && c.name === category)?.subs.find(
    (s) => s.name === subCategory,
  )
}

/** Words shown on every imitation piece (PD-07). Editable per product. */
export const DEFAULT_DISCLOSURE_LINE = "Gold-plated imitation jewellery. Not real gold."
export const DEFAULT_HSN = "7117"
/** 3% in basis points (hundredths of a percent). CA to confirm (decision Q13). */
export const DEFAULT_GST_RATE_BP = 300

/** The honest line for a finish: a rhodium piece is not "gold-plated" (CLAUDE.md rule 19). */
export function disclosureLineFor(finish: string): string {
  return finish === "Rhodium / silver tone"
    ? "Silver-tone imitation jewellery. Not real silver."
    : DEFAULT_DISCLOSURE_LINE
}

// ---------------------------------------------------------------------------------------------------------------
// Product codes and URLs (PRD §13)
// ---------------------------------------------------------------------------------------------------------------

/** Dummy data uses 9001 and up, so the "next code" counter never gives these out. */
export const FIRST_DUMMY_NUMBER = 9000
const PREFIX_GROUP = CODE_PREFIXES.join("|")
export const PRODUCT_CODE_PATTERN = new RegExp(`^SJ-(${PREFIX_GROUP})-(\\d{4})$`)

export type ProductCodeParts = { prefix: CodePrefix; number: number }

/** Reads an exact code, "SJ-NS-0142". Returns null for anything else. */
export function readProductCode(code: string): ProductCodeParts | null {
  const match = PRODUCT_CODE_PATTERN.exec(code)
  if (!match || match[2] === "0000") return null
  return { prefix: match[1] as CodePrefix, number: Number(match[2]) }
}

export function formatProductCode(prefix: CodePrefix, number: number): string {
  if (!Number.isInteger(number) || number < 1 || number > 9999) {
    throw new RangeError(`Product number must be 1-9999: ${number}`)
  }
  return `SJ-${prefix}-${String(number).padStart(4, "0")}`
}

export type CodeQuery = {
  /** null when only the number was typed ("0142") */
  prefix: CodePrefix | null
  /** always 4 digits */
  number: string
  /** the full code, when the type is known */
  code: string | null
  /** variant suffix, e.g. "2.6" */
  suffix: string | null
}

const TYPED_CODE = new RegExp(
  `^(?:SJ-?)?(?:(${PREFIX_GROUP})-?)?(\\d{1,4})(?:-(2\\.(?:2|4|6|8|10)|ADJ|FREE))?$`,
)

/**
 * Understands a code the way people type it: "0142", "sj-ns-0142", "SJ NS 0142", "ns142", "#0142".
 * A bare number must have 4 digits, so a search for "100" or "22" stays a normal search. Null if it isn't a code.
 */
export function parseCodeQuery(text: string): CodeQuery | null {
  const cleaned = text
    .trim()
    .toUpperCase()
    .replace(/^#/, "")
    .replace(/[\s_\u2010-\u2015-]+/g, "-")
  const match = TYPED_CODE.exec(cleaned)
  if (!match) return null
  const digits = match[2] as string
  const prefix = (match[1] as CodePrefix | undefined) ?? null
  if (!prefix && digits.length !== 4) return null
  const number = digits.padStart(4, "0")
  if (number === "0000") return null
  return {
    prefix,
    number,
    code: prefix ? `SJ-${prefix}-${number}` : null,
    suffix: match[3] ?? null,
  }
}

/** Variant code suffix: "2.6" for a bangle size, ADJ / FREE for the sizes that are words. */
export function sizeSuffix(size: Size): string {
  if (size === "Adjustable") return "ADJ"
  if (size === "Free size") return "FREE"
  return size
}

/** SKU of a variant: the bare code when the product has one size, else code + suffix (SJ-BG-0310-2.6). */
export function variantSku(code: string, size: Size, sizeCount: number): string {
  return sizeCount > 1 ? `${code}-${sizeSuffix(size)}` : code
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** "Rajwadi Rani Haar Set" + SJ-NS-0142 → rajwadi-rani-haar-set-sj-ns-0142 */
export function productHandle(name: string, code: string): string {
  const slug = slugify(name)
  return slug ? `${slug}-${code.toLowerCase()}` : code.toLowerCase()
}

export const HANDLE_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

export const productPath = (handle: string): string => `/product/${handle}/`
export const categoryPath = (handles: string[]): string => `/${handles.join("/")}/`

/**
 * Handles that a top-level category can't use, because the storefront has its own page there.
 * PRD §13 sitemap.
 */
export const RESERVED_TOP_LEVEL = [
  "product",
  "search",
  "cart",
  "checkout",
  "account",
  "login",
  "wishlist",
  "track-order",
  "blog",
  "api",
  "collections",
] as const

// ---------------------------------------------------------------------------------------------------------------
// Countries, videos, wording
// ---------------------------------------------------------------------------------------------------------------

export type Country = { code: string; name: string }
let countries: Map<string, Country> | undefined

/** "India", "IN" or "in" → { code: "IN", name: "India" }. Null if it isn't a country. */
export function findCountry(text: string): Country | null {
  if (!countries) {
    countries = new Map()
    const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" })
    // Codes the display-name data knows but that are not countries of origin
    const notCountries = new Set(["EU", "EZ", "UN", "XA", "XB", "ZZ", "QO"])
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b)
        const name = names.of(code)
        // Old codes (e.g. "BU" for Myanmar) come back under the current name; skip them
        if (!name || notCountries.has(code) || new Intl.Locale(`und-${code}`).region !== code)
          continue
        const country = { code, name }
        countries.set(code.toLowerCase(), country)
        countries.set(name.toLowerCase(), country)
      }
    }
  }
  return countries.get(text.trim().toLowerCase()) ?? null
}

/** Video id of a YouTube link (watch, shorts or youtu.be). Null for any other site or a broken link. */
export function youtubeVideoId(link: string): string | null {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null
  const host = url.hostname.replace(/^(www|m)\./, "")
  let id: string | null | undefined
  if (host === "youtu.be") id = url.pathname.slice(1)
  else if (host === "youtube.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v")
    else id = /^\/shorts\/([^/]+)\/?$/.exec(url.pathname)?.[1]
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null
}

/** Words that would make an imitation piece sound like real metal (PD-07, CLAUDE.md rule 19). */
const BANNED_CLAIMS =
  /\b(real gold|pure gold|solid gold|real silver|pure silver|sterling|hallmark(ed)?|bis|916|22k|22 ?kt|18k|925|huid)\b/i
const METAL_WORD = /\b(gold|silver)\b/gi
const METAL_OK_CONTEXT =
  /\b(gold|silver)[- ]?(plated|plating|tone|toned|look|polish)\b|\bgram[- ]gold\b|\brose gold\b/i

/** The banned claim found in a text, or null. The disclosure line itself ("Not real gold") is not checked. */
export function findBannedClaim(text: string): string | null {
  return BANNED_CLAIMS.exec(text)?.[0] ?? null
}

/**
 * The claim in a base metal, or null. Here a bare "silver" is a claim too (rule 19). "German silver" has no silver in it; that is what the alloy
 * is called in India.
 */
export function findMetalClaim(baseMetal: string): string | null {
  const claim = findBannedClaim(baseMetal)
  if (claim) return claim
  return hasBareMetalWord(baseMetal.replace(/\bgerman silver\b/gi, "")) ? baseMetal : null
}

/** What is wrong with a disclosure line, or null. It must say "imitation", and "real gold" only after "not". */
export function disclosureProblem(line: string): string | null {
  if (!/\bimitation\b/i.test(line)) return 'must say that the piece is "imitation" (PD-07)'
  const claim = findBannedClaim(line.replace(/\bnot (?:real|pure|solid) (?:gold|silver)\b/gi, ""))
  return claim ? `claims real metal or a hallmark: "${claim}" (PD-07)` : null
}

/** True if "gold" or "silver" stands without "plated" / "tone" next to it (a warning, not an error). */
export function hasBareMetalWord(text: string): boolean {
  for (const match of text.matchAll(METAL_WORD)) {
    const around = text.slice(Math.max(0, match.index - 6), match.index + match[0].length + 10)
    if (!METAL_OK_CONTEXT.test(around)) return true
  }
  return false
}

// ---------------------------------------------------------------------------------------------------------------
// The product sheet (Appendix D; columns as in catalogue/product-template.csv)
// ---------------------------------------------------------------------------------------------------------------

export const SHEET_COLUMNS = [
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
] as const
export type SheetColumn = (typeof SHEET_COLUMNS)[number]
export type SheetRow = Record<SheetColumn, string>

export type ProductInput = {
  code: string
  handle: string
  name: string
  category: string
  subCategory: string
  variantGroup: string | null
  styles: string[]
  occasions: string[]
  finish: string
  baseMetal: string
  stones: string[]
  colours: string[]
  setContents: string
  netQuantity: string
  /** 112.5 g = 1125 */
  weightDecigrams: number
  dimensions: string | null
  closure: string | null
  sizes: { size: Size; stock: number }[]
  antiTarnish: boolean
  mrpPaise: number
  pricePaise: number
  hsn: string
  gstRateBp: number
  country: Country
  makerImporter: string
  returnable: boolean
  madeToOrderDays: number | null
  images: string[]
  videoUrl: string | null
  description: string
  careNotes: string
  seoTitle: string | null
  seoDescription: string | null
}

export const splitList = (value: string): string[] =>
  value
    .split("|")
    .map((v) => v.trim())
    .filter(Boolean)

/** Whole rupees or rupees with paise ("2499", "2499.50") → paise, without floating point. Null if not a price. */
function rupeesToPaise(text: string): number | null {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"))
}

/** "112.5" → 1125 (tenths of a gram). Null if it isn't a positive number with at most 1 decimal. */
export function gramsToDecigrams(text: string): number | null {
  const match = /^(\d{1,5})(?:\.(\d)0*)?$/.exec(text.trim())
  if (!match) return null
  const value = Number(match[1]) * 10 + Number(match[2] ?? "0")
  return value > 0 ? value : null
}

export const decigramsToGrams = (value: number): string =>
  value % 10 === 0 ? String(value / 10) : `${Math.floor(value / 10)}.${value % 10}`

/** "3" → 300, "0.25" → 25. */
function percentToBasisPoints(text: string): number | null {
  const value = rupeesToPaise(text)
  return value !== null && value <= 10_000 ? value : null
}

const cell = z
  .string()
  .max(5000)
  .transform((v) => v.trim())

const rawRow = z
  .object(
    Object.fromEntries(SHEET_COLUMNS.map((c) => [c, cell])) as Record<SheetColumn, typeof cell>,
  )
  .strict()

/**
 * One sheet row (all cells as text) → a checked product. Every problem in the row is reported at once; the
 * issue's path is the column name. The same checks as catalogue/tools/validate_catalogue.py.
 */
export const sheetRowSchema = rawRow.transform((row, ctx): ProductInput => {
  const fail = (column: SheetColumn, message: string) => {
    ctx.addIssue({ code: "custom", path: [column], message })
  }
  const required = (column: SheetColumn) => {
    if (!row[column]) fail(column, "is required")
    return row[column]
  }
  const list = (column: SheetColumn, allowed: readonly string[], needed: boolean) => {
    const values = splitList(row[column])
    if (needed && values.length === 0) fail(column, "is required")
    for (const value of values) {
      if (!allowed.includes(value)) fail(column, `"${value}" is not in the list`)
    }
    if (new Set(values).size !== values.length) fail(column, "has the same value twice")
    // Kept in the fixed list order, so the order typed in the sheet never counts as a change
    return allowed.filter((value) => values.includes(value))
  }
  const yesNo = (column: SheetColumn) => {
    if (row[column] !== "Y" && row[column] !== "N") fail(column, "must be Y or N")
    return row[column] === "Y"
  }

  const code = row.product_code
  const parts = readProductCode(code)
  if (!parts) {
    fail("product_code", `"${code}" must look like SJ-NS-0142 (types: ${CODE_PREFIXES.join(", ")})`)
  }

  const name = row.name
  if (name.length < 3 || name.length > 80) fail("name", "must be 3-80 characters")
  if (/#|\b\d{10}\b|whatsapp/i.test(name)) {
    fail("name", "must not contain hashtags, phone numbers or 'WhatsApp'")
  }

  const handle = row.handle || (parts ? productHandle(name, code) : "")
  if (!HANDLE_PATTERN.test(handle)) {
    fail("handle", "must be lowercase letters, numbers and single hyphens")
  } else if (parts && !handle.endsWith(code.toLowerCase())) {
    fail("handle", `must end with the code: ${productHandle(name, code)}`)
  }

  const subCategory = findSubCategory(row.category, row.sub_category)
  if (!CATEGORY_TREE.some((c) => !c.curated && c.name === row.category)) {
    fail("category", `"${row.category}" is not in the list`)
  } else if (!subCategory) {
    fail("sub_category", `"${row.sub_category}" is not allowed for "${row.category}"`)
  } else if (parts && subCategory.prefix !== parts.prefix) {
    fail("product_code", `must start with SJ-${subCategory.prefix}- for "${row.sub_category}"`)
  }

  const variantGroup = row.variant_group || null
  if (variantGroup && !HANDLE_PATTERN.test(variantGroup)) {
    fail("variant_group", "must be lowercase letters, numbers and single hyphens")
  }

  const styles = list("styles", STYLES, false)
  const occasions = list("occasions", OCCASIONS, true)
  const stones = list("stones", STONES, true)
  const colours = list("colour", COLOURS, true)
  if (!(FINISHES as readonly string[]).includes(row.finish_plating)) {
    fail("finish_plating", `"${row.finish_plating}" is not in the list`)
  }

  const weightDecigrams = gramsToDecigrams(row.weight_g)
  if (weightDecigrams === null) {
    fail("weight_g", "must be a positive number with at most 1 decimal")
  }

  // Sizes and stock
  const sizeNames = list("size_options", SIZES, false) as Size[]
  if (sizeNames.length === 0) sizeNames.push(DEFAULT_SIZE)
  const stock = new Map<string, number>()
  if (sizeNames.length > 1) {
    const entries = splitList(row.stock_qty).map((entry) => /^([^:]+):(\d{1,5})$/.exec(entry))
    for (const entry of entries) {
      if (entry) stock.set((entry[1] as string).trim(), Number(entry[2]))
    }
    const complete = sizeNames.every((size) => stock.has(size))
    if (
      !complete ||
      entries.some((entry) => !entry) ||
      stock.size !== entries.length ||
      stock.size !== sizeNames.length
    ) {
      fail("stock_qty", "must give a number for every size, e.g. 2.4:3|2.6:5")
    }
  } else if (/^\d{1,5}$/.test(row.stock_qty)) {
    stock.set(sizeNames[0] as string, Number(row.stock_qty))
  } else {
    fail("stock_qty", "must be a whole number (0 or more)")
  }

  // Money: whole paise only (CLAUDE.md rule 1)
  const mrpPaise = rupeesToPaise(row.mrp_inr)
  const pricePaise = rupeesToPaise(row.selling_price_inr)
  if (!mrpPaise) fail("mrp_inr", "must be an amount in rupees above 0, without ₹ or commas")
  if (!pricePaise) {
    fail("selling_price_inr", "must be an amount in rupees above 0, without ₹ or commas")
  }
  if (mrpPaise && pricePaise && pricePaise > mrpPaise) {
    fail("selling_price_inr", "must not be more than the MRP")
  }

  if (!/^\d{4}(\d{2}){0,2}$/.test(row.hsn)) fail("hsn", "must be 4, 6 or 8 digits (7117)")
  const gstRateBp = percentToBasisPoints(row.gst_percent)
  if (gstRateBp === null) fail("gst_percent", "must be a percentage such as 3")
  const country = findCountry(row.country_of_origin)
  if (!row.country_of_origin) fail("country_of_origin", "is required (Legal Metrology)")
  else if (!country) fail("country_of_origin", `"${row.country_of_origin}" is not a country name`)

  const antiTarnish = yesNo("anti_tarnish")
  const returnable = yesNo("returnable")
  if (yesNo("real_metal")) {
    fail("real_metal", "Y can't be imported until the real-metal rules are built (decision Q9)")
  }
  if (row.category === "Earrings" && returnable) {
    fail("returnable", "must be N for earrings (hygiene; damage claims are still covered)")
  }
  let madeToOrderDays: number | null = null
  if (row.made_to_order_days) {
    madeToOrderDays = /^\d{1,2}$/.test(row.made_to_order_days) ? Number(row.made_to_order_days) : 0
    if (madeToOrderDays < 1 || madeToOrderDays > 60) {
      fail("made_to_order_days", "must be blank or 1-60")
    }
    if (returnable) fail("returnable", "must be N for made-to-order pieces")
  }

  const images = splitList(row.image_files)
  if (images.length === 0) fail("image_files", "at least one photo is required")
  if (images.length > 12) fail("image_files", "at most 12 photos")
  if (parts) {
    const pattern = new RegExp(`^${code}_\\d{2}\\.(jpg|jpeg|png|webp)$`)
    for (const image of images) {
      if (!pattern.test(image)) {
        fail("image_files", `"${image}" must be named ${code}_01.jpg, ${code}_02.jpg …`)
      }
    }
  }
  const imageNumbers = images.map((image) => imageNumber(image))
  if (new Set(imageNumbers).size !== imageNumbers.length) {
    fail("image_files", "uses the same photo number twice")
  }

  const videoUrl = row.video_url || null
  if (videoUrl && !youtubeVideoId(videoUrl)) fail("video_url", "must be a YouTube link")

  if (row.seo_title.length > 60) fail("seo_title", "must be 60 characters or less")
  if (row.seo_description.length > 160) fail("seo_description", "must be 160 characters or less")

  for (const column of [
    "name",
    "description",
    "seo_title",
    "seo_description",
    "set_contents",
    "base_metal",
    "closure",
    "care_notes",
  ] as const) {
    const find = column === "base_metal" ? findMetalClaim : findBannedClaim
    const claim = find(row[column])
    if (claim) fail(column, `claims real metal or a hallmark: "${claim}" (PD-07)`)
  }

  return {
    code,
    handle,
    name,
    category: row.category,
    subCategory: row.sub_category,
    variantGroup,
    styles,
    occasions,
    finish: row.finish_plating,
    baseMetal: required("base_metal"),
    stones,
    colours,
    setContents: required("set_contents"),
    netQuantity: required("net_quantity"),
    weightDecigrams: weightDecigrams ?? 0,
    dimensions: row.dimensions || null,
    closure: row.closure || null,
    sizes: sizeNames.map((size) => ({ size, stock: stock.get(size) ?? 0 })),
    antiTarnish,
    mrpPaise: mrpPaise ?? 0,
    pricePaise: pricePaise ?? 0,
    hsn: row.hsn,
    gstRateBp: gstRateBp ?? 0,
    country: country ?? { code: "", name: "" },
    makerImporter: required("maker_or_importer_name_address"),
    returnable,
    madeToOrderDays,
    images: [...images].sort((a, b) => imageNumber(a) - imageNumber(b)),
    videoUrl,
    description: required("description"),
    careNotes: required("care_notes"),
    seoTitle: row.seo_title || null,
    seoDescription: row.seo_description || null,
  }
})

/** SJ-NS-0142_03.jpg → 3 (the photo order) */
export function imageNumber(fileName: string): number {
  return Number(/_(\d{2})\.\w+$/.exec(fileName)?.[1] ?? "0")
}

/** Things worth a second look that don't stop an import. */
export function sheetRowWarnings(product: ProductInput): string[] {
  const warnings: string[] = []
  if (product.handle !== productHandle(product.name, product.code)) {
    warnings.push(
      `handle differs from the suggested "${productHandle(product.name, product.code)}"`,
    )
  }
  if (product.images.length < 5) {
    warnings.push(`only ${product.images.length} photos; 5-8 are needed before "ready"`)
  }
  if (!product.videoUrl) warnings.push("no video link (PD-02 needs one before “ready”)")
  if (product.hsn !== DEFAULT_HSN) warnings.push(`HSN ${product.hsn} isn't 7117: CA to confirm`)
  if (product.gstRateBp !== DEFAULT_GST_RATE_BP) warnings.push("GST isn't 3%: CA to confirm")
  if (product.mrpPaise >= 2_00_000_00) warnings.push("MRP is ₹2,00,000 or more: PAN rules apply")
  const text = [product.name, product.description, product.seoTitle, product.seoDescription]
  if (hasBareMetalWord(text.filter(Boolean).join(" . "))) {
    warnings.push("“gold” or “silver” without “plated” or “tone” nearby: check the wording (PD-07)")
  }
  return warnings
}

const yn = (value: boolean): string => (value ? "Y" : "N")
const paiseToRupees = (paise: number): string =>
  paise % 100 === 0
    ? String(paise / 100)
    : `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`

/** A product → its sheet row. The exact opposite of `sheetRowSchema`, so export → import changes nothing. */
export function toSheetRow(product: ProductInput): SheetRow {
  const [first] = product.sizes
  return {
    product_code: product.code,
    handle: product.handle,
    name: product.name,
    category: product.category,
    sub_category: product.subCategory,
    variant_group: product.variantGroup ?? "",
    styles: product.styles.join("|"),
    occasions: product.occasions.join("|"),
    finish_plating: product.finish,
    base_metal: product.baseMetal,
    stones: product.stones.join("|"),
    colour: product.colours.join("|"),
    set_contents: product.setContents,
    net_quantity: product.netQuantity,
    weight_g: decigramsToGrams(product.weightDecigrams),
    dimensions: product.dimensions ?? "",
    closure: product.closure ?? "",
    size_options: product.sizes.map((s) => s.size).join("|"),
    anti_tarnish: yn(product.antiTarnish),
    mrp_inr: paiseToRupees(product.mrpPaise),
    selling_price_inr: paiseToRupees(product.pricePaise),
    stock_qty:
      product.sizes.length > 1
        ? product.sizes.map((s) => `${s.size}:${s.stock}`).join("|")
        : String(first?.stock ?? 0),
    hsn: product.hsn,
    gst_percent: paiseToRupees(product.gstRateBp),
    country_of_origin: product.country.name,
    maker_or_importer_name_address: product.makerImporter,
    returnable: yn(product.returnable),
    made_to_order_days: product.madeToOrderDays === null ? "" : String(product.madeToOrderDays),
    real_metal: "N",
    image_files: product.images.join("|"),
    video_url: product.videoUrl ?? "",
    description: product.description,
    care_notes: product.careNotes,
    seo_title: product.seoTitle ?? "",
    seo_description: product.seoDescription ?? "",
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Discounts
// ---------------------------------------------------------------------------------------------------------------

/** "% off" against the MRP, always rounded down so it never promises more than the customer gets. */
export function discountPercent(pricePaise: number, mrpPaise: number): number {
  if (mrpPaise <= 0 || pricePaise >= mrpPaise) return 0
  return Number((BigInt(mrpPaise - pricePaise) * BigInt(100)) / BigInt(mrpPaise))
}
