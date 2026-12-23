/** What GST needs to know from the database (Task 5.2, docs/adr/0019). */
import type { Sql } from "../lib/db"
import { findPincode } from "../pincodes/lookup"
import { writtenState } from "./gst"

/** Medusa's name for our provider: tp_<identifier>_<id in medusa-config.ts> */
export const GST_PROVIDER_ID = "tp_gst_india"

export type ProductTax = { hsn_sac: string; gst_rate_bp: number }

/** HSN code and rate per product. Deleted products count too: an old order can still be returned. */
export async function productTaxes(
  sql: Sql,
  productIds: readonly string[],
): Promise<Map<string, ProductTax>> {
  if (!productIds.length) return new Map()
  const rows = await sql<{ product_id: string; hsn: string; gst_rate_bp: number }>(
    `select distinct on (product_id) product_id, hsn, gst_rate_bp from jewellery_product_details
     where product_id = any(?) order by product_id, deleted_at desc nulls first`,
    [productIds],
  )
  return new Map(
    rows.map((row) => [row.product_id, { hsn_sac: row.hsn, gst_rate_bp: row.gst_rate_bp }]),
  )
}

/** GST code of the state an address is in, or null when it isn't known yet. The pincode decides. */
export async function placeOfSupply(
  sql: Sql,
  address:
    | {
        postal_code?: string | null | undefined
        province?: string | null | undefined
        metadata?: Record<string, unknown> | null | undefined
      }
    | null
    | undefined,
): Promise<string | null> {
  if (!address) return null
  const place = address.postal_code ? await findPincode(sql, address.postal_code) : null
  return place?.state_gst_code ?? writtenState(address)
}
