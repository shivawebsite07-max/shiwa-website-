import type { MedusaContainer } from "@medusajs/framework/types"

import { toSheetRow } from "../../lib/catalogue"
import { sqlFrom } from "../../lib/db"
import type { ImportSummary } from "./job"
import { readCurrentProducts, shopContext } from "./current"
import { writeSheet } from "./sheet"

/** All products that have jewellery details, in the import's own format. */
export async function exportSheet(container: MedusaContainer): Promise<string> {
  const shop = await shopContext(container)
  const products = await readCurrentProducts(sqlFrom(container), shop.locationId)
  return writeSheet(
    [...products.values()].filter((p) => !p.deleted).map((p) => toSheetRow(p.product)),
  )
}

export type ReportRow = {
  row_number: number
  product_code: string | null
  name: string | null
  action: string
  result: string
  errors: string[]
  warnings: string[]
  changes: string[]
}

/** The row-by-row report as plain text (command line). */
export function reportText(
  job: {
    file_name: string
    status: string
    total: number
    error?: string | null
    summary: unknown
  },
  rows: ReportRow[],
): string {
  if (!job.summary) return `${job.file_name}: ${job.error ?? job.status}`
  const summary = job.summary as ImportSummary
  const done = job.status === "done"
  const lines = [
    done
      ? `Import of ${job.file_name}: finished.`
      : `Check of ${job.file_name} (dry run: nothing has been changed yet).`,
    `Rows: ${job.total}. Create ${summary.create}, update ${summary.update}, unchanged ${summary.unchanged}, errors ${summary.error}, warnings ${summary.warnings}.`,
  ]
  if (summary.results) {
    const parts = Object.entries(summary.results).map(([name, count]) => `${name} ${count}`)
    lines.push(`Result: ${parts.join(", ")}.`)
  }
  if (summary.unused_photos.length) {
    lines.push(`Photos no row uses: ${summary.unused_photos.join(", ")}`)
  }
  lines.push("")
  for (const row of [...rows].sort((a, b) => a.row_number - b.row_number)) {
    const state = done ? row.result : row.action
    lines.push(
      `Row ${String(row.row_number).padStart(3)}  ${state.toUpperCase().padEnd(9)}  ${row.product_code ?? "(no code)"}  ${row.name ?? ""}`,
      ...row.errors.map((text) => `           ERROR    ${text}`),
      ...row.changes.map((text) => `           change   ${text}`),
      ...row.warnings.map((text) => `           warning  ${text}`),
    )
  }
  return lines.join("\n")
}
