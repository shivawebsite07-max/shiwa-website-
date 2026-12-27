/** GET /store/customers/me/store-credit: the balance, and how it came about (Task 7.3; RX-05). */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { creditStatement } from "../../../../../checkout/store-credit"
import { sqlFrom } from "../../../../../lib/db"
import { orderNumber } from "../../../../../orders/find-for-tracking"
import { noQuery } from "../../../../_lib"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const { lines, ...sums } = await creditStatement(sqlFrom(req.scope), req.auth_context.actor_id)
  res.json({
    store_credit: {
      ...sums,
      lines: lines.map(({ number, ...line }) => ({
        ...line,
        number: number === null ? null : orderNumber(number),
      })),
    },
  })
}
