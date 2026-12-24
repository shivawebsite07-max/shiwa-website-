/** GET /admin/payment-events: the log of payment webhooks, read-only (Task 6.3, AD-18). Its page comes in Phase 11. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { listEvents } from "../../../checkout/payment-events"
import { sqlFrom } from "../../../lib/db"
import { parse } from "../../_lib"

const querySchema = z.strictObject({
  status: z.enum(["open", "done", "failed"]).optional(),
  type: z
    .string()
    .regex(/^[a-z0-9_.]{1,100}$/)
    .optional(),
  payment_id: z
    .string()
    .regex(/^[A-Za-z0-9_]{1,60}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const filter = parse(querySchema, req.query)
  res.json({
    ...(await listEvents(sqlFrom(req.scope), filter)),
    limit: filter.limit,
    offset: filter.offset,
  })
}
