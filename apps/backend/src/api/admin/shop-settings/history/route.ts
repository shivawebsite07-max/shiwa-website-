/** GET /admin/shop-settings/history: who changed what, newest first (Task 5.1; rows can't be changed or deleted). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../lib/db"
import { parse } from "../../../_lib"

const querySchema = z
  .object({
    limit: z
      .string()
      .regex(/^[1-9]\d?$/, "must be 1 to 99")
      .transform(Number)
      .default(20),
  })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { limit } = parse(querySchema, req.query)
  const changes = await sqlFrom(req.scope)(
    `select c.id, c.key as name, c.previous, c.value, c.created_at as changed_at, coalesce(u.email, c.changed_by) as changed_by
     from shop_setting_change c left join "user" u on u.id = c.changed_by
     order by c.position desc limit ?`,
    [limit],
  )
  res.json({ changes })
}
