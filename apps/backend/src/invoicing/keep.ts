/**
 * How long invoices and credit notes stay (Task 8.3; PRD §19; section 36 of the CGST Act; ADR 0042): 72 months from the day on which the annual
 * return of their financial year is due, which is 31 December after its end. Then the owner is told. Nothing here deletes anything, and the
 * database refuses it too.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { alertOwner } from "../lib/owner-alerts"
import { DISPLAY_TIME_ZONE } from "../lib/time"

const KEEP_YEARS = 6

/** The last day of a financial year's documents: "26-27" → "2033-12-31" */
export function keptUntil(series: string): string {
  const end = /^\d{2}-(\d{2})$/.exec(series)?.[1]
  if (!end) throw new Error(`"${series}" is no financial year`)
  return `${2000 + Number(end) + KEEP_YEARS}-12-31`
}

/** How many documents are older than that. The owner hears of them on the 1st of each month. */
export async function flagOldDocuments(
  container: MedusaContainer,
  now = new Date(),
): Promise<number> {
  const today = now.toLocaleDateString("en-CA", { timeZone: DISPLAY_TIME_ZONE })
  const years = await sqlFrom(container)<{ series: string; count: number }>(
    `select series, count(*)::int as count from (select series from invoice union all select series from credit_note) d group by series order by series`,
  )
  const old = years.filter(({ series }) => keptUntil(series) < today)
  const count = old.reduce((sum, year) => sum + year.count, 0)
  if (count > 0 && today.endsWith("-01")) {
    const names = old.map(({ series }) => series).join(", ")
    await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
      severity: "warning",
      key: "documents:old",
      title: "Old invoices may be deleted now",
      details: `${count} invoices and credit notes of the financial years ${names} are older than the law asks for. Nothing is deleted by itself. Please ask your CA first, then follow docs/privacy/retention.md.`,
    })
  }
  return count
}
