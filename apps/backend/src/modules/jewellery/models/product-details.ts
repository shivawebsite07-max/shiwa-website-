import { model } from "@medusajs/framework/utils"

import { DEFAULT_DISCLOSURE_LINE, DEFAULT_GST_RATE_BP, DEFAULT_HSN } from "../../../lib/catalogue"

/**
 * Jewellery facts of a product (PRD §18 "Product, variant", §13 filters, §20 Legal Metrology). One row per Medusa
 * product: `product_id` is unique, and src/links/product-jewellery.ts makes it readable from the product.
 * Format, range and value rules are also CHECK constraints in the migration.
 */
const ProductDetails = model.define(
  { name: "productDetails", tableName: "jewellery_product_details" },
  {
    id: model.id({ prefix: "jpd" }).primaryKey(),
    product_id: model.text().unique(),
    /** SJ-NS-0142. Never changes and is never used again, even after the product is deleted. */
    product_code: model.text().unique(),
    /** Same design in another colour: products that share this text show as colour swatches. */
    variant_group: model.text().nullable(),
    styles: model.array(),
    occasions: model.array(),
    finish_plating: model.text(),
    base_metal: model.text(),
    stones: model.array(),
    colours: model.array(),
    set_contents: model.text(),
    net_quantity_text: model.text(),
    /** Tenths of a gram as a whole number (112.5 g = 1125), so no rounding ever creeps in. */
    weight_dg: model.number(),
    dimensions_text: model.text().nullable(),
    closure: model.text().nullable(),
    anti_tarnish: model.boolean().default(false),
    country_of_origin_code: model.text(),
    country_of_origin_name: model.text(),
    maker_importer_name_address: model.text(),
    hsn: model.text().default(DEFAULT_HSN),
    /** Basis points: 300 = 3%. */
    gst_rate_bp: model.number().default(DEFAULT_GST_RATE_BP),
    disclosure_line: model.text().default(DEFAULT_DISCLOSURE_LINE),
    returnable: model.boolean().default(true),
    made_to_order_days: model.number().nullable(),
    video_url: model.text().nullable(),
    care_notes: model.text(),
    seo_title: model.text().nullable(),
    seo_description: model.text().nullable(),
    is_real_metal: model.boolean().default(false),
    /** Marked by the owner: shows the badge and keeps the stock buffer back (decision 18, C4). */
    is_bestseller: model.boolean().default(false),
    /** Lower comes first in "Featured"; empty = not featured. */
    featured_rank: model.number().nullable(),
    /** Units kept back from online; empty = 1 for bestsellers, 0 for the rest. */
    stock_buffer: model.number().nullable(),
  },
)

export default ProductDetails
