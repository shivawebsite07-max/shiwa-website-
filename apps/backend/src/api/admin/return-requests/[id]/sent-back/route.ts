/** POST /admin/return-requests/:id/sent-back { note }: a piece that didn't pass is on its way to the customer (Task 7.4; T19). The note says how, for example the courier's number */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { noteSentBack } from "../../../../../returns/decide"
import { note, parse } from "../../../../_lib"
import { changeReturn } from "../../_lib"

const bodySchema = z.strictObject({ note })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { note: text } = parse(bodySchema, req.body)
  await changeReturn(req, res, (id, by) => noteSentBack(req.scope, id, { by, note: text }))
}
