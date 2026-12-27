/**
 * Carts of an exchange (Task 7.4; ADR 0037): the replacement for a returned piece. The shop makes them (src/returns/exchange.ts). Delivery is free,
 * a coupon and cash aren't possible, and what the returned piece was worth pays for it.
 */
import type { Sql } from "../lib/db"
import type { Paise } from "../lib/money"

export type ExchangeCart = { creditPaise: Paise; status: "open" | "ordered" | "ended" }
/** Null for every other cart */
export const exchangeOfCart = async (sql: Sql, cartId: string): Promise<ExchangeCart | null> =>
  (
    await sql<ExchangeCart>(
      `select credit_paise as "creditPaise", status from return_exchange where cart_id = ?`,
      [cartId],
    )
  )[0] ?? null
