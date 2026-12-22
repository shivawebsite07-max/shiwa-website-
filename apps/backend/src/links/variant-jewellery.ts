import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"

import JewelleryModule from "../modules/jewellery"

/** variant.variant_details in query.graph. Read-only, see product-jewellery.ts. */
export default defineLink(
  { linkable: ProductModule.linkable.productVariant, field: "id" },
  { ...JewelleryModule.linkable.variantDetails.id, primaryKey: "variant_id" },
  { readOnly: true },
)
