/**
 * POST /admin/refund-requests/:id/account/check { matches }: the owner has compared the name of the account with the buyer's (Task 7.3; decision
 * 10). `false` deletes the account, and the customer enters another one.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { checkAccount } from "../../../../../../refunds/cash-back"
import { adminId, parse } from "../../../../../_lib"
import { changeRefund } from "../../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { matches } = parse(z.strictObject({ matches: z.boolean() }), req.body)
  const by = adminId(req) ?? "staff"
  await changeRefund(req, res, (id) => checkAccount(req.scope, id, { matches, by }))
}
