/** Coupons as they are saved: Medusa's promotion with our conditions (Task 5.5, docs/adr/0022). */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { createPromotionsWorkflow, deletePromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatINR, fromPaise, toPaise } from "../lib/money"
import type { Coupon, CouponKind } from "./rules"

/** Our hook gives Medusa these two answers (src/workflows/hooks/offer-rules.ts). */
export const CHOSEN_COUPON = "chosen_coupon"
export const FITS_COUPON = "fits_coupon"

type Row = Omit<Coupon, "kind" | "value_bp" | "value_paise" | "min_order_paise"> & {
  promotion_type: "standard" | "buyget"
  method: "percentage" | "fixed"
  target: "order" | "items" | "shipping_methods"
  value: string
  min_order_paise: string
}

function toCoupon({ promotion_type, method, target, value, ...row }: Row): Coupon {
  const kind: CouponKind =
    promotion_type === "buyget"
      ? "buy_get"
      : target === "shipping_methods"
        ? "free_shipping"
        : method === "percentage"
          ? "percent"
          : "flat"
  return {
    ...row,
    kind,
    // "12.5" percent = 1250: the same step as rupees to paise
    value_bp: kind === "percent" ? toPaise(value) : 0,
    value_paise: kind === "flat" ? toPaise(value) : 0,
    min_order_paise: Number(row.min_order_paise),
  }
}

type Which = { code: string } | { promotion_id: string } | { listed: true } | "all"

/** Newest first */
export async function readCoupons(sql: Sql, which: Which): Promise<Coupon[]> {
  const [where, values] =
    which === "all"
      ? ["true", []]
      : "code" in which
        ? ["p.code = ?", [which.code.trim().toUpperCase()]]
        : "promotion_id" in which
          ? ["p.id = ?", [which.promotion_id]]
          : [
              `t.listed and t.active and coalesce(t.starts_at, now()) <= now()
               and (t.ends_at is null or t.ends_at > now())`,
              [],
            ]
  const rows = await sql<Row>(
    `select t.promotion_id, p.code, t.title, t.active, t.listed, t.starts_at, t.ends_at,
            t.min_order_paise::text, t.first_order_only, t.online_only, t.per_customer_limit, t.total_limit,
            t.category_ids, p.type as promotion_type, m.type as method, m.target_type as target,
            m.value::text as value, coalesce(m.buy_rules_min_quantity, 0) as buy_quantity,
            coalesce(m.apply_to_quantity, 0) as get_quantity,
            array(select c.name from product_category c where c.id = any(t.category_ids)
                  and c.deleted_at is null order by c.name) as category_names
     from coupon_terms t join promotion p on p.id = t.promotion_id and p.deleted_at is null
     join promotion_application_method m on m.promotion_id = p.id and m.deleted_at is null
     where t.deleted_at is null and ${where} order by t.created_at desc, t.id limit 500`,
    values as string[],
  )
  return rows.map(toCoupon)
}

const paise = z.number().int().min(0).max(10_00_000_00)
const time = z.string().datetime({ offset: true }).nullable().default(null)
const limit = z.number().int().min(1).max(1_000_000).nullable().default(null)

export const newCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{3,20}$/, "must be 3 to 20 letters and digits, without spaces"),
    title: z.string().trim().min(3).max(80),
    offer: z.discriminatedUnion("kind", [
      // Never the whole price: an order of ₹0 can't be paid
      z
        .object({ kind: z.literal("percent"), value_bp: z.number().int().min(100).max(9000) })
        .strict(),
      z.object({ kind: z.literal("flat"), value_paise: paise.min(100) }).strict(),
      z.object({ kind: z.literal("free_shipping") }).strict(),
      z
        .object({
          kind: z.literal("buy_get"),
          buy_quantity: z.number().int().min(1).max(20),
          get_quantity: z.number().int().min(1).max(20),
        })
        .strict(),
    ]),
    min_order_paise: paise.default(0),
    first_order_only: z.boolean().default(false),
    online_only: z.boolean().default(false),
    per_customer_limit: limit,
    total_limit: limit,
    category_ids: z.array(z.string().min(1).max(60)).max(50).default([]),
    starts_at: time,
    ends_at: time,
    listed: z.boolean().default(false),
  })
  .strict()
export type NewCoupon = z.output<typeof newCouponSchema>

export const couponChangeSchema = z
  .object({
    active: z.boolean(),
    listed: z.boolean(),
    total_limit: z.number().int().min(1).max(1_000_000).nullable(),
    ends_at: z.string().datetime({ offset: true }).nullable(),
  })
  .partial()
  .strict()
export type CouponChange = z.output<typeof couponChangeSchema>

const refuse = (text: string) => new MedusaError(MedusaError.Types.INVALID_DATA, text)

/** Rules between two fields, in plain words */
async function check(sql: Sql, coupon: NewCoupon): Promise<void> {
  const { offer, min_order_paise: minimum, starts_at, ends_at, category_ids } = coupon
  if (offer.kind === "flat" && minimum <= offer.value_paise) {
    throw refuse(
      `The minimum order must be more than ${formatINR(offer.value_paise)}, or the pieces would be free.`,
    )
  }
  if (offer.kind === "free_shipping" && category_ids.length > 0) {
    throw refuse("Free delivery is for the whole parcel, so it can't be only for some categories.")
  }
  if (ends_at && new Date(ends_at) <= new Date(starts_at ?? Date.now())) {
    throw refuse("The end must be later than the start, and not in the past.")
  }
  const known = await sql(
    "select 1 from product_category where id = any(?) and deleted_at is null",
    [category_ids],
  )
  if (known.length !== new Set(category_ids).size) throw refuse("A category was not found.")
  if ((await sql("select 1 from promotion where code = ?", [coupon.code])).length > 0) {
    throw refuse(`The code ${coupon.code} already exists. Codes are never used twice.`)
  }
}

/** The part Medusa works out. Every rule asks for an answer of our hook, so nothing applies without it. */
function promotionOf({ code, offer }: NewCoupon) {
  const fits = [{ attribute: `items.${FITS_COUPON}`, operator: "eq", values: ["true"] }]
  const everything = { target_type: "items", currency_code: "inr", target_rules: fits }
  const method = {
    percent: () => ({ ...everything, type: "percentage", allocation: "across" }),
    flat: () => ({ ...everything, type: "fixed", allocation: "across" }),
    buy_get: () => ({ ...everything, type: "percentage", allocation: "each", buy_rules: fits }),
    // Only a record: our own delivery fee becomes ₹0 (src/shipping), so Medusa has nothing to take off
    free_shipping: () => ({
      target_type: "shipping_methods",
      type: "percentage",
      allocation: "across",
      currency_code: "inr",
    }),
  }[offer.kind]()
  const value =
    offer.kind === "percent"
      ? fromPaise(offer.value_bp)
      : offer.kind === "flat"
        ? fromPaise(offer.value_paise)
        : "100"
  return {
    code,
    type: offer.kind === "buy_get" ? "buyget" : "standard",
    status: "active",
    // "Automatic": Medusa looks at it after every change of a cart, so a coupon that fits again comes back
    is_automatic: true,
    is_tax_inclusive: true,
    rules: [{ attribute: CHOSEN_COUPON, operator: "eq", values: [code] }],
    application_method: {
      ...method,
      value: Number(value),
      ...(offer.kind === "buy_get"
        ? {
            buy_rules_min_quantity: offer.buy_quantity,
            apply_to_quantity: offer.get_quantity,
            max_quantity: offer.get_quantity,
            target_selection_strategy: "cheapest_first",
          }
        : {}),
    },
  }
}

export async function createCoupon(
  container: MedusaContainer,
  coupon: NewCoupon,
  staffId: string,
  givenFor: string | null = null,
): Promise<void> {
  const sql = sqlFrom(container)
  await check(sql, coupon)
  const { result } = await createPromotionsWorkflow(container).run({
    input: { promotionsData: [promotionOf(coupon)] as never },
  })
  const promotionId = result[0]?.id as string
  try {
    await sql(
      `insert into coupon_terms (id, promotion_id, title, listed, starts_at, ends_at, min_order_paise,
         first_order_only, online_only, per_customer_limit, total_limit, category_ids, created_by, given_for)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        letterId("coup"),
        promotionId,
        coupon.title,
        coupon.listed,
        coupon.starts_at,
        coupon.ends_at,
        coupon.min_order_paise,
        coupon.first_order_only,
        coupon.online_only,
        coupon.per_customer_limit,
        coupon.total_limit,
        [...new Set(coupon.category_ids)],
        staffId,
        givenFor,
      ],
    )
  } catch (error) {
    await deletePromotionsWorkflow(container).run({ input: { ids: [promotionId] } })
    throw error
  }
}

/** An end that customers may have seen is never moved to later: that would be false urgency (OF-03, PRD §16). */
export async function changeCoupon(
  sql: Sql,
  promotionId: string,
  change: CouponChange,
): Promise<void> {
  const [coupon] = await readCoupons(sql, { promotion_id: promotionId })
  if (!coupon) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Coupon was not found")
  const next = { ...coupon, ...change }
  const ends = next.ends_at === null ? null : new Date(next.ends_at)
  if (coupon.ends_at && (ends === null || ends > coupon.ends_at)) {
    throw refuse(
      "Customers may have seen the end of this coupon, so it can only end earlier. Please make a new coupon instead.",
    )
  }
  if (change.ends_at && ends && ends <= (coupon.starts_at ?? new Date(0))) {
    throw refuse("The end must be later than the start.")
  }
  await sql(
    `update coupon_terms set active = ?, listed = ?, total_limit = ?, ends_at = ?, updated_at = now()
     where promotion_id = ?`,
    [next.active, next.listed, next.total_limit, ends, promotionId],
  )
}
