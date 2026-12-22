/** POST /admin/catalogue/imports/:id/cancel: stops an import. Products already saved stay saved. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { cancelImport } from "../../../../../../catalogue/import/job"
import { parse } from "../../../../../_lib"
import { importParams } from "../route"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(importParams, req.params)
  await cancelImport(req.scope, id)
  res.json({ id, status: "cancelled" })
}
