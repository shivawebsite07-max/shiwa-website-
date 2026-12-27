/**
 * GET /store/customers/me/delete-request: whether the account can be deleted now, and who gets the code.
 * POST { request_id, code }: deletes the account and data after the code (AC-05, T25). The work is done in the queue.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { maskReceiver } from "../../../../../auth/receiver"
import { creditStatement } from "../../../../../checkout/store-credit"
import { sqlFrom } from "../../../../../lib/db"
import { requestErasure } from "../../../../../privacy/delete-request"
import { parse } from "../../../../_lib"
import { acceptCode, codeFields } from "../../../auth/_lib"
import { deletionCode, deletionOf, refuseOpenOrders, whyNot } from "./_lib"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { receiver, openOrders } = await deletionOf(req)
  const possible = openOrders.length === 0
  const { balance_paise } = await creditStatement(sqlFrom(req.scope), req.auth_context.actor_id)
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({
    possible,
    open_orders: openOrders,
    reason: possible ? null : whyNot(openOrders),
    code_goes_to: maskReceiver(receiver),
    /** It ends with the account (Task 7.3): the page must say so before the customer confirms */
    store_credit_paise: balance_paise,
  })
}

const bodySchema = z.object({ request_id: codeFields.request_id, code: codeFields.code }).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const body = parse(bodySchema, req.body)
  const { receiver, openOrders } = await deletionOf(req)
  if (await refuseOpenOrders(req, res, openOrders)) return
  if (!(await acceptCode(req, res, deletionCode(req, receiver), body))) return
  await requestErasure(req.scope, req.auth_context.actor_id, receiver)
  res.status(202).json({
    status: "queued",
    message: "Your account and data are being deleted. You'll get a confirmation shortly.",
  })
}
