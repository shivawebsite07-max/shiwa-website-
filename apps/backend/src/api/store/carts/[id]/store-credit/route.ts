/**
 * POST /store/carts/:id/store-credit { use }: pay with store credit, or not (Task 7.3; RX-05). How much is used says /totals. guardOwnership has
 * checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { cartBusy } from "../../../../../checkout/refusal"
import { LockBusy, withCartLock } from "../../../../../checkout/stock"
import { chooseCredit } from "../../../../../checkout/store-credit"
import { sqlFrom } from "../../../../../lib/db"
import { parse } from "../../../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { use } = parse(z.strictObject({ use: z.boolean() }), req.body)
  const cartId = String(req.params.id)
  try {
    // Never while a payment of this cart starts
    const known = await withCartLock(req.scope, cartId, () =>
      chooseCredit(sqlFrom(req.scope), cartId, use),
    )
    if (!known) {
      res.status(401).json({
        type: "login_needed",
        message: "Please log in first: store credit is kept in your account.",
      })
      return
    }
  } catch (error) {
    if (error instanceof LockBusy) throw cartBusy()
    throw error
  }
  res.json({ store_credit: { chosen: use } })
}
