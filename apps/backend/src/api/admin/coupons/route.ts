/** GET and POST /admin/coupons (Task 5.5; OF-01, AD-08): every coupon with its uses, and a new one. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../lib/db"
import { createCoupon, newCouponSchema } from "../../../offers/coupons"
import { adminId, parse } from "../../_lib"
import { couponList } from "./_list"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ coupons: await couponList(sqlFrom(req.scope)) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const coupon = parse(newCouponSchema, req.body)
  await createCoupon(req.scope, coupon, adminId(req) ?? "admin")
  res.status(201).json({ coupons: await couponList(sqlFrom(req.scope)) })
}
