/**
 * How much goes back for pieces of an order (Task 7.2; PRD §11: "the server calculates the refund amount from the order lines"; ADR 0035).
 * Worked out from what the customer paid (the snapshot), so the coupon and the saving for paying online are already taken off each piece.
 */
import { MedusaError } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { shareOut, type Paise } from "../lib/money"

type Amounts = Pick<
  Snapshot,
  "grand_total_paise" | "shipping_paise" | "gift_wrap_paise" | "cod_fee_paise"
> & {
  lines: Pick<Snapshot["lines"][number], "order_line_id" | "quantity" | "to_pay_paise">[]
}
export type Piece = { order_line_id: string; quantity: number }

/** What one piece of a line cost, for each of them. Together exactly what was paid for the line. */
const perUnit = ({ quantity, to_pay_paise }: Amounts["lines"][number]): Paise[] =>
  shareOut(
    to_pay_paise,
    // The same weight for each. No piece can be worth more than the line
    Array.from({ length: quantity }, () => to_pay_paise),
  )

const sum = (amounts: readonly Paise[]): Paise => amounts.reduce((a, b) => a + b, 0)

/** `before`: pieces of the same order that have been given back already. Throws for more pieces than were bought. */
export function valueOfPieces(
  order: Amounts,
  pieces: readonly Piece[],
  before: readonly Piece[] = [],
): Paise {
  const count = (list: readonly Piece[], id: string) =>
    sum(list.filter(({ order_line_id }) => order_line_id === id).map(({ quantity }) => quantity))
  for (const { order_line_id, quantity } of pieces) {
    const line = order.lines.find((one) => one.order_line_id === order_line_id)
    const wanted = count(pieces, order_line_id)
    if (!line || quantity < 1 || count(before, order_line_id) + wanted > line.quantity) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "These pieces aren't in the order, or were given back before.",
      )
    }
  }
  return sum(
    order.lines.map((line) => {
      const start = count(before, line.order_line_id)
      return sum(perUnit(line).slice(start, start + count(pieces, line.order_line_id)))
    }),
  )
}

/** Delivery, gift wrap and COD fee. They go back when the whole order was our fault or never arrived ("full refund"). */
export const chargesOf = (order: Amounts): Paise =>
  order.shipping_paise + order.gift_wrap_paise + order.cod_fee_paise

/** Have all pieces of the order come back? */
export const isWholeOrder = (order: Amounts, back: readonly Piece[]): boolean =>
  sum(order.lines.map(({ quantity }) => quantity)) === sum(back.map(({ quantity }) => quantity))
