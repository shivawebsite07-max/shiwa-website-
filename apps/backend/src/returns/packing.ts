/**
 * The packing record (Task 7.4; AD-19; PRD §11, §17; T19; ADR 0037): for every piece its tag number and its weight, photos, and a video for orders
 * above the set amount. Writing it down packs the order. As long as the parcel is in the shop a mistake can be corrected.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { InvoiceProblem } from "../invoicing/build"
import { needsEwayBill } from "../invoicing/eway"
import { issueInvoice } from "../invoicing/issue"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatINR } from "../lib/money"
import { OrderOpsService } from "../orders/order-ops"
import { getSetting } from "../settings"
import { filesOf, keepFiles, lookAtFiles } from "./files"
import type { PackedPiece } from "./rules"

const wrong = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

/** The pieces, and the closed parcel with its label */
export const LEAST_PACKING_PHOTOS = 2

export type ToPack = {
  pieces: { order_line_id: string; tag_number: string; weight_dg: number }[]
  files: string[]
}
type Order = { snapshot: Snapshot; status: string; to_check: boolean }
const orderOf = async (sql: Sql, orderId: string, lock = false): Promise<Order | undefined> =>
  (
    await sql<Order>(
      `select a.snapshot, s.status, s.review_reasons <> '[]'::jsonb and s.review_cleared_at is null as to_check
       from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ?${lock ? " for update of s" : ""}`,
      [orderId],
    )
  )[0]

/** Null for an unknown order */
export async function packOrder(
  container: MedusaContainer,
  orderId: string,
  { pieces, files: ids }: ToPack,
  by: string,
) {
  const seen = await orderOf(sqlFrom(container), orderId)
  if (!seen) return null
  if (!["paid", "cod_confirmed", "packed"].includes(seen.status)) {
    throw refuse(`This order is ${seen.status}, so it can't be packed.`)
  }
  if (seen.to_check) throw refuse("This order must be checked before it is packed.")
  const missing = seen.snapshot.lines.filter(
    ({ order_line_id, quantity }) =>
      pieces.filter((piece) => piece.order_line_id === order_line_id).length !== quantity,
  )
  const known = new Set(seen.snapshot.lines.map(({ order_line_id }) => order_line_id))
  if (missing.length > 0 || pieces.some(({ order_line_id }) => !known.has(order_line_id))) {
    throw wrong(
      `Every piece of the order needs its own tag number and weight. Please check: ${missing.map(({ title, quantity }) => `${quantity} × ${title}`).join(", ") || "a piece isn't in this order"}.`,
    )
  }
  if (new Set(pieces.map(({ tag_number }) => tag_number)).size !== pieces.length) {
    throw wrong("Two pieces have the same tag number.")
  }
  const about = { orderId, purpose: "packing", by } as const
  const files = await lookAtFiles(container, ids, about)
  const { packing_video_above_paise } = await getSetting(container, "returns")

  await inTransaction(container, async (sql) => {
    const order = (await orderOf(sql, orderId, true)) as Order
    const [used] = await sql<{ tag: string }>(
      "select tag_number as tag from packed_piece where tag_number = any(?) and order_id <> ? limit 1",
      [pieces.map(({ tag_number }) => tag_number), orderId],
    )
    if (used) throw refuse(`Tag ${used.tag} is on another piece already. Please use a new one.`)
    await sql("delete from packed_piece where order_id = ?", [orderId])
    await sql(
      `insert into packing_record (id, order_id, pieces, packed_by, packed_at) values (?, ?, ?, ?, now())
       on conflict (order_id) do update set pieces = excluded.pieces, packed_by = excluded.packed_by, packed_at = now(), updated_at = now()`,
      [letterId("pack"), orderId, pieces.length, by],
    )
    for (const { order_line_id, tag_number, weight_dg } of pieces) {
      await sql(
        "insert into packed_piece (id, order_id, order_line_id, tag_number, weight_dg) values (?, ?, ?, ?, ?)",
        [letterId("ppiece"), orderId, order_line_id, tag_number, weight_dg],
      )
    }
    if (files.length > 0) await keepFiles(sql, files)
    const kinds = await sql<{ kind: string; count: number }>(
      `select kind, count(*)::int as count from proof_file where order_id = ? and purpose = 'packing' and status in ('sent', 'ready') group by kind`,
      [orderId],
    )
    const has = (kind: string) => kinds.find((one) => one.kind === kind)?.count ?? 0
    if (has("photo") < LEAST_PACKING_PHOTOS) {
      throw wrong(
        "Please add at least two photos: the pieces, and the closed parcel with its label.",
      )
    }
    if (order.snapshot.grand_total_paise > packing_video_above_paise && has("video") === 0) {
      throw wrong(
        `Orders above ${formatINR(packing_video_above_paise)} also need a short video of the packing.`,
      )
    }
    if (order.status === "packed") return
    await OrderOpsService.transition(sql, orderId, "packed", {
      actor: { type: "user", id: by },
      reason: "Packed, with its packing record",
    })
    // The invoice travels with the parcel. A paid order has it since its payment, a cash order gets it now
    try {
      await issueInvoice(sql, orderId)
    } catch (error) {
      if (!(error instanceof InvoiceProblem)) throw error
      throw refuse(`This order can't be packed, because it has no invoice. ${error.message}.`)
    }
  })
  return packingOf(sqlFrom(container), orderId)
}

export const packedPieces = (sql: Sql, orderId: string): Promise<PackedPiece[]> =>
  sql<PackedPiece>(
    "select id, order_id, order_line_id, tag_number, weight_dg from packed_piece where order_id = ? order by order_line_id, tag_number",
    [orderId],
  )

/** For the staff: what must be packed, and what was written down. Null for an unknown order */
export async function packingOf(sql: Sql, orderId: string) {
  const order = await orderOf(sql, orderId)
  if (!order) return null
  const [[record], pieces, files, needs_eway_bill] = await Promise.all([
    sql<{ packed_by: string; packed_at: Date }>(
      "select packed_by, packed_at from packing_record where order_id = ?",
      [orderId],
    ),
    packedPieces(sql, orderId),
    filesOf(sql, { orderId, purpose: "packing" }),
    needsEwayBill(sql, orderId),
  ])
  return {
    order_id: orderId,
    status: order.status,
    /** The parcel may not leave without one (PRD §20) */
    needs_eway_bill,
    lines: order.snapshot.lines.map((line) => ({
      order_line_id: line.order_line_id,
      title: line.title,
      sku: line.details.sku,
      quantity: line.quantity,
    })),
    packed_by: record?.packed_by ?? null,
    packed_at: record?.packed_at ?? null,
    pieces: pieces.map(({ order_line_id, tag_number, weight_dg }) => ({
      order_line_id,
      tag_number,
      weight_dg,
    })),
    files,
  }
}
