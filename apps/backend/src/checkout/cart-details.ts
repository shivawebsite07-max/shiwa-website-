/** What the order also needs to know about the cart, kept in the snapshot of a payment (Task 6.5; ADR 0024, 2.2; ADR 0028). Nothing personal. */
import { z } from "@medusajs/framework/zod"

import type { Sql } from "../lib/db"

/** What the piece was called and looked like when it was bought: products change later. */
export type PieceDetails = {
  product_id: string | null
  handle: string | null
  variant_title: string | null
  sku: string | null
  thumbnail: string | null
  requires_shipping: boolean
}
export type CartDetails = {
  region_id: string | null
  sales_channel_id: string | null
  /** Where the customer came from, e.g. { utm_source: "instagram" } */
  source: Record<string, string>
  pieces: Map<string, PieceDetails>
}

const SOURCES = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const
/** The browser writes these: short and plain, or left out */
const sourceText = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\w .+:/~-]+$/)

export const sourceFrom = (metadata: Record<string, unknown> | null): Record<string, string> =>
  Object.fromEntries(
    SOURCES.flatMap((name) => {
      const value = sourceText.safeParse(metadata?.[name])
      return value.success ? [[name, value.data]] : []
    }),
  )

export async function cartDetails(sql: Sql, cartId: string): Promise<CartDetails> {
  const [cart] = await sql<{
    region_id: string | null
    sales_channel_id: string | null
    metadata: Record<string, unknown> | null
  }>("select region_id, sales_channel_id, metadata from cart where id = ?", [cartId])
  const lines = await sql<PieceDetails & { id: string }>(
    `select id, product_id, product_handle as handle, variant_title, variant_sku as sku, thumbnail, requires_shipping
     from cart_line_item where cart_id = ? and deleted_at is null`,
    [cartId],
  )
  return {
    region_id: cart?.region_id ?? null,
    sales_channel_id: cart?.sales_channel_id ?? null,
    source: sourceFrom(cart?.metadata ?? null),
    pieces: new Map(lines.map(({ id, ...details }) => [id, details])),
  }
}
