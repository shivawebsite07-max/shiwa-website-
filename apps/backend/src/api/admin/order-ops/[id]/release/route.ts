/** POST /admin/order-ops/:id/release { reason }: the owner has checked the order, it may be packed (AD-17, Task 6.5). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { inTransaction } from "../../../../../lib/db"
import { OrderOpsService } from "../../../../../orders/order-ops"
import { adminId, note, parse } from "../../../../_lib"
import { changeOrder } from "../../_lib"

const bodySchema = z.strictObject({ reason: note })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { reason: why } = parse(bodySchema, req.body)
  await changeOrder(req, res, (orderId) =>
    inTransaction(req.scope, (sql) =>
      OrderOpsService.release(sql, orderId, adminId(req) ?? "staff", why),
    ),
  )
}
