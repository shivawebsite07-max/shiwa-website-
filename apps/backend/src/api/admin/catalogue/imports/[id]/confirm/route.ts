/** POST /admin/catalogue/imports/:id/confirm: the report is fine, save the products (Task 3.3). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { emitEvent } from "../../../../../../catalogue/events"
import { IMPORT_EVENT, confirmImport } from "../../../../../../catalogue/import/job"
import { parse } from "../../../../../_lib"
import { importParams } from "../route"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(importParams, req.params)
  await confirmImport(req.scope, id)
  await emitEvent(req.scope, IMPORT_EVENT, { job_id: id, phase: "run" })
  res.status(202).json({ id, status: "queued" })
}
