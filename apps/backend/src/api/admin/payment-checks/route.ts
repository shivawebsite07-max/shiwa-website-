/**
 * POST /admin/payment-checks { payment_id }: looks at one payment again and makes its order if there is none (Task 6.7; runbook 4 "Money
 * taken, but no order"). The same way as always: it never makes a second order, whoever calls it.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { checkPayment } from "../../../reconciliation/one-payment"
import { parse } from "../../_lib"

const bodySchema = z.strictObject({
  payment_id: z.string().regex(/^pay_[A-Za-z0-9]{6,40}$/, "starts with pay_"),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ payment: await checkPayment(req.scope, parse(bodySchema, req.body).payment_id) })
}
