/**
 * POST /store/carts/:id/coupon { code } and DELETE (Task 5.5; CT-03, T08). One coupon per order: a new one takes the
 * place of the old one, and one that doesn't fit changes nothing. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { cartBusy } from "../../../../../checkout/refusal"
import { LockBusy, withCartLock } from "../../../../../checkout/stock"
import { sqlFrom } from "../../../../../lib/db"
import { chooseCoupon, offersOfCart, removeCoupon } from "../../../../../offers/cart-coupon"
import { parse } from "../../../../_lib"

const bodySchema = z.object({ code: z.string().trim().min(1).max(50) }).strict()

async function answer(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json({ offers: await offersOfCart(sqlFrom(req.scope), String(req.params.id), null) })
}

/** Never while a payment of this cart starts: what is paid for and the use of the coupon belong together (ADR 0032) */
async function alone<T>(req: MedusaRequest, work: (cartId: string) => Promise<T>): Promise<T> {
  const cartId = String(req.params.id)
  try {
    return await withCartLock(req.scope, cartId, () => work(cartId))
  } catch (error) {
    if (error instanceof LockBusy) throw cartBusy()
    throw error
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { code } = parse(bodySchema, req.body)
  const problem = await alone(req, (cartId) => chooseCoupon(req.scope, cartId, code))
  if (problem) {
    const { text, ...rest } = problem
    res.status(400).json({ type: "coupon_problem", message: text, ...rest })
    return
  }
  await answer(req, res)
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  await alone(req, (cartId) => removeCoupon(req.scope, cartId))
  await answer(req, res)
}
