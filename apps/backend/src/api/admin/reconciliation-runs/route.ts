/**
 * GET  /admin/reconciliation-runs?kind=payments: what the regular checks found (Task 6.7, AD-18).
 * POST /admin/reconciliation-runs { hours }: compares the payments of the last hours with Razorpay right now. Runbook 4.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../lib/db"
import { reconcilePayments } from "../../../reconciliation/payments"
import { listRuns } from "../../../reconciliation/runs"
import { pageOf, parse } from "../../_lib"

const querySchema = z.strictObject({
  kind: z
    .enum([
      "payments",
      "payments_week",
      "stock",
      "shipments",
      "refunds",
      "cod_remittance",
      "settlements",
    ])
    .nullable()
    .default(null),
  ...pageOf,
})
const bodySchema = z.strictObject({
  hours: z
    .number()
    .int()
    .min(1)
    .max(7 * 24)
    .default(24),
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { kind, ...page } = parse(querySchema, req.query)
  res.json({ reconciliation_runs: await listRuns(sqlFrom(req.scope), kind, page) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { hours } = parse(bodySchema, req.body)
  const found = await reconcilePayments(req.scope, { hours })
  if (!found) {
    res.status(409).json({
      type: "not_done",
      message:
        "The check is running already, or it failed. Look at the list, then try again in a minute.",
    })
    return
  }
  res.json({ result: found })
}
