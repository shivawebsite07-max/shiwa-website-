/** What a person must look at in the checkout (Task 6.6; PRD §10 rows 1 to 3; ADR 0028). The pages come in Phase 11. Refunds: src/refunds. */
import type { Sql } from "../lib/db"

const EXCEPTION = `id, type, reference, order_id, cart_id, amount_paise::float8 as amount_paise, state, resolved_at, resolved_by, note, created_at`

export type Page = { limit: number; offset: number }

export const listExceptions = (sql: Sql, state: "open" | "resolved" | "all", page: Page) =>
  sql(
    `select ${EXCEPTION} from checkout_exception where ? in (state, 'all') order by created_at desc, id limit ? offset ?`,
    [state, page.limit, page.offset],
  )

/** Null for an unknown one. Once resolved it stays as it is: the first note counts. */
export async function resolveException(sql: Sql, id: string, by: string, note: string) {
  await sql(
    `update checkout_exception set state = 'resolved', resolved_at = now(), resolved_by = ?, note = ?, updated_at = now()
     where id = ? and state = 'open'`,
    [by, note, id],
  )
  const [row] = await sql(`select ${EXCEPTION} from checkout_exception where id = ?`, [id])
  return row ?? null
}
