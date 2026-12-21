/** POST /store/search/clicks { search_id, product_id }: which result was opened (SR-06). Never fails loudly. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { logClick } from "../../../../catalogue/search-log"
import { sqlFrom } from "../../../../lib/db"
import { parse } from "../../../_lib"

const bodySchema = z
  .object({
    search_id: z.string().regex(/^slog_\w{10,40}$/),
    product_id: z.string().regex(/^\w{1,64}$/),
  })
  .strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { search_id, product_id } = parse(bodySchema, req.body)
  await logClick(sqlFrom(req.scope), search_id, product_id)
  // The same answer for unknown ids, so nothing can be guessed from it
  res.status(202).json({ ok: true })
}
