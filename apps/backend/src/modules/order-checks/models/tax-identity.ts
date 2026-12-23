import { model } from "@medusajs/framework/utils"

/** PAN or "I have none" of a cart above ₹2 lakh (CO-16). Its order is found through Medusa's order_cart table. */
const TaxIdentity = model.define(
  { name: "taxIdentity", tableName: "tax_identity" },
  {
    id: model.id({ prefix: "taxid" }).primaryKey(),
    cart_id: model.text().unique(),
    kind: model.enum(["pan", "form97"]),
    /** Encrypted with DATA_ENCRYPTION_KEY; only for a PAN */
    sealed: model.text().nullable(),
    /** "AB*******F" */
    masked: model.text().nullable(),
  },
)

export default TaxIdentity
