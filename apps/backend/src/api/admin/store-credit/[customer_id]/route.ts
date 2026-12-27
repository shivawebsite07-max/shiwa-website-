/** GET /admin/store-credit/:customer_id: what a customer has as store credit (Task 7.3). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { creditStatement } from "../../../../checkout/store-credit"
import { sqlFrom } from "../../../../lib/db"
import { noQuery } from "../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  res.json({
    store_credit: await creditStatement(sqlFrom(req.scope), String(req.params.customer_id)),
  })
}
