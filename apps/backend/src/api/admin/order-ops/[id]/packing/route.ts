/**
 * GET /admin/order-ops/:id/packing: what must be packed, and the packing record (Task 7.4; AD-19).
 * POST { pieces: [{ order_line_id, tag_number, weight_dg }], files: [ids] }: writes it down and packs the order. Again as long as the parcel is in the
 * shop: corrects it. `weight_dg` is in tenths of a gram: 12.3 g is 123.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { fileIds } from "../../../../../returns/files"
import { packingOf, packOrder } from "../../../../../returns/packing"
import { TAG, tidyTag } from "../../../../../returns/rules"
import { adminId, noQuery, notFound, parse } from "../../../../_lib"

const bodySchema = z.strictObject({
  pieces: z
    .array(
      z.strictObject({
        order_line_id: z.string().min(1).max(80),
        tag_number: z
          .string()
          .max(40)
          .transform(tidyTag)
          .refine((tag) => TAG.test(tag), "is the number on the tag, for example SJ 104233"),
        weight_dg: z.number().int().min(1).max(100_000),
      }),
    )
    .min(1)
    .max(200),
  files: fileIds(20).default([]),
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const packing = await packingOf(sqlFrom(req.scope), String(req.params.id))
  if (!packing) throw notFound("Order")
  res.json({ packing })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const record = parse(bodySchema, req.body)
  const by = adminId(req) ?? "staff"
  const packing = await packOrder(req.scope, String(req.params.id), record, by)
  if (!packing) throw notFound("Order")
  res.json({ packing })
}
