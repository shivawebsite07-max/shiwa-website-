/** GET /admin/return-requests/:id: the return next to its packing record, with the photos of both (Task 7.4; AD-06, AD-20) */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../../lib/db"
import { readReturn } from "../../../../returns/decide"
import { noQuery, notFound } from "../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const found = await readReturn(sqlFrom(req.scope), String(req.params.id))
  if (!found) throw notFound("Return")
  res.json({ return: found })
}
