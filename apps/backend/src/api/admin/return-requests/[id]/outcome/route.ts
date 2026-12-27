/**
 * POST /admin/return-requests/:id/outcome { pieces: [{ id, outcome, exchange_variant_id? }] }: the customer gets something else than they asked for, because the
 * replacement is sold out or the refund was refused (Task 7.4; RX-03)
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { OUTCOMES } from "../../../../../returns/rules"
import { changeOutcome } from "../../../../../returns/settle"
import { parse } from "../../../../_lib"
import { changeReturn } from "../../_lib"

const id = z.string().min(1).max(80)
const bodySchema = z.strictObject({
  pieces: z
    .array(z.strictObject({ id, outcome: z.enum(OUTCOMES), exchange_variant_id: id.optional() }))
    .min(1)
    .max(200),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const wish = parse(bodySchema, req.body)
  await changeReturn(req, res, (returnId) => changeOutcome(req.scope, returnId, wish))
}
