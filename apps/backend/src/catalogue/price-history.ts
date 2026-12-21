/**
 * Keeps `price_history` complete (Task 3.4, docs/adr/0010).
 *
 * `syncPriceHistory` compares the prices in Medusa's Pricing Module with the open history rows and writes the
 * difference. It can run any number of times, for any variants, from any trigger: price events, the import, the
 * every-minute job for scheduled sales, and the nightly check of everything.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { generateEntityId } from "@medusajs/framework/utils"

import { inTransaction, type Sql } from "../lib/db"
import { fromMedusaAmount, type Paise } from "../lib/money"
import type { ChangedBy } from "../modules/jewellery/service"
import type { HistoryRow } from "./prior-price"

type PriceState = { base: Paise | null; sale: Paise | null; listId: string | null }
type OpenRow = {
  id: string
  variant_id: string
  price_type: "base" | "sale"
  price: string
  price_list_id: string | null
  valid_from: Date
}

const SYSTEM: ChangedBy = { source: "system", changed_by: null }

/**
 * Prices every shopper sees at a moment, by Medusa's rules (@medusajs/pricing 2.25.1: an active "override" list
 * wins; a "sale" list only counts when it is cheaper). Prices with rules (one customer group, a quantity) are not
 * the public price and are left out. Read with SQL, not calculatePrices, because that can only answer for "now"
 * and we also need the exact minute a scheduled sale began. An integration test checks that both agree.
 */
async function pricesAt(
  sql: Sql,
  variantIds: string[],
  at: Date,
): Promise<Map<string, PriceState>> {
  const rows = await sql<{
    variant_id: string
    amount: string
    list_id: string | null
    list_type: "sale" | "override" | null
  }>(
    `select l.variant_id, p.amount::text as amount, pl.id as list_id, pl.type as list_type
     from product_variant_price_set l
     join product_variant v on v.id = l.variant_id and v.deleted_at is null
     join price p on p.price_set_id = l.price_set_id
     left join price_list pl on pl.id = p.price_list_id
     where l.variant_id = any(?) and l.deleted_at is null and p.deleted_at is null
       and p.currency_code = 'inr' and coalesce(p.rules_count, 0) = 0
       and coalesce(p.min_quantity, 1) <= 1
       and (p.price_list_id is null
            or (pl.deleted_at is null and pl.status = 'active' and coalesce(pl.rules_count, 0) = 0
                and (pl.starts_at is null or pl.starts_at <= ?) and (pl.ends_at is null or pl.ends_at > ?)))
     order by p.amount, p.id`,
    [variantIds, at, at],
  )
  const states = new Map<string, PriceState>()
  for (const id of variantIds) {
    const own = rows.filter((row) => row.variant_id === id)
    const base = own.find((row) => !row.list_id)
    const basePaise = base ? fromMedusaAmount(base.amount) : null
    const override = own.find((row) => row.list_type === "override")
    const sale = own.find((row) => row.list_type === "sale")
    const list =
      override ??
      (sale && (basePaise === null || fromMedusaAmount(sale.amount) < basePaise) ? sale : undefined)
    states.set(id, {
      base: basePaise,
      sale: list ? fromMedusaAmount(list.amount) : null,
      listId: list?.list_id ?? null,
    })
  }
  return states
}

/** Writes the state at one moment. Returns the variants whose history changed. */
async function applyState(
  sql: Sql,
  variantIds: string[],
  at: Date,
  by: ChangedBy,
): Promise<string[]> {
  if (variantIds.length === 0) return []
  const states = await pricesAt(sql, variantIds, at)
  const open = await sql<OpenRow>(
    `select id, variant_id, price_type, price_paise::text as price, price_list_id, valid_from
     from price_history where variant_id = any(?) and valid_to is null`,
    [variantIds],
  )
  const changed = new Set<string>()
  for (const [variantId, state] of states) {
    for (const type of ["base", "sale"] as const) {
      const wanted = state[type]
      const listId = type === "sale" ? state.listId : null
      const current = open.find((row) => row.variant_id === variantId && row.price_type === type)
      if (current && Number(current.price) === wanted && current.price_list_id === listId) continue
      if (!current && wanted === null) continue
      changed.add(variantId)
      if (current) {
        await sql(
          "update price_history set valid_to = greatest(?::timestamptz, valid_from), updated_at = now() where id = ?",
          [at, current.id],
        )
      }
      if (wanted !== null) {
        await sql(
          `insert into price_history
             (id, variant_id, price_paise, price_type, price_list_id, valid_from, source, changed_by)
           values (?, ?, ?, ?, ?, greatest(?::timestamptz, ?::timestamptz), ?, ?)`,
          [
            generateEntityId(undefined, "phist"),
            variantId,
            wanted,
            type,
            listId,
            at,
            current?.valid_from ?? at,
            by.source,
            by.changed_by,
          ],
        )
      }
    }
  }
  return [...changed]
}

/**
 * Start and end times of sales that passed since a variant's last recorded change, oldest first. A list that was
 * edited after such a time is left out: nobody can say what it held then, so its change counts from now.
 */
async function passedSaleTimes(
  sql: Sql,
  variantIds: string[],
  now: Date,
): Promise<{ at: Date; variantIds: string[] }[]> {
  const rows = await sql<{ at: Date; variant_ids: string[] }>(
    `with last_change as (
       select variant_id, max(greatest(valid_from, valid_to)) as at from price_history
       where variant_id = any(?) group by variant_id
     )
     select t.at, array_agg(distinct l.variant_id) as variant_ids
     from product_variant_price_set l
     join last_change c on c.variant_id = l.variant_id
     join price p on p.price_set_id = l.price_set_id and p.deleted_at is null
     join price_list pl on pl.id = p.price_list_id and pl.deleted_at is null and pl.status = 'active'
     cross join lateral (values (pl.starts_at), (pl.ends_at)) as t(at)
     where l.deleted_at is null and t.at > c.at and t.at <= ?
       and pl.updated_at <= t.at and p.updated_at <= t.at
     group by t.at order by t.at`,
    [variantIds, now],
  )
  return rows.map((row) => ({ at: row.at, variantIds: row.variant_ids }))
}

export type SyncOptions = { by?: ChangedBy; now?: Date }

/** Brings the history of these variants up to date. Returns the variants whose history changed. */
export async function syncPriceHistory(
  container: MedusaContainer,
  variantIds: string[],
  { by = SYSTEM, now }: SyncOptions = {},
): Promise<string[]> {
  if (variantIds.length === 0) return []
  return inTransaction(container, async (sql) => {
    // One writer at a time, and prices are read after the lock: an older read can never overwrite a newer one
    await sql("select pg_advisory_xact_lock(hashtextextended('price_history', 0))")
    const at = now ?? new Date()
    const changed = new Set<string>()
    for (const moment of await passedSaleTimes(sql, variantIds, at)) {
      const scheduled: ChangedBy = { source: "scheduled", changed_by: null }
      for (const id of await applyState(sql, moment.variantIds, moment.at, scheduled))
        changed.add(id)
    }
    for (const id of await applyState(sql, variantIds, at, by)) changed.add(id)
    return [...changed]
  })
}

/**
 * Notes who made a change. The history row may already have been written by the event that followed the change
 * (as "system"), so this syncs and then signs the unsigned rows written since the request began.
 */
export async function recordPriceChange(
  container: MedusaContainer,
  variantIds: string[],
  by: ChangedBy,
  since: Date,
): Promise<void> {
  if (variantIds.length === 0) return
  await syncPriceHistory(container, variantIds, { by })
  await inTransaction(container, (sql) =>
    sql(
      `update price_history set source = ?, changed_by = ?, updated_at = now()
       where variant_id = any(?) and source = 'system' and changed_by is null and valid_from >= ?`,
      [by.source, by.changed_by, variantIds, since],
    ),
  )
}

/** Variants in a sale that started or ended in the last hours (the every-minute job). */
export async function variantsWithDueSales(sql: Sql, now: Date, hours = 48): Promise<string[]> {
  const rows = await sql<{ variant_id: string }>(
    `select distinct l.variant_id from price_list pl
     join price p on p.price_list_id = pl.id and p.deleted_at is null
     join product_variant_price_set l on l.price_set_id = p.price_set_id and l.deleted_at is null
     left join price_history h on h.variant_id = l.variant_id and h.price_type = 'sale' and h.valid_to is null
     where pl.deleted_at is null and pl.status = 'active' and (
       (pl.starts_at between ?::timestamptz - make_interval(hours => ?) and ? and (pl.ends_at is null or pl.ends_at > ?)
          and h.price_list_id is distinct from pl.id)
       or (pl.ends_at <= ? and h.price_list_id = pl.id))`,
    [now, hours, now, now, now],
  )
  return rows.map((row) => row.variant_id)
}

/** History rows needed for the prior price, per variant. */
export async function historyFor(
  sql: Sql,
  variantIds: string[],
): Promise<Map<string, HistoryRow[]>> {
  const rows = await sql<HistoryRow & { variant_id: string }>(
    `select variant_id, price_paise::float8 as price_paise, price_type, price_list_id, valid_from, valid_to
     from price_history where variant_id = any(?) order by variant_id, valid_from`,
    [variantIds],
  )
  const byVariant = new Map<string, HistoryRow[]>()
  for (const { variant_id, ...row } of rows) {
    byVariant.set(variant_id, [...(byVariant.get(variant_id) ?? []), row])
  }
  return byVariant
}

/** Variant ids behind any price ids, deleted prices included. */
export async function variantsOfPrices(sql: Sql, priceIds: string[]): Promise<string[]> {
  const rows = await sql<{ variant_id: string }>(
    `select distinct l.variant_id from price p
     join product_variant_price_set l on l.price_set_id = p.price_set_id
     where p.id = any(?)`,
    [priceIds],
  )
  return rows.map((row) => row.variant_id)
}

export async function variantsOfPriceLists(sql: Sql, priceListIds: string[]): Promise<string[]> {
  const rows = await sql<{ variant_id: string }>(
    `select distinct l.variant_id from price p
     join product_variant_price_set l on l.price_set_id = p.price_set_id
     where p.price_list_id = any(?)`,
    [priceListIds],
  )
  return rows.map((row) => row.variant_id)
}

export type InflatedMrp = {
  price_list_id: string
  price_list_title: string
  starts_at: Date | null
  product_id: string
  product_code: string
  variant_id: string
  mrp: number
  lowest_mrp_30_days: number
}

/**
 * Sales that are running or planned on a piece whose MRP was raised in the 30 days before the sale (PRD §21 "no
 * inflated MRP", conflict C7). Shown as a warning in admin; the owner decides.
 */
export async function findInflatedMrp(sql: Sql, priceListId?: string): Promise<InflatedMrp[]> {
  const rows = await sql<
    Omit<InflatedMrp, "mrp" | "lowest_mrp_30_days"> & { mrp: string; low: string }
  >(
    `select pl.id as price_list_id, pl.title as price_list_title, pl.starts_at, d.product_id, d.product_code,
            vd.variant_id, vd.mrp_paise::text as mrp, min(h.mrp_paise)::text as low
     from price_list pl
     join price p on p.price_list_id = pl.id and p.deleted_at is null
     join product_variant_price_set l on l.price_set_id = p.price_set_id and l.deleted_at is null
     join jewellery_variant_details vd on vd.variant_id = l.variant_id and vd.deleted_at is null
     join jewellery_product_details d on d.product_id = vd.product_id and d.deleted_at is null
     join jewellery_mrp_history h on h.variant_id = vd.variant_id and h.mrp_paise < vd.mrp_paise
       and h.valid_to > coalesce(pl.starts_at, pl.created_at) - interval '30 days'
     where pl.deleted_at is null and (pl.ends_at is null or pl.ends_at > now())
       and (?::text is null or pl.id = ?)
     group by pl.id, d.product_id, d.product_code, vd.variant_id, vd.mrp_paise
     order by pl.starts_at nulls first, d.product_code`,
    [priceListId ?? null, priceListId ?? null],
  )
  return rows.map(({ mrp, low, ...row }) => ({
    ...row,
    mrp: Number(mrp),
    lowest_mrp_30_days: Number(low),
  }))
}
