import { model } from "@medusajs/framework/utils"

/**
 * "Other ways to shop" (PRD §13): occasions, styles, price bands, New arrivals, Bestsellers, Sale. Each is a rule
 * the listing applies, not a hand-kept list of products (docs/adr/0008). Bridal is a category, filled by hand.
 */
const ShopCollection = model.define(
  { name: "shopCollection", tableName: "shop_collection" },
  {
    id: model.id({ prefix: "scol" }).primaryKey(),
    handle: model.text().unique(),
    name: model.text(),
    kind: model.enum(["occasion", "style", "price", "smart"]),
    /** Listing filters, e.g. {"occasion": ["Festive"]} */
    rule: model.json(),
    default_sort: model.text().default("featured"),
    rank: model.number().default(0),
    is_active: model.boolean().default(true),
  },
)

export default ShopCollection
