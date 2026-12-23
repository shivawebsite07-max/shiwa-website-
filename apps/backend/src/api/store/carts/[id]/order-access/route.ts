/**
 * POST /store/carts/:id/order-access: the pass for the order that was just made from this cart, for the thank-you page
 * of a guest. guardOwnership has checked the cart; a guest's cart closes 30 minutes after buying.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { giveOrderAccess } from "../../../../../auth/order-access"
import { sqlFrom } from "../../../../../lib/db"
import { notFound, parse } from "../../../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.body ?? {})
  const [link] = await sqlFrom(req.scope)<{ order_id: string }>(
    "select order_id from order_cart where cart_id = ? and deleted_at is null",
    [String(req.params.id)],
  )
  if (!link) throw notFound("The order")
  res
    .status(200)
    .json({ order_id: link.order_id, ...(await giveOrderAccess(req.scope, link.order_id)) })
}
