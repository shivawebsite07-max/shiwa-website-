/**
 * Is what we promised really there? (Task 6.7; N14; ADR 0024, section 6; ADR 0029.) Usually it finds nothing: the locks and the trigger of
 * the checkout prevent it. Medusa keeps a counter of reserved pieces next to the reservations, and the two can drift apart after a crash.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { freeLines, LockBusy, withStockLocks } from "../checkout/stock"
import { sqlFrom, type Sql } from "../lib/db"
import { alertOwner } from "../lib/owner-alerts"
import { recordRun, type Found } from "./runs"

export const reconcileStock = (container: MedusaContainer): Promise<Found | null> =>
  recordRun(container, "stock", () => compare(container))

type Level = { item: string; location: string; sku: string | null; counter: number; real: number }
const RESERVED = `coalesce((select sum(r.quantity) from reservation_item r where r.inventory_item_id = l.inventory_item_id
  and r.location_id = l.location_id and r.deleted_at is null), 0)`
const levels = (sql: Sql, where: string, values: string[] = []) =>
  sql<Level>(
    `select l.inventory_item_id as item, l.location_id as location, i.sku, l.reserved_quantity::float8 as counter, ${RESERVED}::float8 as real
     from inventory_level l join inventory_item i on i.id = l.inventory_item_id where l.deleted_at is null and ${where} order by i.sku`,
    values,
  )
const DRIFTED = `l.reserved_quantity <> ${RESERVED}`

async function compare(container: MedusaContainer): Promise<Found> {
  const sql = sqlFrom(container)
  const freed = await freeForgotten(container, sql)
  const corrected: string[] = []
  for (const { item, location, sku } of await levels(sql, DRIFTED)) {
    // Somebody is selling this piece right now: next time
    await withStockLocks(container, [item], async () => {
      const [now] = await levels(
        sql,
        `l.inventory_item_id = ? and l.location_id = ? and ${DRIFTED}`,
        [item, location],
      )
      if (!now) return
      // Medusa ignores this column in `updateInventoryLevels`, so the one way is SQL. It keeps the number twice
      await sql(
        `update inventory_level l set reserved_quantity = ${RESERVED}, updated_at = now(),
           raw_reserved_quantity = jsonb_build_object('value', trim_scale(${RESERVED})::text, 'precision', 20)
         where l.inventory_item_id = ? and l.location_id = ? and l.deleted_at is null`,
        [item, location],
      )
      corrected.push(`${sku ?? item}: ${now.counter} → ${now.real}`)
    }).catch(unlessBusy)
  }
  // Made-to-order pieces may be promised without stock
  const short = await sql<{ sku: string | null; stock: number; promised: number }>(
    `select i.sku, l.stocked_quantity::float8 as stock, sum(r.quantity)::float8 as promised from inventory_level l
     join inventory_item i on i.id = l.inventory_item_id
     join reservation_item r on r.inventory_item_id = l.inventory_item_id and r.location_id = l.location_id and r.deleted_at is null
       and not coalesce(r.allow_backorder, false)
     where l.deleted_at is null group by l.id, i.sku having sum(r.quantity) > l.stocked_quantity order by i.sku`,
  )
  const [{ count } = { count: 0 }] = await sql<{ count: number }>(
    "select count(*)::int as count from inventory_level where deleted_at is null",
  )
  await tell(container, { corrected, freed, short })
  const details = {
    ...(corrected.length ? { corrected } : {}),
    ...(freed.length ? { freed } : {}),
    ...(short.length ? { short } : {}),
  }
  return {
    checked: count,
    fixed: corrected.length + freed.length,
    mismatches: short.length,
    ...(Object.keys(details).length ? { details } : {}),
  }
}

/** Pieces that are still set aside for a payment that ended long ago */
async function freeForgotten(container: MedusaContainer, sql: Sql): Promise<string[]> {
  const FORGOTTEN = `from reservation_item r join checkout_hold_line l on l.order_line_id = r.line_item_id
    join checkout_hold h on h.id = l.hold_id
    where r.deleted_at is null and h.status in ('expired', 'closed') and h.released_at < now() - interval '5 minutes'`
  const rows = await sql<{ line: string; item: string }>(
    `select r.line_item_id as line, r.inventory_item_id as item ${FORGOTTEN}`,
  )
  const freed: string[] = []
  for (const { line, item } of rows) {
    await withStockLocks(container, [item], async () => {
      const [still] = await sql(`select 1 ${FORGOTTEN} and r.line_item_id = ?`, [line])
      if (!still) return
      await freeLines(container, [{ orderLineId: line }])
      freed.push(line)
    }).catch(unlessBusy)
  }
  return freed
}

const unlessBusy = (error: unknown) => {
  if (!(error instanceof LockBusy)) throw error
}

async function tell(
  container: MedusaContainer,
  {
    corrected,
    freed,
    short,
  }: {
    corrected: string[]
    freed: string[]
    short: { sku: string | null; stock: number; promised: number }[]
  },
): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  if (corrected.length + freed.length > 0) {
    await alertOwner(logger, {
      severity: "warning",
      key: "reconciliation:stock:corrected",
      title: "The shop had counted some pieces wrongly and has corrected it",
      details: `${[...corrected, ...freed].slice(0, 10).join("; ")}. You don't need to do anything. If this happens often, please tell the developer.`,
    })
  }
  if (short.length > 0) {
    const pieces = short.map(
      ({ sku, stock, promised }) => `${sku ?? "?"}: ${promised} promised, ${stock} in stock`,
    )
    await alertOwner(logger, {
      severity: "critical",
      key: "reconciliation:stock:short",
      title: "More pieces are promised to customers than there are",
      details: `${pieces.slice(0, 10).join("; ")}. Please count these pieces and correct the stock, or call the customers.`,
    })
  }
}
