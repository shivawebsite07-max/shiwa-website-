/**
 * Paying with store credit (Task 7.3; RX-05; PRD §11, §12; ADR 0036). It is a way of paying, not a discount: the order costs the same, and only
 * what is left goes to Razorpay or to the courier.
 *
 * Like a coupon it is kept for a cart while its payment runs. A payment that arrives later has to claim it again. It is used up in the same step
 * that makes the order. The database never lets more be used than was given.
 */
import { LedgerService } from "../ledger/service"
import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import type { Paise } from "../lib/money"
import { assertOpen } from "../offers/cart-coupon"

/** Razorpay takes ₹1 at least (docs: "Minimum: 100") */
export const LEAST_PAYMENT_PAISE = 100

/** How much credit an order of this total takes. What is left to pay is nothing, or enough for Razorpay. */
export function creditToUse(total: Paise, available: Paise): Paise {
  const used = Math.min(total, available)
  const left = total - used
  return left > 0 && left < LEAST_PAYMENT_PAISE ? Math.max(0, total - LEAST_PAYMENT_PAISE) : used
}

type Account = { left: Paise; held: Paise }
/** `left`: given and not used. `held`: kept for payments that run in other carts */
async function accountOf(
  sql: Sql,
  customerId: string,
  cartId: string | null,
  { lock = false } = {},
): Promise<Account> {
  const [row] = await sql<{ left: Paise }>(
    `select (issued_paise - used_paise)::float8 as left from store_credit_account where customer_id = ?${lock ? " for update" : ""}`,
    [customerId],
  )
  if (!row) return { left: 0, held: 0 }
  const [others] = await sql<{ held: Paise }>(
    `select coalesce(sum(held_paise), 0)::float8 as held from cart_store_credit
     where customer_id = ? and held_until > now() and cart_id is distinct from ?`,
    [customerId, cartId],
  )
  return { left: row.left, held: others?.held ?? 0 }
}

/** What this cart could use now */
export async function availableCredit(
  sql: Sql,
  customerId: string,
  cartId: string | null = null,
  options?: { lock: boolean },
): Promise<Paise> {
  const { left, held } = await accountOf(sql, customerId, cartId, options)
  return Math.max(0, left - held)
}

export type CreditOfCart = {
  available_paise: Paise
  /** The customer wants to use it */
  chosen: boolean
  used_paise: Paise
}
/** Null for a guest: credit belongs to an account */
export async function creditOfCart(
  sql: Sql,
  cartId: string,
  customerId: string | null,
  total: Paise,
  /** The replacement for a returned piece is always paid with what that piece was worth, and with no more */
  exchange: { creditPaise: Paise } | null = null,
): Promise<CreditOfCart | null> {
  const [account] = customerId
    ? await sql<{ chosen: boolean }>(
        `select exists (select 1 from cart_store_credit where cart_id = ? and customer_id = u.id) as chosen from customer u
         where u.id = ? and u.has_account and u.deleted_at is null`,
        [cartId, customerId],
      )
    : []
  if (!account || !customerId) return null
  const free = await availableCredit(sql, customerId, cartId)
  const available_paise = exchange ? Math.min(free, exchange.creditPaise) : free
  const chosen = account.chosen || exchange !== null
  return { available_paise, chosen, used_paise: chosen ? creditToUse(total, available_paise) : 0 }
}

/** The customer switches it on or off. False: this cart belongs to no account. */
export async function chooseCredit(sql: Sql, cartId: string, use: boolean): Promise<boolean> {
  await assertOpen(sql, cartId)
  if (!use) {
    // Not once a payment has arrived: then it belongs to the order that is being made
    await sql(
      "delete from cart_store_credit where cart_id = ? and held_until is distinct from 'infinity'",
      [cartId],
    )
    return true
  }
  const rows = await sql(
    `insert into cart_store_credit (id, cart_id, customer_id)
     select ?, c.id, u.id from cart c join customer u on u.id = c.customer_id and u.has_account and u.deleted_at is null where c.id = ?
     on conflict (cart_id) where deleted_at is null do update set customer_id = excluded.customer_id, updated_at = now(),
       held_paise = case when cart_store_credit.customer_id = excluded.customer_id then cart_store_credit.held_paise else 0 end,
       held_until = case when cart_store_credit.customer_id = excluded.customer_id then cart_store_credit.held_until end
     returning id`,
    [letterId("ccred"), cartId],
  )
  return rows.length > 0
}

/** Did this cart choose store credit? Without looking at how much there is */
export const wantsCredit = async (sql: Sql, cartId: string): Promise<boolean> =>
  (await sql("select 1 from cart_store_credit where cart_id = ?", [cartId])).length > 0

type Part = { cartId: string; customerId: string | null; amountPaise: Paise }

/**
 * Keeps this part of the credit for the cart, instead of what was kept before. Whoever asks at the same moment waits for the row of the account,
 * so two carts never both get the same rupee. False: there isn't enough any more. Call it in a transaction. `until` null: until the order is made.
 */
export async function holdCredit(
  sql: Sql,
  { cartId, customerId, amountPaise, until }: Part & { until: Date | null },
): Promise<boolean> {
  if (amountPaise === 0 || !customerId) {
    await sql(
      "update cart_store_credit set held_paise = 0, held_until = null, updated_at = now() where cart_id = ?",
      [cartId],
    )
    return amountPaise === 0
  }
  if ((await availableCredit(sql, customerId, cartId, { lock: true })) < amountPaise) return false
  await sql(
    `insert into cart_store_credit (id, cart_id, customer_id, held_paise, held_until) values (?, ?, ?, ?, coalesce(?::timestamptz, 'infinity'))
     on conflict (cart_id) where deleted_at is null do update set customer_id = excluded.customer_id, held_paise = excluded.held_paise,
       held_until = excluded.held_until, updated_at = now()`,
    [letterId("ccred"), cartId, customerId, amountPaise, until],
  )
  return true
}

/** The order is certain: what is kept stays until it is made */
export const keepCredit = (sql: Sql, cartId: string) =>
  sql(
    "update cart_store_credit set held_until = 'infinity', updated_at = now() where cart_id = ? and held_paise > 0",
    [cartId],
  )

/** The cart's payment has ended without an order. Not while the cart has another hold: a changed cart takes the credit along. */
export async function releaseCredit(sql: Sql, cartId: string): Promise<void> {
  await sql(
    `update cart_store_credit set held_paise = 0, held_until = null, updated_at = now() where cart_id = ? and held_paise > 0 and not exists (
       select 1 from checkout_hold h where h.cart_id = cart_store_credit.cart_id and h.status in ('opening', 'active', 'confirming', 'converted'))`,
    [cartId],
  )
}

/** The order is there: its credit is used up. In the step that makes the order count, and only once. */
export async function spendCredit(
  sql: Sql,
  { cartId, orderId, customerId, amountPaise }: Part & { orderId: string },
): Promise<void> {
  if (amountPaise > 0) {
    if (!customerId) throw new Error(`Order ${orderId} has store credit of nobody`)
    await LedgerService.useCredit(sql, {
      customerId,
      orderId,
      amountPaise,
      occurredAt: new Date(),
    })
  }
  await sql("delete from cart_store_credit where cart_id = ?", [cartId])
}

export type CreditLine = {
  /** Signed: "-" was used */
  amount_paise: Paise
  reason: string | null
  order_id: string | null
  number: number | null
  at: Date
  expires_at: Date | null
}
/** For the account page: what is there, and how it came about */
export async function creditStatement(sql: Sql, customerId: string) {
  const { left, held } = await accountOf(sql, customerId, null)
  const lines = await sql<CreditLine>(
    `select (case l.direction when '+' then l.amount_paise else -l.amount_paise end)::float8 as amount_paise, l.reason, l.order_id,
       o.display_id as number, l.occurred_at as at, l.expires_at
     from money_ledger l left join "order" o on o.id = l.order_id and not o.is_draft_order
     where l.customer_id = ? and l.type in ('store_credit_issued', 'store_credit_used') order by l.occurred_at desc, l.id limit 200`,
    [customerId],
  )
  return { balance_paise: left, held_paise: Math.min(held, left), lines }
}

/**
 * Every night: credit that has run out. What was used counts against the part that ends first, so a customer never loses more than they must.
 * Credit that is kept for a payment at this moment waits for the next night.
 */
export async function endOldCredit(
  inTx: <T>(work: (sql: Sql) => Promise<T>) => Promise<T>,
  sql: Sql,
  now = new Date(),
): Promise<number> {
  const due = await sql<{ id: string }>(
    `select customer_id as id from store_credit_account a where issued_paise > used_paise and used_paise <
       (select coalesce(sum(amount_paise), 0) from money_ledger l where l.customer_id = a.customer_id and l.expires_at <= ?) order by 1`,
    [now],
  )
  let ended = 0
  for (const { id } of due) {
    ended += await inTx(async (tx) => {
      const free = await availableCredit(tx, id, null, { lock: true })
      const [row] = await tx<{ over: Paise }>(
        `select ((select coalesce(sum(amount_paise), 0) from money_ledger l where l.customer_id = a.customer_id and l.expires_at <= ?)
           - used_paise)::float8 as over from store_credit_account a where customer_id = ?`,
        [now, id],
      )
      const amountPaise = Math.min(free, row?.over ?? 0)
      if (amountPaise <= 0) return 0
      await LedgerService.endCredit(tx, {
        customerId: id,
        amountPaise,
        reference: `expired:${id}:${now.toISOString().slice(0, 10)}`,
        reason: "Expired",
      })
      return 1
    })
  }
  return ended
}

/** Forgets a person (AC-05). Their credit ends with the account; the page that deletes it says so. Call it before the carts are deleted. */
export async function forgetCreditOf(sql: Sql, customerIds: readonly string[]): Promise<void> {
  for (const customerId of customerIds) {
    const { left } = await accountOf(sql, customerId, null, { lock: true })
    if (left > 0) {
      await LedgerService.endCredit(sql, {
        customerId,
        amountPaise: left,
        reference: `erased:${customerId}`,
        reason: "The account was deleted",
      })
    }
  }
  await sql("delete from cart_store_credit where customer_id = any(?)", [[...customerIds]])
}

/** Carts that were never ordered */
export async function forgetOldCartCredit(sql: Sql): Promise<number> {
  const gone = await sql(
    "delete from cart_store_credit where held_paise = 0 and updated_at < now() - interval '30 days' returning 1",
  )
  return gone.length
}
