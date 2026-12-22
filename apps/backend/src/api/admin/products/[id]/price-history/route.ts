/** GET /admin/products/:id/price-history: every price and MRP this product had, newest first (Task 3.4). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { parse } from "../../../../_lib"

const paramsSchema = z.object({ id: z.string().regex(/^\w{1,64}$/) }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(paramsSchema, req.params)
  const history = await sqlFrom(req.scope)(
    `select v.sku, v.title as size, h.price_type as type, h.price_paise::float8 as amount_paise, h.valid_from,
            h.valid_to, h.source, h.changed_by, pl.title as sale
     from price_history h join product_variant v on v.id = h.variant_id
     left join price_list pl on pl.id = h.price_list_id where v.product_id = ?
     union all
     select v.sku, v.title, 'mrp', m.mrp_paise::float8, m.valid_from, m.valid_to, m.source, m.changed_by, null
     from jewellery_mrp_history m join product_variant v on v.id = m.variant_id where v.product_id = ?
     order by valid_from desc, type limit 500`,
    [id, id],
  )
  res.json({ history })
}
