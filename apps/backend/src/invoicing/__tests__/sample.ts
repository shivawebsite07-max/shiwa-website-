/** A fake order for tests about invoices, priced as the shop does it */
import { priceOrder, type PricedPiece } from "../../checkout/price-order"
import type { Snapshot } from "../../checkout/snapshot"
import { SETTINGS } from "../../settings"
import { buildInvoice, type InvoiceDraft, type InvoiceFacts } from "../build"
import { NOTHING, type CreditableLine } from "../credit"

export const SHOP = SETTINGS.invoice.parse({})
export const ADDRESS = {
  first_name: "Asha",
  last_name: "Test",
  company: null,
  address_1: "12, Fake House",
  address_2: "Test Road",
  city: "Jaipur",
  province: "Rajasthan",
  postal_code: "302001",
  country_code: "in",
  phone: "+919812345610",
  metadata: null,
}
export type SamplePiece = Partial<PricedPiece> & { unit_price_paise: number }

export function snapshotOf(
  pieces: readonly SamplePiece[],
  {
    state = "07",
    shipping = 79_00,
    wrap = 0,
    method = "online",
    credit = 0,
  }: {
    state?: string | null
    shipping?: number
    wrap?: number
    method?: "online" | "cod"
    credit?: number
  } = {},
): InvoiceFacts["snapshot"] {
  const amounts = priceOrder({
    pieces: pieces.map((piece, at) => ({
      id: `line_${at}`,
      quantity: 1,
      coupon_paise: 0,
      hsn_sac: "7117",
      gst_rate_bp: 300,
      ...piece,
    })),
    payment: method,
    saving: { saving: SETTINGS.payment.parse({}).prepaid_saving, online_payment_enabled: true },
    delivery_fee_paise: shipping,
    gift_wrap_paise: wrap,
    cod_fee_paise: 49_00,
    charges: SETTINGS.tax.parse({}),
    place_of_supply: state,
  })
  return {
    ...amounts,
    store_credit_paise: credit,
    lines: amounts.lines.map((line, at) => ({
      ...line,
      title: `Fake piece ${at + 1}`,
      variant_id: `variant_${at}`,
      order_line_id: `ordli_${at}`,
      backorder: false,
      details: {
        product_id: null,
        handle: null,
        variant_title: at === 0 ? "Free size" : null,
        sku: `SJ-NS-000${at + 1}`,
        thumbnail: null,
        requires_shipping: true,
      },
    })) as Snapshot["lines"],
  }
}

export const facts = (change: Partial<InvoiceFacts> = {}): InvoiceFacts => ({
  snapshot: snapshotOf([{ unit_price_paise: 1_499_00 }]),
  shipping: ADDRESS,
  billing: ADDRESS,
  shop: SHOP,
  ewayAbovePaise: 50_000_00,
  ...change,
})

/** As the database gives the lines of an invoice, with nothing credited yet */
export const creditable = (invoice: InvoiceDraft): CreditableLine[] =>
  invoice.lines.map((line) => ({ ...line, id: `invl_${line.position}`, credited: NOTHING }))
export const invoiceFor = (...order: Parameters<typeof snapshotOf>): InvoiceDraft =>
  buildInvoice(facts({ snapshot: snapshotOf(...order) }))
