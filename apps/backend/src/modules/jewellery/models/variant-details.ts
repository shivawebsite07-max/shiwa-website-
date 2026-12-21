import { model } from "@medusajs/framework/utils"

/**
 * Jewellery facts of a variant (PRD §18). The selling price is not here: it lives in Medusa's Pricing Module
 * (docs/adr/0007). `mrp_paise` is BIGINT in the migration.
 */
const VariantDetails = model.define(
  { name: "variantDetails", tableName: "jewellery_variant_details" },
  {
    id: model.id({ prefix: "jvd" }).primaryKey(),
    variant_id: model.text().unique(),
    product_id: model.text().index(),
    /** "2.6" in SJ-BG-0310-2.6; empty when the product has a single variant. */
    code_suffix: model.text().nullable(),
    /** 2.2 … 2.10, Adjustable or Free size */
    size: model.text(),
    /** Colour or stone of this variant, only when it differs inside one product. */
    colour: model.text().nullable(),
    mrp_paise: model.number(),
    /** Tenths of a gram; empty = the product's weight. */
    weight_dg: model.number().nullable(),
  },
)

export default VariantDetails
