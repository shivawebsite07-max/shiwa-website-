/** POST /admin/cod-blocks/:id/lift: allows cash on delivery again. The entry stays, with who lifted it. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { liftCodBlock, listCodBlocks } from "../../../../../checkout/cod-blocks"
import { sqlFrom } from "../../../../../lib/db"
import { adminId, parse } from "../../../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(z.object({ id: z.string().regex(/^\w{1,64}$/) }).strict(), req.params)
  const sql = sqlFrom(req.scope)
  await liftCodBlock(sql, id, adminId(req) ?? "admin")
  res.json({ cod_blocks: await listCodBlocks(sql) })
}
