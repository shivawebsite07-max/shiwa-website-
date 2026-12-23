/** POST /admin/coupons/:id { active, listed, total_limit, ends_at } (Task 5.5). The amount and conditions never change. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../../lib/db"
import { changeCoupon, couponChangeSchema } from "../../../../offers/coupons"
import { parse } from "../../../_lib"
import { couponList } from "../_list"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const change = parse(couponChangeSchema, req.body)
  const sql = sqlFrom(req.scope)
  await changeCoupon(sql, String(req.params.id), change)
  res.json({ coupons: await couponList(sql) })
}
