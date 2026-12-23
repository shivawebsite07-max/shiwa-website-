/**
 * The coupon that says sorry when a payment came too late and the piece was already sold (PRD §10, T32; ADR 0022).
 * TODO(Task 6.6): the late-payment job calls this and puts the code in the apology message.
 */
import { randomInt } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"

import { sqlFrom } from "../lib/db"
import { toPaise, type Paise } from "../lib/money"
import { getSetting } from "../settings"
import { createCoupon, newCouponSchema } from "./coupons"

/** Without 0, O, 1, I and L: people type this from a message */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
const secretCode = (): string =>
  `SORRY${Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`

/**
 * One coupon per payment, however often this runs. It works once, for whoever has the code, and has no end date.
 * Null when the owner has set the amount to 0.
 */
export async function giveApologyCoupon(
  container: MedusaContainer,
  paymentId: string,
): Promise<{ code: string; value_paise: Paise } | null> {
  const sql = sqlFrom(container)
  const givenFor = `late-payment:${paymentId}`
  const given = async () => {
    const [row] = await sql<{ code: string; value: string }>(
      `select p.code, m.value::text as value from coupon_terms t
       join promotion p on p.id = t.promotion_id and p.deleted_at is null
       join promotion_application_method m on m.promotion_id = p.id and m.deleted_at is null
       where t.given_for = ? and t.deleted_at is null`,
      [givenFor],
    )
    return row ? { code: row.code, value_paise: toPaise(row.value) } : null
  }
  const before = await given()
  if (before) return before

  const { apology_coupon_paise: value } = await getSetting(container, "payment")
  if (value === 0) return null
  const coupon = newCouponSchema.parse({
    code: secretCode(),
    title: "Sorry that your piece was sold",
    offer: { kind: "flat", value_paise: value },
    // The smallest order that still costs something
    min_order_paise: value + 100,
    total_limit: 1,
  })
  try {
    await createCoupon(container, coupon, "system", givenFor)
  } catch (error) {
    // Two at the same moment: the database lets only one in, and that is everybody's answer
    const other = await given()
    if (other) return other
    throw error
  }
  return { code: coupon.code, value_paise: value }
}
