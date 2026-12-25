import { describe, expect, it } from "vitest"

import type { HoldLine } from "../holds"
import { lineIds, medusaOrder, type ToOrder } from "../make-order"

const held = (orderLineId: string, variantId: string, quantity = 1): HoldLine => ({
  orderLineId,
  variantId,
  itemId: "item",
  locationId: "loc",
  quantity,
  backorder: false,
})
const line = (id: string, order_line_id: string, variant_id: string) => ({
  id,
  order_line_id,
  variant_id,
  title: "Ring",
  quantity: 1,
  unit_price_paise: 150_000,
  coupon_paise: 10_000,
  saving_paise: 5_000,
  details: { variant_title: null, thumbnail: null, handle: "ring", sku: "SJ-RG-1" },
})
const order = (more: object = {}) =>
  ({
    hold: { orderId: "order_1" },
    lines: [held("ordli_1", "a"), held("ordli_2", "b")],
    snapshot: {
      lines: [line("cali_1", "ordli_1", "a"), line("cali_2", "ordli_2", "b")],
      coupon: { code: "DIWALI" },
      coupon_id: "promo_1",
      chosen_delivery: { label: "Standard delivery" },
      shipping_option_id: "so_1",
      shipping_paise: 0,
      gift_wrap_paise: 9_900,
      cod_fee_paise: 0,
      gst: { supply: "inter", lines: [] },
      ...more,
    },
    buyer: { email: "a@example.com", customer_id: null, gift_message: "For Asha" },
  }) as unknown as ToOrder

describe("the order for Medusa", () => {
  it("keeps the ids that were chosen at Pay; a hold made again for a late payment has its own", () => {
    const { snapshot, lines } = order()
    expect([...lineIds(snapshot, lines).values()]).toEqual(["ordli_1", "ordli_2"])
    const again = [held("ordli_9", "b"), held("ordli_8", "a")]
    expect([...lineIds(snapshot, again).values()]).toEqual(["ordli_8", "ordli_9"])
    expect(() => lineIds(snapshot, [held("ordli_1", "a"), held("ordli_7", "b", 2)])).toThrow(
      "doesn't have the pieces",
    )
  })

  it("is a draft with the prices of the snapshot, in Medusa's units", () => {
    const made = medusaOrder(order())
    expect(made).toMatchObject({ id: "order_1", is_draft_order: true, email: "a@example.com" })
    expect(made.items[0]).toMatchObject({
      id: "ordli_1",
      unit_price: "1500.00",
      is_tax_inclusive: true,
    })
    expect(made.items[0]?.adjustments).toMatchObject([
      { code: "DIWALI", amount: "100.00", promotion_id: "promo_1", is_tax_inclusive: true },
      { code: "online-saving", amount: "50.00" },
    ])
    // Free delivery is there too, fees that don't apply aren't
    expect(made.shipping_methods).toMatchObject([
      { name: "Standard delivery", amount: "0.00", shipping_option_id: "so_1" },
      { name: "Gift wrap", amount: "99.00" },
    ])
    // Personal data that Medusa has no place for stays in our own table
    expect(JSON.stringify(made)).not.toContain("For Asha")
  })
})
