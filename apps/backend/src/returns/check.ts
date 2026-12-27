/**
 * The check of what came back (Task 7.4; RX-06, AD-20; PRD §11; T19; ADR 0037): tag, weight and photos against the packing record. Only a piece that
 * passes brings money, credit or a replacement. The others go back to the customer.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { OrderOpsService } from "../orders/order-ops"
import { getSetting } from "../settings"
import { changeStockStep, type StockChange } from "../workflows/catalogue/change-stock"
import { piecesOf, refuseStep, returnById, tellResult, type Return } from "./decide"
import { keepFiles, lookAtFiles } from "./files"
import { packedPieces } from "./packing"
import { CHECK_PROBLEMS, checkPiece, type CheckProblem } from "./rules"
import { settleReturn } from "./settle"

export type Checked = {
  pieces: {
    id: string
    tag_number: string | null
    weight_dg: number | null
    photos_match: boolean
    note?: string | null | undefined
    /** As good as new: it can be sold again */
    restock?: boolean | undefined
  }[]
  files: string[]
}

const wrong = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

/** Null for an unknown return */
export async function checkReturn(
  container: MedusaContainer,
  id: string,
  { pieces: seen, files: ids }: Checked,
  by: string,
): Promise<true | null> {
  const sql = sqlFrom(container)
  const before = await returnById(sql, id)
  if (!before) return null
  if (before.status !== "received") {
    throw refuseStep(
      before.status === "checked" || before.status === "settled"
        ? "This return was checked already."
        : "Please tap Received first, when the parcel is here.",
    )
  }
  const { orderId } = before
  const files = await lookAtFiles(container, ids, { orderId, purpose: "qc", by })
  if (files.length === 0) throw wrong("Please add at least one photo of what came back.")
  const { qc_weight_tolerance_dg: toleranceDg } = await getSetting(container, "order_checks")

  const failed = await inTransaction(container, async (tx) => {
    await tx("select 1 from order_ops where order_id = ? for update", [orderId])
    const found = await returnById(tx, id, { lock: true })
    if (found?.status !== "received") throw refuseStep("This return was checked already.")
    const pieces = await piecesOf(tx, id)
    const named = new Set(seen.map((one) => one.id))
    if (
      named.size !== seen.length ||
      pieces.length !== named.size ||
      !pieces.every((one) => named.has(one.id))
    ) {
      throw wrong("Please check every piece of this return, each once.")
    }
    const packed = await packedPieces(tx, orderId)
    const usedTags = new Set(
      (
        await tx<{ tag: string }>(
          "select tag_seen as tag from return_piece where order_id = ? and result = 'passed'",
          [orderId],
        )
      ).map(({ tag }) => tag),
    )
    const problemsFound: CheckProblem[] = []
    let passed = 0
    for (const piece of pieces) {
      const look = seen.find((one) => one.id === piece.id) as Checked["pieces"][number]
      const { problems, piece: match } = checkPiece(
        {
          order_line_id: piece.order_line_id,
          tag: look.tag_number,
          weight_dg: look.weight_dg,
          photos_match: look.photos_match,
        },
        { packed, usedTags, toleranceDg },
      )
      const good = problems.length === 0
      if (good && match) usedTags.add(match.tag_number)
      if (good) passed += 1
      problemsFound.push(...problems)
      await tx(
        `update return_piece set result = ?, problems = ?::jsonb, tag_seen = ?, packed_piece_id = ?, weight_dg = ?, photos_match = ?, check_note = ?,
           restock = ?, updated_at = now() where id = ?`,
        [
          good ? "passed" : "failed",
          JSON.stringify(problems),
          look.tag_number,
          match?.id ?? null,
          look.weight_dg,
          look.photos_match,
          look.note || null,
          good && look.restock === true,
          piece.id,
        ],
      )
    }
    await keepFiles(tx, files, id)
    await tx(
      `update return_request set status = ?, checked_by = ?, checked_at = now(), settled_at = case when ? then now() end, updated_at = now() where id = ?`,
      [passed > 0 ? "checked" : "settled", by, passed === 0, id],
    )
    await OrderOpsService.transition(tx, orderId, passed > 0 ? "qc_passed" : "qc_failed", {
      actor: { type: "user", id: by },
      reason:
        passed === pieces.length
          ? "Checked: all right"
          : `Checked: ${pieces.length - passed} of ${pieces.length} didn't pass`,
    })
    return [...new Set(problemsFound)]
  })
  await afterCheck(container, before, failed)
  return true
}

/** The check is saved. If one of these stops, the minute job goes on with the money. */
async function afterCheck(
  container: MedusaContainer,
  { id, orderId, number }: Return,
  failed: CheckProblem[],
): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const tryTo = (what: string, work: Promise<unknown>) =>
    work.catch((error: unknown) => {
      logger.error(`Return ${id}: ${what} failed for now: ${errorNote(error)}`)
    })
  if (failed.length > 0) {
    const reasons = failed.map((problem) => CHECK_PROBLEMS[problem]).join("; ")
    await tryTo(
      "message",
      tellResult(
        container,
        { orderId, number },
        {
          key: `return-failed:${id}`,
          result: `a piece didn't pass our check: ${reasons}`,
          next: "we send it back to you with photos of our check. There is no refund for it",
        },
      ),
    )
    await alertOwner(logger, {
      severity: "warning",
      key: `return:failed:${id}`,
      title: "A returned piece didn't pass the check",
      details: `Return ${id}: ${reasons}. Please send it back to the customer and tap Sent back.`,
    })
  }
  await tryTo("restock", restock(container, id))
  await tryTo("payment", settleReturn(container, id))
}

const changeStock = createWorkflow(
  "restock-returned-pieces",
  (changes: StockChange[]) => new WorkflowResponse(changeStockStep(changes)),
)

/** Every minute: pieces that didn't get back into the stock at once, because somebody was buying them or the database didn't answer. */
export async function restockLate(container: MedusaContainer): Promise<void> {
  const due = await sqlFrom(container)<{ id: string }>(
    "select distinct return_id as id from return_piece where restock and restocked_at is null and result = 'passed' limit 20",
  )
  for (const { id } of due) {
    await restock(container, id).catch((error: unknown) => {
      container
        .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
        .error(`Return ${id}: restock failed again: ${errorNote(error)}`)
    })
  }
}

/** Pieces that can be sold again go back into the stock, each once. */
export async function restock(container: MedusaContainer, returnId: string): Promise<void> {
  const sql = sqlFrom(container)
  const due = await sql<{ id: string }>(
    "select id from return_piece where return_id = ? and restock and restocked_at is null order by id",
    [returnId],
  )
  for (const { id } of due) {
    // Written down first: rather one piece too few in the shop than one that doesn't exist
    const place = await claim(sql, id)
    if (!place) continue
    try {
      await changeStock(container).run({ input: [{ ...place, change: 1 }] })
    } catch (error) {
      await sql("update return_piece set restocked_at = null where id = ?", [id])
      throw error
    }
  }
}

/** Where the piece was taken from when it was sold */
async function claim(
  sql: Sql,
  pieceId: string,
): Promise<{ itemId: string; locationId: string } | undefined> {
  const [place] = await sql<{ itemId: string; locationId: string }>(
    `update return_piece p set restocked_at = now(), updated_at = now() from checkout_hold_line l
     where p.id = ? and p.restocked_at is null and l.order_line_id = p.order_line_id
     returning l.inventory_item_id as "itemId", l.location_id as "locationId"`,
    [pieceId],
  )
  return place
}
