/** Attempts to pay for a hold (Task 6.2; CO-06, T33; docs/adr/0024, 2.1 and docs/adr/0025). */
import { MedusaError } from "@medusajs/framework/utils"

import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertPaise, type Paise } from "../lib/money"
import type { Payment } from "./price-order"
import type { AttemptBuyer, Snapshot } from "./snapshot"

export const RAZORPAY = "razorpay"

export type Attempt = {
  id: string
  holdId: string
  cartId: string
  method: NonNullable<Payment>
  provider: string | null
  amountPaise: Paise
  version: string
  status: "open" | "superseded" | "accepted"
  gatewayOrderId: string | null
  /** Medusa's payment session */
  sessionId: string | null
  /** Only for a replaced one: the end of its own 15 minutes. For the others the hold has it */
  heldUntil: Date | null
}

type Row = Omit<Attempt, "amountPaise"> & { amount: string }
const COLUMNS = `id, hold_id as "holdId", cart_id as "cartId", method, provider, amount_paise::text as amount, version,
  status, gateway_order_id as "gatewayOrderId", session_id as "sessionId", held_until as "heldUntil"`
const attemptFrom = ({ amount, ...row }: Row): Attempt => ({
  ...row,
  amountPaise: assertPaise(Number(amount)),
})

export class AttemptError extends Error {
  override name = "AttemptError"
  constructor(
    readonly reason: "already_paid" | "other_cart",
    message: string,
  ) {
    super(message)
  }
}

/**
 * The attempt for this hold: the open one while the same person still pays the same total the same way, otherwise a new one that
 * replaces it. The same amount with another `version` is a new attempt too: something else is being bought. So is another email address, or
 * a login in between: the order would go to the wrong address or miss in the account.
 * What the customer has seen is kept with it (snapshot.ts). Call it inside a transaction: `startPayment` does.
 * `replacedUntil`: the end of the 15 minutes as it was before this tap. It stays the end of the attempt that is replaced (ADR 0033).
 */
export async function openAttempt(
  sql: Sql,
  wanted: Pick<Attempt, "holdId" | "cartId" | "method" | "amountPaise" | "version"> & {
    snapshot: Snapshot
    buyer: AttemptBuyer
    replacedUntil: Date | null
  },
): Promise<Attempt> {
  const amount = assertPaise(wanted.amountPaise)
  // Nothing left to pay: store credit pays for everything (Task 7.3)
  const provider = wanted.method === "online" && amount > 0 ? RAZORPAY : null
  // Two taps at the same moment: the second waits here and then finds what the first one made
  await sql("select pg_advisory_xact_lock(hashtextextended(?, 0))", [`attempt:${wanted.holdId}`])
  const known = (
    await sql<Row & { sameBuyer: boolean }>(
      // Emptied by the retention rules: not the same, the order would have no address
      `select ${COLUMNS}, coalesce(buyer = ?::jsonb, false) as "sameBuyer" from checkout_attempt
       where hold_id = ? and status <> 'superseded'`,
      [JSON.stringify(wanted.buyer), wanted.holdId],
    )
  ).map(({ sameBuyer, ...row }) => ({ ...attemptFrom(row), sameBuyer }))
  if (known.some(({ status }) => status === "accepted")) {
    throw new AttemptError("already_paid", "This order is already paid")
  }
  const open = known[0]
  if (open && open.cartId !== wanted.cartId) {
    throw new AttemptError("other_cart", "This hold belongs to another cart")
  }
  if (
    open?.amountPaise === amount &&
    open.method === wanted.method &&
    open.version === wanted.version &&
    open.sameBuyer
  ) {
    const { sameBuyer: _, ...same } = open
    return same
  }
  if (open) {
    await sql(
      "update checkout_attempt set status = 'superseded', superseded_at = now(), held_until = ?, updated_at = now() where id = ?",
      [wanted.replacedUntil, open.id],
    )
  }
  const [made] = await sql<Row>(
    `insert into checkout_attempt (id, hold_id, cart_id, method, provider, amount_paise, version, snapshot, buyer)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?) returning ${COLUMNS}`,
    [
      letterId("att"),
      wanted.holdId,
      wanted.cartId,
      wanted.method,
      provider,
      amount,
      wanted.version,
      JSON.stringify(wanted.snapshot),
      JSON.stringify(wanted.buyer),
    ],
  )
  return attemptFrom(made as Row)
}

export async function attemptById(sql: Sql, id: string): Promise<Attempt | undefined> {
  const [row] = await sql<Row>(`select ${COLUMNS} from checkout_attempt where id = ?`, [id])
  return row && attemptFrom(row)
}

/** Also a superseded one: its window can still be open in another tab, and be paid (ADR 0024, 1.5). */
export async function attemptByGatewayOrder(
  sql: Sql,
  gatewayOrderId: string,
): Promise<Attempt | undefined> {
  const [row] = await sql<Row>(
    `select ${COLUMNS} from checkout_attempt where provider = ? and gateway_order_id = ?`,
    [RAZORPAY, gatewayOrderId],
  )
  return row && attemptFrom(row)
}

/**
 * Remembers the Razorpay order of an attempt and gives back the attempt as it is now. The first one saved stays: two calls at the
 * same moment can make two orders at Razorpay (tried), and the one that lost is never shown to anybody.
 */
export async function saveGatewayOrder(
  sql: Sql,
  attemptId: string,
  gatewayOrderId: string,
): Promise<Attempt> {
  await sql(
    "update checkout_attempt set gateway_order_id = ?, updated_at = now() where id = ? and gateway_order_id is null",
    [gatewayOrderId, attemptId],
  )
  const saved = await attemptById(sql, attemptId)
  if (!saved) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "The attempt to pay doesn't exist any more")
  }
  return saved
}

export async function saveSession(sql: Sql, attemptId: string, sessionId: string): Promise<void> {
  await sql(
    "update checkout_attempt set session_id = ?, updated_at = now() where id = ? and session_id is null",
    [sessionId, attemptId],
  )
}
