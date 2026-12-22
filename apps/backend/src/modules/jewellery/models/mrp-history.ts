import { model } from "@medusajs/framework/utils"

/** Every MRP a variant has had, for the "MRP raised just before a sale" check (PRD §21, conflict C7). */
const MrpHistory = model.define(
  { name: "mrpHistory", tableName: "jewellery_mrp_history" },
  {
    id: model.id({ prefix: "jmh" }).primaryKey(),
    variant_id: model.text(),
    mrp_paise: model.number(),
    valid_from: model.dateTime(),
    valid_to: model.dateTime().nullable(),
    source: model.text(),
    changed_by: model.text().nullable(),
  },
)

export default MrpHistory
