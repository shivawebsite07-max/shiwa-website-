/**
 * What is on an invoice (Task 8.1; AD-05, OP-03; PRD §20; ADR 0040). Pure: no database. Every amount is copied from the order as it was paid and never
 * worked out again (ADR 0019); here it is only checked that everything adds up.
 */
import type { BuyerAddress } from "../checkout/buyer"
import { creditIn, type Snapshot } from "../checkout/snapshot"
import { stateName } from "../lib/gst-states"
import type { Paise } from "../lib/money"
import type { Setting } from "../settings"
import type { GstLine } from "../tax/gst"
import { amountInWords } from "./words"

/** The order is fine, but its invoice can't be written: something is missing or doesn't add up. A person must look. */
export class InvoiceProblem extends Error {
  override name = "InvoiceProblem"
}

export type Seller = {
  name: string
  address: string
  gstin: string
  state_code: string
  state: string
}
export type Party = {
  name: string
  address: string
  city: string
  state: string
  postal_code: string
}
export type TaxAmounts = {
  taxable_paise: Paise
  cgst_paise: Paise
  sgst_paise: Paise
  igst_paise: Paise
  tax_paise: Paise
  total_paise: Paise
}
export type InvoiceLineDraft = TaxAmounts & {
  position: number
  kind: GstLine["kind"]
  order_line_id: string | null
  description: string
  product_code: string | null
  hsn_sac: string
  quantity: number
  unit_price_paise: Paise
  gross_paise: Paise
  discount_paise: Paise
  gst_rate_bp: number
}
export type InvoiceDraft = TaxAmounts & {
  seller: Seller
  buyer: Party
  ship_to: Party | null
  place_of_supply: string
  supply: "intra_state" | "inter_state"
  store_credit_paise: Paise
  needs_eway_bill: boolean
  gross_paise: Paise
  discount_paise: Paise
  total_in_words: string
  lines: InvoiceLineDraft[]
}

export type InvoiceFacts = {
  snapshot: Pick<Snapshot, "lines" | "gst" | "grand_total_paise" | "store_credit_paise">
  shipping: BuyerAddress | null
  billing: BuyerAddress | null
  shop: Pick<Setting<"invoice">, "legal_name" | "address" | "gstin">
  ewayAbovePaise: Paise
}

const CHARGES = {
  shipping: "Delivery",
  gift_wrap: "Gift wrap",
  cod_fee: "Cash on delivery fee",
} as const

export const sellerOf = ({ legal_name, address, gstin }: InvoiceFacts["shop"]): Seller => {
  const code = gstin.slice(0, 2)
  return { name: legal_name, address, gstin, state_code: code, state: stateName(code) }
}

const text = (...parts: (string | null | undefined)[]): string =>
  parts
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ")

const partyOf = (place: BuyerAddress, state: string | null): Party => ({
  name: [place.first_name, place.last_name]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" "),
  address: text(place.address_1, place.address_2),
  city: place.city?.trim() ?? "",
  state: state ?? place.province?.trim() ?? "",
  postal_code: place.postal_code?.trim() ?? "",
})

function describe(line: GstLine, snapshot: InvoiceFacts["snapshot"]) {
  if (line.kind !== "product") {
    return {
      order_line_id: null,
      description: CHARGES[line.kind],
      product_code: null,
      quantity: 1,
      unit_price_paise: line.gross_paise,
    }
  }
  const piece = snapshot.lines.find(({ id }) => id === line.id)
  if (!piece) throw new InvoiceProblem(`No piece belongs to the tax line ${line.id}`)
  return {
    order_line_id: piece.order_line_id,
    description: text(piece.title, piece.details.variant_title),
    product_code: piece.details.sku,
    quantity: piece.quantity,
    unit_price_paise: piece.unit_price_paise,
  }
}

const sum = (amounts: readonly Paise[]): Paise => amounts.reduce((a, b) => a + b, 0)

export function buildInvoice(facts: InvoiceFacts): InvoiceDraft {
  const { snapshot, shipping, billing } = facts
  const { gst } = snapshot
  const seller = sellerOf(facts.shop)
  if (!gst.place_of_supply || !gst.supply) {
    throw new InvoiceProblem("The state that the parcel goes to isn't known, so its GST isn't")
  }
  if (gst.seller_state_code !== seller.state_code) {
    throw new InvoiceProblem("The GSTIN in the shop's settings is from another state")
  }
  if (!shipping) throw new InvoiceProblem("The order has no delivery address")
  const ship = partyOf(shipping, stateName(gst.place_of_supply))
  const bill = billing?.first_name && billing.address_1 ? partyOf(billing, null) : ship
  // The state of the same address can be written in two ways
  const isSame =
    text(bill.name, bill.address, bill.postal_code) ===
    text(ship.name, ship.address, ship.postal_code)
  if (!ship.name || !ship.address)
    throw new InvoiceProblem("The buyer's name or address is missing")

  const lines = gst.lines.map((line, at): InvoiceLineDraft => ({
    position: at + 1,
    kind: line.kind,
    ...describe(line, snapshot),
    hsn_sac: line.hsn_sac,
    gross_paise: line.gross_paise,
    discount_paise: line.discount_paise,
    taxable_paise: line.taxable_paise,
    gst_rate_bp: line.gst_rate_bp,
    cgst_paise: line.cgst_paise,
    sgst_paise: line.sgst_paise,
    igst_paise: line.igst_paise,
    tax_paise: line.tax_paise,
    total_paise: line.total_paise,
  }))
  const { totals } = gst
  for (const name of [
    "gross_paise",
    "discount_paise",
    "taxable_paise",
    "cgst_paise",
    "sgst_paise",
    "igst_paise",
    "tax_paise",
    "total_paise",
  ] as const) {
    if (sum(lines.map((line) => line[name])) !== totals[name]) {
      throw new InvoiceProblem(`${name} isn't the sum of the lines`)
    }
  }
  if (
    lines.length === 0 ||
    totals.total_paise !== snapshot.grand_total_paise ||
    totals.taxable_paise + totals.tax_paise !== totals.total_paise ||
    totals.cgst_paise + totals.sgst_paise + totals.igst_paise !== totals.tax_paise ||
    lines.some((line) => line.unit_price_paise * line.quantity !== line.gross_paise)
  ) {
    throw new InvoiceProblem("The amounts of the order don't fit together")
  }
  return {
    ...totals,
    seller,
    buyer: isSame ? ship : bill,
    ship_to: isSame ? null : ship,
    place_of_supply: gst.place_of_supply,
    supply: gst.supply,
    store_credit_paise: creditIn(snapshot),
    // The whole invoice counts, so it is never below what the law counts (docs/decisions.md, eway_bill_threshold)
    needs_eway_bill: totals.total_paise > facts.ewayAbovePaise,
    total_in_words: amountInWords(totals.total_paise),
    lines,
  }
}
