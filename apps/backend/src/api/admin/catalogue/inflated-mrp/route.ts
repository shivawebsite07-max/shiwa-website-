/**
 * GET /admin/catalogue/inflated-mrp?price_list_id=: running or planned sales on pieces whose MRP was raised in the
 * 30 days before the sale (PRD §21, Task 3.4). A warning; the owner decides.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { findInflatedMrp } from "../../../../catalogue/price-history"
import { sqlFrom } from "../../../../lib/db"
import { parse } from "../../../_lib"

const querySchema = z
  .object({
    price_list_id: z
      .string()
      .regex(/^\w{1,64}$/)
      .optional(),
  })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { price_list_id } = parse(querySchema, req.query)
  res.json({ warnings: await findInflatedMrp(sqlFrom(req.scope), price_list_id) })
}
