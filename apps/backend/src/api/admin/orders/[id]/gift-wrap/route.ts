/** GET /admin/orders/:id/gift-wrap: whether to wrap this order, and the text for the card (Task 5.6, CT-08). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { giftWrapOf } from "../../../../../checkout/gift-wrap"
import { sqlFrom } from "../../../../../lib/db"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const sql = sqlFrom(req.scope)
  const [link] = await sql<{ cart_id: string }>(
    "select cart_id from order_cart where order_id = ? and deleted_at is null",
    [String(req.params.id)],
  )
  res.json({ gift_wrap: link ? await giftWrapOf(sql, link.cart_id) : null })
}
