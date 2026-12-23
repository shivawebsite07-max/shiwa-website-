/**
 * GST of an order, line by line (Task 5.2; PRD §13, §20, AD-05, T15; docs/adr/0019). Pure: no database, no Medusa.
 *
 * Prices include GST. The tax of a line is worked out on what is really paid for it, so after its discount, and
 * rounded once per line. All totals are sums of the lines. Invoices (Phase 8) print these numbers as they are and
 * never work them out again.
 */
import { findState, isStateCode } from "../lib/gst-states"
import { MoneyError, assertPaise, halves, splitInclusive, type Paise } from "../lib/money"

/** Where the shop is registered: Delhi. The first two digits of its GSTIN. */
export const SELLER_STATE_CODE = "07"

export type GstLineInput = {
  id: string
  kind: "product" | "shipping" | "cod_fee" | "gift_wrap"
  hsn_sac: string
  /** Hundredths of a percent: 300 = 3% */
  gst_rate_bp: number
  /** For all pieces of the line together, GST included, before any discount */
  gross_paise: Paise
  discount_paise: Paise
}

type Amounts = {
  gross_paise: Paise
  discount_paise: Paise
  /** What is paid: gross − discount = taxable + tax */
  total_paise: Paise
  taxable_paise: Paise
  tax_paise: Paise
  /** These three add up to the tax. While the state isn't known they are 0 and `supply` is null. */
  cgst_paise: Paise
  sgst_paise: Paise
  igst_paise: Paise
}
export type GstLine = GstLineInput & Amounts
export type GstBreakdown = {
  seller_state_code: string
  place_of_supply: string | null
  /** Inside Delhi: CGST + SGST. To another state: IGST. */
  supply: "intra_state" | "inter_state" | null
  lines: GstLine[]
  totals: Amounts
}

export function supplyTo(stateCode: string | null): GstBreakdown["supply"] {
  if (stateCode === null) return null
  if (!isStateCode(stateCode)) throw new Error(`Unknown GST state code: ${stateCode}`)
  return stateCode === SELLER_STATE_CODE ? "intra_state" : "inter_state"
}

const AMOUNTS = [
  "gross_paise",
  "discount_paise",
  "total_paise",
  "taxable_paise",
  "tax_paise",
  "cgst_paise",
  "sgst_paise",
  "igst_paise",
] as const

function taxLine(line: GstLineInput, supply: GstBreakdown["supply"]): GstLine {
  const { gross_paise: gross, discount_paise: discount } = line
  if (assertPaise(gross) < 0 || assertPaise(discount) < 0 || discount > gross) {
    throw new MoneyError(`Line ${line.id}: a discount must be between 0 and the price`)
  }
  const { taxable, tax, total } = splitInclusive(gross - discount, line.gst_rate_bp / 100)
  const [cgst, sgst] = supply === "intra_state" ? halves(tax) : [0, 0]
  return {
    ...line,
    total_paise: total,
    taxable_paise: taxable,
    tax_paise: tax,
    cgst_paise: cgst,
    sgst_paise: sgst,
    igst_paise: supply === "inter_state" ? tax : 0,
  }
}

/** `placeOfSupply`: GST code of the state the parcel goes to, null while there is no address yet. */
export function gstBreakdown(
  lines: readonly GstLineInput[],
  placeOfSupply: string | null,
): GstBreakdown {
  const supply = supplyTo(placeOfSupply)
  const taxed = lines.map((line) => taxLine(line, supply))
  const totals = Object.fromEntries(
    AMOUNTS.map((name) => [name, assertPaise(taxed.reduce((sum, line) => sum + line[name], 0))]),
  ) as Amounts
  return {
    seller_state_code: SELLER_STATE_CODE,
    place_of_supply: placeOfSupply,
    supply,
    lines: taxed,
    totals,
  }
}

/** The state written in an address, for one whose pincode isn't in our list. */
export function writtenState(address: {
  province?: string | null | undefined
  metadata?: Record<string, unknown> | null | undefined
}): string | null {
  const code = address.metadata?.state_gst_code
  if (isStateCode(code)) return code
  return address.province ? (findState(address.province)?.code ?? null) : null
}
