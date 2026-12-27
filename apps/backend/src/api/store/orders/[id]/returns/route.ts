/**
 * GET /store/orders/:id/returns: what can still come back, why something can't, and the returns so far (Task 7.4; RX-01 to RX-03).
 * POST { pieces: [{ order_line_id, quantity, reason, outcome, exchange_variant_id? }], files: [ids], note? }: asks for a return.
 * guardOwnership has checked the order: with the login, or with the pass that a guest gets for a code.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { fileIds } from "../../../../../returns/files"
import { askForReturn, returnsOf } from "../../../../../returns/request"
import { OUTCOMES, RETURN_REASONS } from "../../../../../returns/rules"
import { customerId, noQuery, notFound, parse } from "../../../../_lib"

const id = z.string().min(1).max(80)
const bodySchema = z.strictObject({
  pieces: z
    .array(
      z.strictObject({
        order_line_id: id,
        quantity: z.number().int().min(1).max(100),
        reason: z.enum(RETURN_REASONS),
        outcome: z.enum(OUTCOMES),
        exchange_variant_id: id.optional(),
      }),
    )
    .min(1)
    .max(100),
  files: fileIds(10).default([]),
  note: z.string().trim().max(500).nullish(),
})

const answer = async (req: MedusaRequest, res: MedusaResponse) => {
  const found = await returnsOf(sqlFrom(req.scope), String(req.params.id))
  if (!found) throw notFound("Order")
  res.json(found)
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  await answer(req, res)
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const wish = parse(bodySchema, req.body)
  const result = await askForReturn(req.scope, String(req.params.id), wish, {
    customerId: customerId(req),
  })
  if (result === null) throw notFound("Order")
  if (result === "login_needed") {
    res.status(401).json({
      type: "login_needed",
      message: "Please log in first: store credit and exchanges are kept in your account.",
    })
    return
  }
  res.status(201)
  await answer(req, res)
}
