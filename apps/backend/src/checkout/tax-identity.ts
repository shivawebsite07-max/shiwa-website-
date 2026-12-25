/**
 * The buyer's PAN for orders above ₹2 lakh, or their statement that they have none (Task 5.4; CO-16, PRD §20).
 * Encrypted with DATA_ENCRYPTION_KEY and tied to its cart. Never logged, and shown only in part. docs/adr/0021.
 */
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import type { Sql } from "../lib/db"
import { requireEnv } from "../lib/env"
import { letterId } from "../lib/letter-id"
import { seal, unseal } from "../lib/seal"

const PURPOSE = "tax-identity"
const key = (): string => requireEnv(process.env, "DATA_ENCRYPTION_KEY")

/**
 * Whether the PAN really exists can't be checked here: that needs a paid service. The fourth letter is the kind of holder: P person,
 * C company, H family, F firm, A, B, T, L, J and G others. E (LLP) isn't on every list, but a real buyer must never be refused.
 */
export const panSchema = z
  .string()
  .transform((typed) => typed.replace(/[\s-]/g, "").toUpperCase())
  .pipe(
    z
      .string()
      .regex(
        /^[A-Z]{3}[ABCEFGHJLPT][A-Z]\d{4}[A-Z]$/,
        "must be written as on the PAN card, for example ABCPE1234F",
      ),
  )

/**
 * TODO(Task 14.4, CA: Q16): Form 97 itself isn't built, because its official fields could not be checked. The customer only
 * states that they have no PAN, and the order is held until the shop has completed the form with them.
 */
export const taxIdentitySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pan"), pan: panSchema }).strict(),
  z.object({ kind: z.literal("form97"), no_pan: z.literal(true) }).strict(),
])
export type TaxIdentityInput = z.output<typeof taxIdentitySchema>
export type TaxIdentity = { kind: "pan" | "form97"; masked: string | null; given_at: Date }

/** "ABCPE1234F" → "AB*******F" */
export const maskPan = (pan: string): string => `${pan.slice(0, 2)}*******${pan.slice(-1)}`

/** One per cart: a new one replaces the old one. Not possible any more once the cart is an order. */
export async function saveTaxIdentity(
  sql: Sql,
  cartId: string,
  input: TaxIdentityInput,
): Promise<void> {
  const pan = input.kind === "pan" ? input.pan : null
  const saved = await sql(
    `insert into tax_identity (id, cart_id, kind, sealed, masked)
     select ?, c.id, ?, ?, ? from cart c where c.id = ? and c.completed_at is null
     on conflict (cart_id) where deleted_at is null do update
       set kind = excluded.kind, sealed = excluded.sealed, masked = excluded.masked, updated_at = now()
     returning id`,
    [
      letterId("taxid"),
      input.kind,
      pan && seal(pan, cartId, key(), PURPOSE),
      pan && maskPan(pan),
      cartId,
    ],
  )
  if (!saved.length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order has already been placed.")
  }
}

export async function taxIdentityOf(sql: Sql, cartId: string): Promise<TaxIdentity | null> {
  const [row] = await sql<TaxIdentity>(
    "select kind, masked, updated_at as given_at from tax_identity where cart_id = ? and deleted_at is null",
    [cartId],
  )
  return row ?? null
}

/** The whole PAN, for the shop's tax records only. Whoever calls this must check who is asking. */
export async function readPan(sql: Sql, cartId: string): Promise<string | null> {
  const [row] = await sql<{ sealed: string | null }>(
    "select sealed from tax_identity where cart_id = ? and deleted_at is null",
    [cartId],
  )
  return row?.sealed ? z.string().parse(unseal(row.sealed, cartId, key(), PURPOSE)) : null
}
