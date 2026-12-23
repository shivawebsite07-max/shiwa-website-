/** GET /store/offers?product_id= (Task 5.5; PD-16, CO-13, OF-03): listed coupons, for one piece or all, and the saving for paying online. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../lib/db"
import { publicOffers } from "../../../offers/cart-coupon"
import { cachePublicly, parse } from "../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { product_id } = parse(
    z.object({ product_id: z.string().min(1).max(60).optional() }).strict(),
    req.query,
  )
  const offers = await publicOffers(sqlFrom(req.scope), product_id ?? null)
  cachePublicly(req, res, ["offers"])
  res.json({ offers })
}
