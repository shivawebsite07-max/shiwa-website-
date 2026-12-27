/** POST /admin/ledger/:id/reverse { reason }: takes back a wrong row with one the other way (Task 7.1; rule 5: nothing is ever deleted). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { LedgerService } from "../../../../../ledger/service"
import { inTransaction } from "../../../../../lib/db"
import { adminId, notFound, note, parse } from "../../../../_lib"

const bodySchema = z.strictObject({ reason: note })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { reason } = parse(bodySchema, req.body)
  const by = { user: adminId(req) ?? "staff" }
  const added = await inTransaction(req.scope, (sql) =>
    LedgerService.reverse(sql, req.params.id as string, { by, reason }),
  )
  if (added === null) throw notFound("Row")
  res.json({ added })
}
