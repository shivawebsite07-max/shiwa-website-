/** GET /admin/catalogue/imports/:id: progress and the row-by-row report (Task 3.3). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { CATALOGUE_MODULE } from "../../../../../modules/catalogue"
import type CatalogueModuleService from "../../../../../modules/catalogue/service"
import { parse } from "../../../../_lib"

export const importParams = z.object({ id: z.string().regex(/^\w{1,64}$/) }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(importParams, req.params)
  const catalogue = req.scope.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
  const job = await catalogue.retrieveImportJob(id)
  const rows = await catalogue.listImportRows(
    { job_id: id },
    {
      take: 2000,
      order: { row_number: "ASC" },
      select: [
        "id",
        "row_number",
        "product_code",
        "name",
        "action",
        "result",
        "errors",
        "warnings",
        "changes",
      ],
    },
  )
  res.json({ import: job, rows })
}
