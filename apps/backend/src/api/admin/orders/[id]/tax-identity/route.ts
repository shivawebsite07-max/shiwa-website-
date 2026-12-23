/** GET /admin/orders/:id/tax-identity: the masked PAN of an order, or that Form 97 is needed (Task 5.4, CO-16). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { taxIdentityOf } from "../../../../../checkout/tax-identity"
import { sqlFrom } from "../../../../../lib/db"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const sql = sqlFrom(req.scope)
  const [link] = await sql<{ cart_id: string }>(
    "select cart_id from order_cart where order_id = ? and deleted_at is null",
    [String(req.params.id)],
  )
  // Nothing to show is the normal case: nearly every order is below ₹2 lakh
  res.json({ tax_identity: link ? await taxIdentityOf(sql, link.cart_id) : null })
}
