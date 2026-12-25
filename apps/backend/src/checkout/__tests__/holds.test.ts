import { describe, expect, it, vi } from "vitest"

import { onlinePaymentPossible, HIDEABLE_PAYMENT_METHODS } from "../../settings"
import { hasAddress, placesHash, type Buyer, type BuyerAddress } from "../buyer"
import type { CartDetails } from "../cart-details"
import { samePieces, type HoldLine } from "../holds"
import { takeSnapshot } from "../snapshot"
import type { CheckoutTotals } from "../totals"

const line = (variantId: string, quantity: number, more: Partial<HoldLine> = {}): HoldLine => ({
  orderLineId: `ordli_${variantId}_${quantity}`,
  variantId,
  itemId: `item_${variantId}`,
  locationId: "loc",
  quantity,
  backorder: false,
  ...more,
})
const place: BuyerAddress = {
  first_name: "Asha",
  last_name: "Test",
  company: null,
  address_1: "1",
  address_2: null,
  city: "New Delhi",
  province: "in-dl",
  postal_code: "110043",
  country_code: "in",
  phone: "+919800000010",
  metadata: { landmark: "gate", state_gst_code: "07" },
}
const buyer = (shipping: BuyerAddress | null, billing = shipping): Buyer => ({
  email: "a@example.com",
  customer_id: null,
  shipping_address: shipping,
  billing_address: billing,
})

describe("samePieces", () => {
  const held = [line("a", 1), line("b", 2)]
  it("ignores the order of the lines, but not quantities or pieces", () => {
    const wanted = [
      { variantId: "b", quantity: 2 },
      { variantId: "a", quantity: 1 },
    ]
    expect(samePieces(held, wanted)).toBe(true)
    expect(samePieces(held, wanted.slice(1))).toBe(false)
    expect(samePieces(held, [wanted[1]!, { variantId: "b", quantity: 1 }])).toBe(false)
  })
  it("a piece that now has to be made is not the same as one from the shelf", () => {
    const places = new Map(held.map(({ variantId, ...rest }) => [variantId, rest]))
    expect(samePieces(held, held, places)).toBe(true)
    places.set("a", { ...line("a", 1), backorder: true })
    expect(samePieces(held, held, places)).toBe(false)
    places.delete("a")
    expect(samePieces(held, held, places)).toBe(false)
  })
})

describe("the buyer", () => {
  vi.stubEnv("COOKIE_SECRET", "a-secret-for-tests")
  it("every part of both addresses changes the hash, the order of the extras doesn't", () => {
    const hash = placesHash(buyer(place))
    expect(hash).not.toContain("Asha")
    const swapped = { ...place, metadata: { state_gst_code: "07", landmark: "gate" } }
    expect(placesHash(buyer(swapped))).toBe(hash)
    for (const change of [{ address_1: "2" }, { phone: null }, { metadata: null }]) {
      expect(placesHash(buyer({ ...place, ...change }))).not.toBe(hash)
      expect(placesHash(buyer(place, { ...place, ...change }))).not.toBe(hash)
    }
    expect(placesHash(null)).toBe(placesHash(buyer(null)))
  })
  it("needs a name, a street, a pincode and a phone number", () => {
    expect(hasAddress(buyer(place))).toBe(true)
    expect(hasAddress(buyer(null))).toBe(false)
    expect(hasAddress(null)).toBe(false)
    for (const name of ["first_name", "address_1", "postal_code", "phone"]) {
      expect(hasAddress(buyer({ ...place, [name]: "" }))).toBe(false)
    }
  })
})

it("the snapshot pairs each line with its future order line, and names nobody", () => {
  const totals = {
    lines: [
      { id: "cali_1", variant_id: "a", quantity: 1 },
      { id: "cali_2", variant_id: "a", quantity: 1 },
      { id: "cali_3", variant_id: "b", quantity: 2 },
    ],
    grand_total_paise: 100,
    gift_wrap: { price_paise: 5, chosen: true, message: "For Asha" },
    tax_identity: { kind: "pan", masked: "ABxxxxx4F" },
    warnings: [],
    buyer: buyer(place),
  } as unknown as CheckoutTotals
  const held = [
    line("b", 2, { backorder: true }),
    line("a", 1, { orderLineId: "ordli_1" }),
    line("a", 1, { orderLineId: "ordli_2" }),
  ]
  const cart = {
    pieces: new Map(["cali_1", "cali_2", "cali_3"].map((id) => [id, { sku: id }])),
    source: { utm_source: "insta" },
  } as unknown as CartDetails
  const { snapshot, buyer: who } = takeSnapshot(totals, held, cart)
  expect(snapshot.lines.map((l) => [l.id, l.order_line_id, l.backorder])).toEqual([
    ["cali_1", "ordli_1", false],
    ["cali_2", "ordli_2", false],
    ["cali_3", "ordli_b_2", true],
  ])
  expect(snapshot).toMatchObject({ source: { utm_source: "insta" }, grand_total_paise: 100 })
  expect(snapshot.lines[2]?.details).toEqual({ sku: "cali_3" })
  expect(JSON.stringify(snapshot)).not.toMatch(/Asha|ABxxxxx4F|example/)
  expect(who.gift_message).toBe("For Asha")
  expect(() => takeSnapshot(totals, held.slice(1), cart)).toThrow("doesn't have the pieces")
})

it("AD-22: online payment is off when it is switched off, or when every way to pay is hidden", () => {
  const all = [...HIDEABLE_PAYMENT_METHODS]
  const possible = (on: boolean, hidden: typeof all) =>
    onlinePaymentPossible({ online_payment_enabled: on, payment_methods_hidden: hidden })
  expect(possible(true, [])).toBe(true)
  expect(possible(true, all.slice(1))).toBe(true)
  expect(possible(true, all)).toBe(false)
  expect(possible(false, [])).toBe(false)
})
