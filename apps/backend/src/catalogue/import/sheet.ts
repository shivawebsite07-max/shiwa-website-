/** The product sheet as CSV text: reading (with a report per row) and writing (Task 3.3). */
import { parse } from "csv-parse/sync"

import {
  SHEET_COLUMNS,
  sheetRowSchema,
  sheetRowWarnings,
  type ProductInput,
  type SheetRow,
} from "../../lib/catalogue"

export const MAX_SHEET_BYTES = 5 * 1024 * 1024
export const MAX_SHEET_ROWS = 2000

/** A problem with the whole file; nothing in it was read. */
export class SheetError extends Error {}

export type CheckedRow = {
  /** Row number as Excel shows it (the header is row 1) */
  row: number
  code: string | null
  name: string | null
  product: ProductInput | null
  errors: string[]
  warnings: string[]
}

export function readSheet(bytes: Buffer): CheckedRow[] {
  if (bytes.length > MAX_SHEET_BYTES) throw new SheetError("The sheet is larger than 5 MB.")
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw new SheetError('The sheet is not UTF-8. In Excel choose "CSV UTF-8 (Comma delimited)".')
  }
  let rows: string[][]
  try {
    rows = parse(text, { bom: true, relax_column_count: true, trim: true })
  } catch (error) {
    throw new SheetError(`The file is not a readable CSV: ${(error as Error).message}`)
  }
  const header = rows[0] ?? []
  const missing = SHEET_COLUMNS.filter((column) => !header.includes(column))
  const extra = header.filter((column) => !(SHEET_COLUMNS as readonly string[]).includes(column))
  const twice = header.filter((column, index) => header.indexOf(column) !== index)
  if (missing.length || extra.length || twice.length) {
    throw new SheetError(
      [
        "The columns don't match catalogue/product-template.csv.",
        missing.length ? `Missing: ${missing.join(", ")}.` : "",
        extra.length ? `Not known: ${extra.map((c) => c || "(blank)").join(", ")}.` : "",
        twice.length ? `Twice: ${twice.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    )
  }
  const body = rows
    .map((cells, index) => ({ cells, row: index + 1 }))
    .slice(1)
    .filter(({ cells }) => cells.some((cell) => cell !== ""))
  if (body.length === 0) throw new SheetError("The sheet has no products.")
  if (body.length > MAX_SHEET_ROWS) {
    throw new SheetError(
      `At most ${MAX_SHEET_ROWS} products per sheet; this one has ${body.length}.`,
    )
  }

  const checked = body.map(({ cells, row }): CheckedRow => {
    const values = Object.fromEntries(header.map((column, i) => [column, cells[i] ?? ""]))
    const base = { row, code: values.product_code || null, name: values.name || null }
    if (cells.length !== header.length) {
      const errors = [`the row has ${cells.length} cells instead of ${header.length}`]
      return { ...base, product: null, errors, warnings: [] }
    }
    const result = sheetRowSchema.safeParse(values)
    if (!result.success) {
      const errors = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      return { ...base, product: null, errors, warnings: [] }
    }
    return { ...base, product: result.data, errors: [], warnings: sheetRowWarnings(result.data) }
  })
  // The same code or address twice in one sheet: every such row is wrong, not just the second
  for (const key of ["code", "handle"] as const) {
    const seen = new Map<string, CheckedRow[]>()
    for (const row of checked) {
      const value = key === "code" ? row.code : row.product?.handle
      if (value) seen.set(value, [...(seen.get(value) ?? []), row])
    }
    for (const [value, same] of seen) {
      if (same.length < 2) continue
      const column = key === "code" ? "product_code" : "handle"
      for (const row of same) {
        row.errors.push(
          `${column}: "${value}" is used in rows ${same.map((s) => s.row).join(", ")}`,
        )
      }
    }
  }
  return checked
}

/** Rows → CSV that Excel opens with ₹ and Hindi letters intact (the first character marks it as UTF-8). */
export function writeSheet(rows: SheetRow[]): string {
  const cell = (value: string) =>
    /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  const lines = rows.map((row) => SHEET_COLUMNS.map((column) => cell(row[column])).join(","))
  return `\ufeff${[SHEET_COLUMNS.join(","), ...lines].join("\r\n")}\r\n`
}
