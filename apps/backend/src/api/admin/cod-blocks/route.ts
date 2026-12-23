/** GET and POST /admin/cod-blocks { who, reason }: customers and phone numbers without cash on delivery (Task 5.4, CO-07). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { addCodBlock, listCodBlocks } from "../../../checkout/cod-blocks"
import { sqlFrom } from "../../../lib/db"
import { adminId, parse } from "../../_lib"

const bodySchema = z
  .object({ who: z.string().trim().min(1).max(200), reason: z.string().trim().min(3).max(200) })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ cod_blocks: await listCodBlocks(sqlFrom(req.scope)) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { who, reason } = parse(bodySchema, req.body)
  const sql = sqlFrom(req.scope)
  await addCodBlock(sql, who, reason, adminId(req) ?? "admin")
  res.status(201).json({ cod_blocks: await listCodBlocks(sql) })
}
