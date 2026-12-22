import { model } from "@medusajs/framework/utils"

/**
 * The address each product and category has now. Comparing it with the new address is how a rename is noticed,
 * whichever screen or script made it.
 */
const UrlPath = model
  .define(
    { name: "urlPath", tableName: "shop_url_path" },
    {
      id: model.id({ prefix: "upath" }).primaryKey(),
      entity_type: model.enum(["product", "category"]),
      entity_id: model.text(),
      path: model.text(),
    },
  )
  .indexes([{ on: ["entity_type", "entity_id"], unique: true }])

export default UrlPath
