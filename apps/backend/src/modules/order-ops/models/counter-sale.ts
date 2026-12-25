import { model } from "@medusajs/framework/utils"

/** Pieces sold across the counter (Task 6.8; AD-21, T24, T42; ADR 0030). The audit log of these sales: written with the stock, never changed. */
export const CounterSale = model.define(
  { name: "counterSale", tableName: "counter_sale" },
  {
    id: model.id({ prefix: "csale" }).primaryKey(),
    /** One per tap, so a double tap sells once */
    key: model.text(),
    /** As on the label */
    sku: model.text(),
    variant_id: model.text(),
    inventory_item_id: model.text(),
    location_id: model.text(),
    quantity: model.number(),
    /** Pieces that can still be sold at the counter */
    left_after: model.number(),
    /** The login of whoever sold it */
    sold_by: model.text(),
  },
)
