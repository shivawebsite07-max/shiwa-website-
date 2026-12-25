/** POST /admin/checkout-exceptions/:id/resolve { note }: somebody has dealt with it, and says how (Task 6.6). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { resolveException } from "../../../../../orders/open-points"
import { adminId, note, notFound, parse } from "../../../../_lib"

const bodySchema = z.strictObject({ note })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const body = parse(bodySchema, req.body)
  const by = adminId(req) ?? "staff"
  const row = await resolveException(sqlFrom(req.scope), String(req.params.id), by, body.note)
  if (!row) throw notFound("Open point")
  res.json({ checkout_exception: row })
}
