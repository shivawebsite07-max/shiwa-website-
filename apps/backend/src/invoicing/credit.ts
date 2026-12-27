/**
 * How the money of a refund is written on a credit note (Task 8.1; AD-05, T20; PRD §20; ADR 0040). Pure: no database. The note is worth exactly what goes
 * back. First the pieces that came back get their share, then delivery, gift wrap and COD fee, then the rest.
 *
 * The GST of a line is worked out on everything that was credited of it so far, and what earlier notes had is taken off. So several notes together never
 * differ from the invoice, and a line that is credited in full has exactly the GST of the invoice.
 */
import { halves, MoneyError, shareOut, splitInclusive, type Paise } from "../lib/money"
import type { GstLine } from "../tax/gst"
import type { TaxAmounts } from "./build"

/** What earlier credit notes had of a line */
export type Credited = TaxAmounts & { quantity: number }
export type CreditableLine = TaxAmounts & {
  id: string
  kind: GstLine["kind"]
  order_line_id: string | null
  description: string
  hsn_sac: string
  quantity: number
  gst_rate_bp: number
  credited: Credited
}
export type CreditLineDraft = TaxAmounts & {
  invoice_line_id: string | null
  description: string
  hsn_sac: string | null
  quantity: number
  gst_rate_bp: number
}

export const NOTHING: Credited = {
  quantity: 0,
  taxable_paise: 0,
  cgst_paise: 0,
  sgst_paise: 0,
  igst_paise: 0,
  tax_paise: 0,
  total_paise: 0,
}

/** What each line may take at most, one after the other: the next step only gets what is left */
export type Step = ReadonlyMap<string, Paise>
const sum = (amounts: readonly Paise[]): Paise => amounts.reduce((a, b) => a + b, 0)
const roomOf = (line: CreditableLine): Paise => line.total_paise - line.credited.total_paise

/** Shares `amount` among the lines, step by step. Whatever no step has taken goes to all lines. */
export function shareAmount(
  lines: readonly CreditableLine[],
  amount: Paise,
  steps: readonly Step[],
): Map<string, Paise> {
  const taken = new Map<string, Paise>()
  let open = amount
  for (const step of [...steps, new Map(lines.map((line) => [line.id, roomOf(line)]))]) {
    const most = lines.map((line) =>
      Math.min(step.get(line.id) ?? 0, roomOf(line) - (taken.get(line.id) ?? 0)),
    )
    const now = Math.min(open, sum(most))
    if (now <= 0) continue
    const shares = shareOut(now, most)
    lines.forEach((line, at) => taken.set(line.id, (taken.get(line.id) ?? 0) + (shares[at] ?? 0)))
    open -= now
  }
  if (open > 0) throw new MoneyError(`The invoice has no room for ${open} paise more`)
  return taken
}

/** What `quantity` more pieces of a line cost, after those that were credited before. All together exactly the line. */
export function piecesValue(line: CreditableLine, quantity: number): Paise {
  const each = shareOut(
    line.total_paise,
    Array.from({ length: line.quantity }, () => line.total_paise),
  )
  return sum(each.slice(line.credited.quantity, line.credited.quantity + quantity))
}

/** The GST that belongs to `total` more of a line */
export function creditOf(line: CreditableLine, total: Paise, quantity: number): CreditLineDraft {
  const before = line.credited
  const { tax } = splitInclusive(before.total_paise + total, line.gst_rate_bp / 100)
  const [cgst, sgst] = line.igst_paise > 0 ? [0, 0] : halves(tax)
  const igst = line.igst_paise > 0 ? tax : 0
  const change = {
    cgst_paise: cgst - before.cgst_paise,
    sgst_paise: sgst - before.sgst_paise,
    igst_paise: igst - before.igst_paise,
  }
  const tax_paise = change.cgst_paise + change.sgst_paise + change.igst_paise
  return {
    invoice_line_id: line.id,
    description: line.description,
    hsn_sac: line.hsn_sac,
    quantity,
    gst_rate_bp: line.gst_rate_bp,
    taxable_paise: total - tax_paise,
    ...change,
    tax_paise,
    total_paise: total,
  }
}

/** Only money: the GST of the invoice stays as it is */
export const withoutGst = (description: string, total: Paise): CreditLineDraft => {
  const { quantity, ...none } = NOTHING
  return {
    invoice_line_id: null,
    description,
    hsn_sac: null,
    quantity,
    gst_rate_bp: 0,
    ...none,
    total_paise: total,
  }
}

export const totalsOf = (lines: readonly TaxAmounts[]): TaxAmounts => {
  const of = (name: keyof TaxAmounts) => sum(lines.map((line) => line[name]))
  return {
    taxable_paise: of("taxable_paise"),
    cgst_paise: of("cgst_paise"),
    sgst_paise: of("sgst_paise"),
    igst_paise: of("igst_paise"),
    tax_paise: of("tax_paise"),
    total_paise: of("total_paise"),
  }
}
