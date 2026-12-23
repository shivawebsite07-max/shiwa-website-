/**
 * POST /store/carts/:id/coupon { code } and DELETE (Task 5.5; CT-03, T08). One coupon per order: a new one takes the
 * place of the old one, and one that doesn't fit changes nothing. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { chooseCoupon, offersOfCart, removeCoupon } from "../../../../../offers/cart-coupon"
import { parse } from "../../../../_lib"

const bodySchema = z.object({ code: z.string().trim().min(1).max(50) }).strict()

async function answer(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json({ offers: await offersOfCart(sqlFrom(req.scope), String(req.params.id), null) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { code } = parse(bodySchema, req.body)
  const problem = await chooseCoupon(req.scope, String(req.params.id), code)
  if (problem) {
    const { text, ...rest } = problem
    res.status(400).json({ type: "coupon_problem", message: text, ...rest })
    return
  }
  await answer(req, res)
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  await removeCoupon(req.scope, String(req.params.id))
  await answer(req, res)
}
