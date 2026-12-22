import { model } from "@medusajs/framework/utils"

/**
 * Every price a variant has had (PRD §18, PD-04). "base" is the normal selling price; "sale" is the price-list
 * price customers paid while a list was active. A row is open (valid_to empty) while it is the current price.
 */
const PriceHistory = model.define(
  { name: "priceHistory", tableName: "price_history" },
  {
    id: model.id({ prefix: "phist" }).primaryKey(),
    variant_id: model.text(),
    price_paise: model.number(),
    price_type: model.enum(["base", "sale"]),
    price_list_id: model.text().nullable(),
    valid_from: model.dateTime(),
    valid_to: model.dateTime().nullable(),
    source: model.enum(["admin", "import", "scheduled", "system"]),
    changed_by: model.text().nullable(),
  },
)

export default PriceHistory
