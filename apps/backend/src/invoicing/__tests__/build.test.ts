import { expect, it } from "vitest"

import { buildInvoice, InvoiceProblem } from "../build"
import { ADDRESS, facts, invoiceFor, SHOP, snapshotOf } from "./sample"

const PIECES = [
  { unit_price_paise: 1_499_00, quantity: 2, coupon_paise: 300_00 },
  { unit_price_paise: 799_00 },
]

it("T15: Delhi gets CGST and SGST, another state IGST, copied from the order to the paisa", () => {
  const delhi = snapshotOf(PIECES, { wrap: 99_00 })
  const invoice = buildInvoice(facts({ snapshot: delhi }))
  expect(invoice).toMatchObject({
    supply: "intra_state",
    place_of_supply: "07",
    igst_paise: 0,
    total_paise: delhi.grand_total_paise,
    tax_paise: delhi.gst.totals.tax_paise,
    seller: { name: "Shiva Jewel's", gstin: "07AHFPM2872A1ZM", state_code: "07", state: "Delhi" },
  })
  expect(invoice.cgst_paise + invoice.sgst_paise).toBe(invoice.tax_paise)
  expect(invoice.lines.map(({ kind, description }) => [kind, description])).toEqual([
    ["product", "Fake piece 1, Free size"],
    ["product", "Fake piece 2"],
    ["shipping", "Delivery"],
    ["gift_wrap", "Gift wrap"],
  ])
  expect(invoice.lines[0]).toMatchObject({
    quantity: 2,
    unit_price_paise: 1_499_00,
    gross_paise: 2_998_00,
    product_code: "SJ-NS-0001",
    order_line_id: "ordli_0",
    hsn_sac: "7117",
  })
  // The coupon and the share of the saving for paying online
  expect(invoice.lines[0]?.discount_paise).toBeGreaterThan(300_00)

  const rajasthan = invoiceFor(PIECES, { state: "08", method: "cod" })
  expect(rajasthan).toMatchObject({ supply: "inter_state", cgst_paise: 0, sgst_paise: 0 })
  expect(rajasthan.igst_paise).toBe(rajasthan.tax_paise)
  expect(rajasthan.lines.at(-1)).toMatchObject({
    kind: "cod_fee",
    description: "Cash on delivery fee",
  })
})

it("OP-03: buyer, delivery address, store credit and e-way bill", () => {
  const invoice = buildInvoice(facts())
  expect(invoice.buyer).toEqual({
    name: "Asha Test",
    address: "12, Fake House, Test Road",
    city: "Jaipur",
    state: "Delhi",
    postal_code: "302001",
  })
  expect(invoice.ship_to).toBeNull()
  expect(JSON.stringify(invoice)).not.toContain("98123")

  const gift = buildInvoice(
    facts({ billing: { ...ADDRESS, first_name: "Ravi", address_1: "9, Other House" } }),
  )
  expect([gift.buyer.name, gift.ship_to?.name]).toEqual(["Ravi Test", "Asha Test"])
  expect(gift.buyer.state).toBe("Rajasthan")
  // An account without a billing address
  expect(buildInvoice(facts({ billing: null })).buyer.name).toBe("Asha Test")

  expect(invoiceFor([{ unit_price_paise: 1_000_00 }], { credit: 500_00 }).store_credit_paise).toBe(
    500_00,
  )
  const worth = (unit_price_paise: number) =>
    invoiceFor([{ unit_price_paise }], { shipping: 0, method: "cod" }).needs_eway_bill
  // With the COD fee of ₹49
  expect([worth(49_951_00), worth(49_951_01)]).toEqual([false, true])
})

it("AD-05: no invoice without a state, an address or amounts that add up", () => {
  const wrong = (change: Parameters<typeof facts>[0]) => () => buildInvoice(facts(change))
  const good = snapshotOf(PIECES)
  const [first, ...rest] = good.gst.lines
  if (!first) throw new Error("no line")
  for (const change of [
    { snapshot: snapshotOf(PIECES, { state: null }) },
    { shipping: null },
    { shipping: { ...ADDRESS, first_name: " ", last_name: null } },
    { shop: { ...SHOP, gstin: "27AAPFU0939F1ZV" } },
    { snapshot: { ...good, grand_total_paise: good.grand_total_paise + 1 } },
    { snapshot: { ...good, lines: [] } },
    {
      snapshot: {
        ...good,
        gst: { ...good.gst, lines: [{ ...first, tax_paise: first.tax_paise + 1 }, ...rest] },
      },
    },
    { snapshot: snapshotOf([], { shipping: 0 }) },
  ]) {
    expect(wrong(change)).toThrow(InvoiceProblem)
  }
})
