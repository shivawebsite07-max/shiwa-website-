/**
 * GET /store/carts/:id/offers?payment=online|cod (Task 5.5; CT-03, CO-13): the coupon in use, the saving for paying
 * online and the coupons this cart qualifies for. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { offersOfCart } from "../../../../../offers/cart-coupon"
import { parse } from "../../../../_lib"

const querySchema = z.object({ payment: z.enum(["online", "cod"]).optional() }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { payment } = parse(querySchema, req.query)
  res.setHeader("Cache-Control", "no-store")
  res.json({
    offers: await offersOfCart(sqlFrom(req.scope), String(req.params.id), payment ?? null),
  })
}
