/**
 * GET /admin/order-ops/:id/evidence: everything the shop knows about an order, as a ZIP for the customer's bank (Task 7.5; PRD §11). For the owner:
 * it holds the buyer's name and address. Every download is in the log.
 */
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { evidencePack } from "../../../../../disputes/evidence"
import { adminId, noQuery, notFound } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const pack = await evidencePack(req.scope, String(req.params.id), adminId(req) ?? "staff")
  if (!pack) throw notFound("Order")
  res.setHeader("Content-Type", "application/zip")
  res.setHeader("Content-Disposition", `attachment; filename="${pack.name}"`)
  res.setHeader("Cache-Control", "no-store")
  // Piece by piece: with videos it can be large. A download that breaks off ends here too
  await pipeline(Readable.from(pack.parts, { objectMode: false }), res)
}
