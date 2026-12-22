/** What the jewellery form holds (all text) and how it becomes the API's input. No React here, so it is tested. */
import {
  DEFAULT_GST_RATE_BP,
  DEFAULT_HSN,
  decigramsToGrams,
  disclosureLineFor,
  findCountry,
  gramsToDecigrams,
} from "../../lib/catalogue"
import { fromPaise, toPaise } from "../../lib/money"

export type VariantRow = {
  id: string
  title: string
  sku: string | null
  price_paise: number | null
  details: {
    size: string
    colour: string | null
    mrp_paise: number
    weight_dg: number | null
  } | null
}
export type Loaded = {
  product: { id: string; title: string; handle: string }
  details: Record<string, unknown> | null
  variants: VariantRow[]
}

export type Form = {
  product_code: string
  variant_group: string
  styles: string[]
  occasions: string[]
  finish_plating: string
  base_metal: string
  stones: string[]
  colours: string[]
  set_contents: string
  net_quantity_text: string
  weight: string
  dimensions_text: string
  closure: string
  anti_tarnish: boolean
  country: string
  maker_importer_name_address: string
  hsn: string
  gst_percent: string
  disclosure_line: string
  returnable: boolean
  made_to_order_days: string
  video_url: string
  care_notes: string
  seo_title: string
  seo_description: string
  is_bestseller: boolean
  featured_rank: string
  stock_buffer: string
  variants: {
    id: string
    title: string
    size: string
    colour: string
    mrp: string
    weight: string
  }[]
}

const words = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value)
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])

export function toForm({ details, variants }: Loaded): Form {
  const d = details ?? {}
  return {
    product_code: words(d.product_code),
    variant_group: words(d.variant_group),
    styles: list(d.styles),
    occasions: list(d.occasions),
    finish_plating: words(d.finish_plating),
    base_metal: words(d.base_metal),
    stones: list(d.stones),
    colours: list(d.colours),
    set_contents: words(d.set_contents),
    net_quantity_text: words(d.net_quantity_text),
    weight: d.weight_dg ? decigramsToGrams(Number(d.weight_dg)) : "",
    dimensions_text: words(d.dimensions_text),
    closure: words(d.closure),
    anti_tarnish: d.anti_tarnish === true,
    country: words(d.country_of_origin_code ?? "IN"),
    maker_importer_name_address: words(d.maker_importer_name_address),
    hsn: words(d.hsn ?? DEFAULT_HSN),
    // Hundredths of a percent, shown like money: 300 → "3"
    gst_percent: fromPaise(Number(d.gst_rate_bp ?? DEFAULT_GST_RATE_BP)).replace(/\.00$/, ""),
    disclosure_line: words(d.disclosure_line),
    returnable: d.returnable !== false,
    made_to_order_days: words(d.made_to_order_days),
    video_url: words(d.video_url),
    care_notes: words(d.care_notes),
    seo_title: words(d.seo_title),
    seo_description: words(d.seo_description),
    is_bestseller: d.is_bestseller === true,
    featured_rank: words(d.featured_rank),
    stock_buffer: words(d.stock_buffer),
    variants: variants.map((v) => ({
      id: v.id,
      title: v.title,
      size: v.details?.size ?? "",
      colour: v.details?.colour ?? "",
      mrp: v.details ? fromPaise(v.details.mrp_paise).replace(/\.00$/, "") : "",
      weight: v.details?.weight_dg ? decigramsToGrams(v.details.weight_dg) : "",
    })),
  }
}

/** Throws an Error with a message for the person filling in the form. The server checks everything again. */
export function toInput(form: Form) {
  const say = (text: string): never => {
    throw new Error(text)
  }
  const whole = (value: string, name: string) => {
    if (!value.trim()) return null
    return /^\d{1,6}$/.test(value.trim()) ? Number(value) : say(`${name}: use a whole number.`)
  }
  const grams = (value: string, name: string) =>
    gramsToDecigrams(value.trim()) ?? say(`${name}: use grams, for example 112.5.`)
  const hundredths = (value: string, name: string) => {
    try {
      return toPaise(value.trim())
    } catch {
      return say(`${name}: use a number with at most 2 decimals.`)
    }
  }
  const { weight, country, gst_percent, variants, ...same } = form
  return {
    details: {
      ...same,
      variant_group: form.variant_group.trim() || null,
      weight_dg: grams(weight, "Weight"),
      dimensions_text: form.dimensions_text || null,
      closure: form.closure || null,
      country_of_origin_code:
        findCountry(country.trim())?.code ?? say(`Country of origin: “${country}” isn't known.`),
      gst_rate_bp: hundredths(gst_percent, "GST"),
      disclosure_line: form.disclosure_line.trim() || disclosureLineFor(form.finish_plating),
      made_to_order_days: whole(form.made_to_order_days, "Made to order"),
      video_url: form.video_url || null,
      seo_title: form.seo_title || null,
      seo_description: form.seo_description || null,
      is_real_metal: false,
      featured_rank: whole(form.featured_rank, "Featured position"),
      stock_buffer: whole(form.stock_buffer, "Units kept for the shop"),
    },
    variants: variants.map((v) => ({
      variant_id: v.id,
      size: v.size || say(`Choose the size of “${v.title}”.`),
      colour: v.colour || null,
      mrp_paise: hundredths(v.mrp, `MRP of ${v.title}`),
      weight_dg: v.weight ? grams(v.weight, `Weight of ${v.title}`) : null,
    })),
  }
}
