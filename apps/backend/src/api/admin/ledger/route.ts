/** GET /admin/ledger?type=&order_id=&payment_id=&customer_id=: rows of the ledger, newest first (Task 7.1, AD-16). Only for the owner. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { listLedger } from "../../../ledger/queries"
import { LEDGER_TYPES } from "../../../ledger/types"
import { sqlFrom } from "../../../lib/db"
import { pageOf, parse } from "../../_lib"

const id = z.string().min(1).max(80).optional()
const querySchema = z.strictObject({
  type: z.enum(LEDGER_TYPES).optional(),
  order_id: id,
  payment_id: id,
  customer_id: id,
  ...pageOf,
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const filter = parse(querySchema, req.query)
  res.json({ ledger: await listLedger(sqlFrom(req.scope), filter) })
}
