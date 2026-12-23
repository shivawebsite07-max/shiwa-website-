/**
 * Delivery addresses in India (Task 4.4; PRD CO-03, CO-04, §19), checked the same way in the browser and on the
 * server. The field names are Medusa's: address_1 is the house or flat, address_2 the area or street.
 *
 * This file is copied byte for byte to apps/backend/src/lib/address.ts (a test compares them): change this one,
 * then copy it. It may import only Zod and ./phone.
 */
import { z } from "zod"

import { parseIndianMobile } from "./phone"

/** Longest text per field, in characters. The courier's own limits are checked in Phase 9. */
export const ADDRESS_LIMITS = {
  first_name: 50,
  last_name: 50,
  address_1: 100,
  address_2: 150,
  landmark: 100,
  city: 60,
} as const

export const PINCODE_PATTERN = /^[1-9]\d{5}$/

/** One line without invisible characters or double spaces: it is printed on the parcel's label. */
const oneLine = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()

const tooLong = (what: string, max: number) =>
  `${what} is too long. Please use up to ${max} letters.`
const HAS_LETTER = /\p{L}/u

const required = (missing: string, what: string, max: number) =>
  z
    .string({ error: missing })
    .transform(oneLine)
    .pipe(z.string().min(1, missing).max(max, tooLong(what, max)))

const optional = (what: string, max: number) =>
  z
    .string()
    .nullish()
    .transform((text) => oneLine(text ?? ""))
    .pipe(z.string().max(max, tooLong(what, max)))

const NO_NAME = "Please enter your name."
const PHONE = "Please enter a 10-digit Indian mobile number, for example 98123 45610."
const PINCODE = "Please enter a 6-digit pincode, for example 110043."

export const pincodeSchema = z
  .string({ error: PINCODE })
  .transform((typed) => typed.replace(/\s/g, ""))
  .pipe(z.string().regex(PINCODE_PATTERN, PINCODE))

/**
 * What a customer may send. Whether the pincode exists only the server knows. State and country are worked out from
 * the pincode there, so what is sent for them is not used (a saved address sent back as it came is fine).
 */
export const addressSchema = z.strictObject({
  first_name: required(NO_NAME, "The name", ADDRESS_LIMITS.first_name).refine(
    (name) => !name || HAS_LETTER.test(name),
    NO_NAME,
  ),
  /** Many people in India have one name only */
  last_name: optional("The last name", ADDRESS_LIMITS.last_name),
  phone: z.string({ error: PHONE }).transform((typed, context) => {
    const phone = parseIndianMobile(typed)
    if (phone) return phone
    context.addIssue({ code: "custom", message: PHONE })
    return z.NEVER
  }),
  postal_code: pincodeSchema,
  address_1: required(
    "Please enter your house or flat number.",
    "The house or flat",
    ADDRESS_LIMITS.address_1,
  ),
  address_2: required(
    "Please enter your area or street.",
    "The area or street",
    ADDRESS_LIMITS.address_2,
  ),
  /** Left empty, the server fills in the city of the pincode */
  city: optional("The city", ADDRESS_LIMITS.city),
  metadata: z
    .strictObject({
      landmark: optional("The landmark", ADDRESS_LIMITS.landmark),
      state_gst_code: z.unknown(),
    })
    .partial()
    .nullish(),
  province: z.unknown().optional(),
  country_code: z
    .string()
    .nullish()
    .refine((code) => !code || code.toLowerCase() === "in", "We deliver only within India."),
})

export type AddressInput = z.input<typeof addressSchema>
export type Address = z.output<typeof addressSchema>

/** One plain sentence per wrong field, to show next to it. The landmark's key is "landmark". */
export function addressProblems(error: z.ZodError): Record<string, string> {
  const problems: Record<string, string> = {}
  for (const issue of error.issues) {
    const field = String(issue.path.at(-1) ?? "address")
    problems[field] ??= issue.message
  }
  return problems
}

/** What the shop knows about a pincode: the answer of GET /store/pincode/:pin. */
export type PincodeInfo = {
  pincode: string
  city: string
  district: string
  state: string
  /** GST state code, two digits: "07" is Delhi */
  state_gst_code: string
  /** null: not known yet. Couriers come in Phase 9, COD and same-day rules in Phase 5. */
  deliverable: boolean | null
  cod_allowed: boolean | null
  same_day_eligible: boolean | null
}
