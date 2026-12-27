/**
 * POST /admin/return-requests/:id/check { pieces: [{ id, tag_number, weight_dg, photos_match, note?, restock? }], files: [ids] }: the check of every piece
 * against the packing record (Task 7.4; RX-06, AD-20, T19). Whether it passes is worked out by the shop. `tag_number: null`: missing or broken.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { checkReturn } from "../../../../../returns/check"
import { fileIds } from "../../../../../returns/files"
import { tidyTag } from "../../../../../returns/rules"
import { note, parse } from "../../../../_lib"
import { changeReturn } from "../../_lib"

const bodySchema = z.strictObject({
  pieces: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(80),
        tag_number: z.string().min(1).max(40).transform(tidyTag).nullable(),
        weight_dg: z.number().int().min(1).max(100_000).nullable(),
        photos_match: z.boolean(),
        note: note.nullish(),
        restock: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(200),
  files: fileIds(20),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const seen = parse(bodySchema, req.body)
  await changeReturn(req, res, (id, by) => checkReturn(req.scope, id, seen, by))
}
