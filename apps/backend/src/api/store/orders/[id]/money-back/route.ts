/**
 * GET /store/orders/:id/money-back: the refunds of an order (Task 7.3; RX-05).
 * POST { refund_id, way: "store_credit" } or { refund_id, way: "upi", name, upi_id } or { refund_id, way: "bank", name, account_number, ifsc }: how the
 * money of a cash order goes back. guardOwnership has checked the order: with the login, or with the pass that a guest gets for a code.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { chooseMoneyBack, moneyBackOf } from "../../../../../refunds/cash-back"
import { bankSchema, upiSchema } from "../../../../../refunds/payout-account"
import { customerId, noQuery, notFound, parse } from "../../../../_lib"

const refund_id = z.string().min(1).max(80)
const bodySchema = z.discriminatedUnion("way", [
  z.strictObject({ way: z.literal("store_credit"), refund_id }),
  upiSchema.extend({ refund_id }),
  bankSchema.extend({ refund_id }),
])

const answer = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json({ refunds: await moneyBackOf(sqlFrom(req.scope), String(req.params.id)) })
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  await answer(req, res)
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { refund_id: refundId, ...wish } = parse(bodySchema, req.body)
  const customer = customerId(req)
  if (wish.way === "store_credit" && !customer) {
    res.status(401).json({
      type: "login_needed",
      message: "Please log in first: store credit is kept in your account.",
    })
    return
  }
  const about = { orderId: String(req.params.id), refundId }
  const choice =
    wish.way === "store_credit" ? { way: wish.way, customerId: customer as string } : wish
  if ((await chooseMoneyBack(req.scope, about, choice)) === null) throw notFound("Refund")
  await answer(req, res)
}
