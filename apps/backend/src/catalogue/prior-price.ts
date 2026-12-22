/**
 * The "prior price" shown next to a discount (PD-04; E-Commerce Amendment Rules 2026, from 1 Jan 2027).
 *
 * Owner decision, 21 Dec 2026 (docs/decisions.md Part 0, item 7): the 30 days counted are the ones BEFORE the sale
 * began, and the sale's own price is left out. Pure functions, no clock and no database: see docs/adr/0010.
 */
import type { Paise } from "../lib/money"
import { PRIOR_PRICE_DAYS } from "./settings"

const DAY_MS = 86_400_000

export type HistoryRow = {
  price_paise: Paise
  price_type: "base" | "sale"
  price_list_id: string | null
  valid_from: Date
  valid_to: Date | null
}

/** A stretch of time during which customers paid one price. */
export type Segment = {
  price: Paise
  /** The price list, or null for the normal price */
  listId: string | null
  from: number
  to: number
}

/** What customers paid over time: the sale price while a sale row covers the moment, otherwise the base price. */
export function priceTimeline(rows: HistoryRow[]): Segment[] {
  const spans = rows
    .map((row) => ({
      row,
      from: row.valid_from.getTime(),
      to: row.valid_to?.getTime() ?? Number.POSITIVE_INFINITY,
    }))
    .filter((span) => span.to > span.from)
  const times = [...new Set(spans.flatMap((span) => [span.from, span.to]))].sort((a, b) => a - b)
  const timeline: Segment[] = []
  for (const [index, from] of times.entries()) {
    const to = times[index + 1]
    if (to === undefined) break
    const covering = spans.filter((span) => span.from <= from && span.to >= to)
    const now =
      covering.find((span) => span.row.price_type === "sale") ??
      covering.find((span) => span.row.price_type === "base")
    if (!now) continue
    const last = timeline.at(-1)
    const { price_paise: price, price_list_id: listId } = now.row
    if (last && last.to === from && last.price === price && last.listId === listId) last.to = to
    else timeline.push({ price, listId, from, to })
  }
  return timeline
}

/**
 * Lowest price in the 30 days before the current price began. Null if there is no price at `at`.
 *
 * - A sale (price list) counts as one sale while its price only goes down, so a deeper cut halfway doesn't
 *   restart the 30 days. If the price went up inside the same list, the cheaper stretch before it counts.
 * - A normal price that has stood for 30 days or more is its own prior price: it is not a price cut any more.
 * - If the piece had no price before (a new product), the current price itself is returned: no claim is made.
 */
export function lowestPriceInPrevious30Days(rows: HistoryRow[], at: Date): Paise | null {
  const now = at.getTime()
  const timeline = priceTimeline(rows)
  let index = timeline.findIndex((segment) => segment.from <= now && now < segment.to)
  const current = timeline[index]
  if (!current) return null

  let start = current.from
  if (current.listId) {
    let price = current.price
    for (index -= 1; index >= 0; index--) {
      const earlier = timeline[index] as Segment
      if (earlier.listId !== current.listId || earlier.to !== start || earlier.price < price) break
      start = earlier.from
      price = earlier.price
    }
  } else if (now - start >= PRIOR_PRICE_DAYS * DAY_MS) {
    return current.price
  }

  const windowStart = start - PRIOR_PRICE_DAYS * DAY_MS
  const before = timeline.filter((segment) => segment.from < start && segment.to > windowStart)
  return before.length === 0 ? current.price : Math.min(...before.map((segment) => segment.price))
}
