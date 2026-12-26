/** Checks for jewellery details (CLAUDE.md rule 8), used by the service, the admin API and the import. */
import { z } from "@medusajs/framework/zod"

import {
  COLOURS,
  FINISHES,
  HANDLE_PATTERN,
  OCCASIONS,
  SIZES,
  STONES,
  STYLES,
  disclosureProblem,
  findBannedClaim,
  findCountry,
  findMetalClaim,
  readProductCode,
  youtubeVideoId,
} from "../../lib/catalogue"

const text = (max: number) => z.string().trim().min(1).max(max)
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => v || null)
/** Values from a fixed list, without repeats, kept in the list's own order. */
const fromList = (allowed: readonly string[], min: number) =>
  z
    .array(z.string().refine((v) => allowed.includes(v), "is not in the list"))
    .min(min)
    .transform((values) => allowed.filter((v) => values.includes(v)))
const honest = (value: string | null) => !value || !findBannedClaim(value)
const HONEST = "claims real metal or a hallmark (PD-07)"

export const productDetailsSchema = z
  .object({
    product_code: z
      .string()
      .trim()
      .refine((v) => readProductCode(v) !== null, "must look like SJ-NS-0142"),
    variant_group: optionalText(60).refine((v) => !v || HANDLE_PATTERN.test(v), "a-z, 0-9 and -"),
    styles: fromList(STYLES, 0),
    occasions: fromList(OCCASIONS, 1),
    finish_plating: z
      .string()
      .refine((v) => (FINISHES as readonly string[]).includes(v), "is not in the list"),
    base_metal: text(120).refine((v) => !findMetalClaim(v), HONEST),
    stones: fromList(STONES, 1),
    colours: fromList(COLOURS, 1),
    set_contents: text(300).refine(honest, HONEST),
    net_quantity_text: text(120),
    weight_dg: z.number().int().positive().max(999_999),
    dimensions_text: optionalText(300),
    closure: optionalText(120).refine(honest, HONEST),
    anti_tarnish: z.boolean(),
    country_of_origin_code: z
      .string()
      .refine((v) => findCountry(v)?.code === v, "must be a 2-letter country code"),
    maker_importer_name_address: text(500),
    hsn: z.string().regex(/^\d{4}(\d{2}){0,2}$/),
    gst_rate_bp: z.number().int().min(0).max(10_000),
    disclosure_line: text(200).superRefine((line, ctx) => {
      const message = disclosureProblem(line)
      if (message) ctx.addIssue({ code: "custom", message })
    }),
    returnable: z.boolean(),
    made_to_order_days: z.number().int().min(1).max(60).nullable(),
    video_url: optionalText(300).refine((v) => !v || youtubeVideoId(v), "must be a YouTube link"),
    care_notes: text(2000).refine(honest, HONEST),
    seo_title: optionalText(60).refine(honest, HONEST),
    seo_description: optionalText(160).refine(honest, HONEST),
    is_real_metal: z
      .boolean()
      .refine((v) => !v, "real gold or silver can't be saved until its rules are built (Q9)"),
    is_bestseller: z.boolean(),
    featured_rank: z.number().int().min(0).max(100_000).nullable(),
    stock_buffer: z.number().int().min(0).max(100).nullable(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message })
    if (value.returnable && value.made_to_order_days !== null) {
      fail("returnable", "must be off for made-to-order pieces")
    }
    if (value.returnable && value.product_code.startsWith("SJ-ER-")) {
      fail("returnable", "must be off for earrings (hygiene; damage claims are still covered)")
    }
  })
export type ProductDetailsInput = z.infer<typeof productDetailsSchema>

export const variantDetailsSchema = z
  .object({
    variant_id: text(64),
    code_suffix: z
      .string()
      .regex(/^[A-Z0-9.]{1,8}$/)
      .nullable(),
    size: z.enum(SIZES),
    colour: optionalText(60),
    mrp_paise: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    weight_dg: z.number().int().positive().max(999_999).nullable(),
  })
  .strict()
export type VariantDetailsInput = z.infer<typeof variantDetailsSchema>

export const saveDetailsSchema = z
  .object({
    product_id: text(64),
    details: productDetailsSchema,
    variants: z.array(variantDetailsSchema).max(50),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = value.variants.map((v) => v.variant_id)
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["variants"], message: "the same variant twice" })
    }
  })
export type SaveDetailsInput = z.infer<typeof saveDetailsSchema>

/** "details.weight_dg: must be …; variants.0.size: …" */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.map(String).join(".") || "input"}: ${issue.message}`)
    .join("; ")
}
