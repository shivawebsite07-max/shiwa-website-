/**
 * After a backup has been brought back (review of Phase 8, finding 11; ADR 0040, 5): customers may hold invoices from after that backup, and the shop would
 * give their numbers a second time. This makes it go on after the last one that is known to be out. The numbers between are missing in the books; the sheet
 * "documents-issued" counts them for the accountant. Only by hand, while the shop is closed: docs/runbooks/13-invoice-numbers-after-a-restore.md.
 */
import { MedusaError } from "@medusajs/framework/utils"

import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { financialYear } from "../orders/books"

const SERIES = {
  SJ: { table: "invoice_series", id: "iser" },
  CN: { table: "credit_note_series", id: "cser" },
} as const
/** More is a typing mistake: a backup is a few minutes old, at the worst a day */
const MOST = 1_000
const wrong = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

/** `last`: "SJ/26-27/000123" or "CN/26-27/000004". Returns how many numbers are left out; 0 if the shop is that far already. In the caller's transaction. */
export async function continueNumbersAfter(
  sql: Sql,
  last: string,
  now = new Date(),
): Promise<number> {
  const [, kind, series = "", digits] = /^(SJ|CN)\/(\d\d-\d\d)\/(\d{6,7})$/.exec(last) ?? []
  if (!kind) throw wrong(`"${last}" isn't a number such as SJ/26-27/000123 or CN/26-27/000004`)
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000)
  if (![financialYear(now), financialYear(yearAgo)].includes(series)) {
    throw wrong(`${series} is neither this financial year nor the one before`)
  }
  const { table, id } = SERIES[kind as keyof typeof SERIES]
  // The database counts only together with a document. This is the one exception, and nobody else can write until the transaction ends
  await sql(`alter table ${table} disable trigger ${table}_rules`)
  const [row] = await sql<{ at: number }>(
    `select last_number as at from ${table} where series = ? for update`,
    [series],
  )
  const skipped = Number(digits) - (row?.at ?? 0)
  if (skipped > MOST) {
    throw wrong(`That would leave out ${skipped} numbers. Please look at the number again`)
  }
  if (skipped > 0) {
    await sql(
      `insert into ${table} (id, series, last_number) values (?, ?, ?)
       on conflict (series) do update set last_number = excluded.last_number, updated_at = now()`,
      [letterId(id), series, Number(digits)],
    )
  }
  await sql(`alter table ${table} enable trigger ${table}_rules`)
  return Math.max(0, skipped)
}
