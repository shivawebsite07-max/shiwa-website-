import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"

import JewelleryModule from "../modules/jewellery"

/**
 * product.product_details in query.graph. Read-only: the 1:1 bond is the unique product_id column in our own
 * table, so the database guarantees it (docs/adr/0007).
 */
export default defineLink(
  { linkable: ProductModule.linkable.product, field: "id" },
  { ...JewelleryModule.linkable.productDetails.id, primaryKey: "product_id" },
  { readOnly: true },
)
