/**
 * What became of each payment (Task 6.5), and what a person must look at (Task 6.6; ADR 0024, 1.1, 3.2 and 3.4; ADR 0028). The database makes
 * sure that one order has at most one payment that counts, and that never more than was paid is asked back.
 */
import { LedgerService } from "../ledger/service"
import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertPaise, type Paise } from "../lib/money"
import type { RazorpayPayment } from "../lib/razorpay"
import { RAZORPAY } from "./attempts"

export type Source = "webhook" | "client_callback" | "reconciliation" | "timer"
/**
 * `too_late`: started after the time at which the unpaid order closes (decision 9). `sold_out`: on time or a little late, but the pieces are
 * gone. `coupon_used`: likewise, but its coupon was used up elsewhere since (ADR 0033). The money of these and of a `duplicate` goes back.
 */
export type Returned = "duplicate" | "sold_out" | "too_late" | "coupon_used"
export type Outcome = "accepted" | Returned | "mismatch" | "unknown"
/** For "outcome in …" */
export const RETURNED = "('duplicate', 'sold_out', 'too_late', 'coupon_used')"
export type GatewayPayment = {
  paymentId: string
  attemptId: string | null
  holdId: string | null
  orderId: string | null
  amountPaise: Paise
  outcome: Outcome
}

const COLUMNS = `payment_id as "paymentId", attempt_id as "attemptId", hold_id as "holdId", order_id as "orderId",
  amount_paise::float8 as "amountPaise", outcome`

export async function paymentById(
  sql: Sql,
  paymentId: string,
): Promise<GatewayPayment | undefined> {
  const [row] = await sql<GatewayPayment>(
    `select ${COLUMNS} from gateway_payment where provider = ? and payment_id = ?`,
    [RAZORPAY, paymentId],
  )
  return row
}

/** The payment that made this hold an order */
export async function acceptedPayment(
  sql: Sql,
  holdId: string,
): Promise<GatewayPayment | undefined> {
  const [row] = await sql<GatewayPayment>(
    `select ${COLUMNS} from gateway_payment where hold_id = ? and outcome = 'accepted'`,
    [holdId],
  )
  return row
}

/**
 * The first one who writes a payment decides. False: somebody else has written it already. Call it in a transaction: whatever becomes of the
 * payment, its money has arrived, so it goes into the ledger in the same step (Task 7.1).
 */
export async function savePayment(
  sql: Sql,
  payment: RazorpayPayment,
  about: Pick<GatewayPayment, "attemptId" | "holdId" | "orderId" | "outcome"> & { source: Source },
): Promise<boolean> {
  const rows = await sql(
    `insert into gateway_payment (id, provider, payment_id, gateway_order_id, attempt_id, hold_id, order_id, amount_paise, currency, method,
       outcome, source) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (provider, payment_id) do nothing returning id`,
    [
      letterId("gpay"),
      RAZORPAY,
      payment.id,
      payment.order_id ?? null,
      about.attemptId,
      about.holdId,
      about.orderId,
      assertPaise(payment.amount),
      payment.currency,
      payment.method ?? null,
      about.outcome,
      about.source,
    ],
  )
  if (rows.length === 0) return false
  // Another currency can't be added up with ours. Such a payment is an open point for a person (T33)
  if (payment.currency === "INR" && payment.amount > 0) {
    await LedgerService.capture(sql, {
      paymentId: payment.id,
      orderId: about.orderId,
      amountPaise: payment.amount,
      occurredAt: new Date(payment.created_at * 1000),
    })
  }
  return true
}

export type ExceptionType =
  | "duplicate_payment"
  | "paid_but_sold"
  | "paid_too_late"
  | "paid_coupon_used"
  | "payment_mismatch"
  | "unknown_payment"
  | "order_total_differs"

/** Something a person should know. Once per type and reference. */
export async function noteException(
  sql: Sql,
  one: {
    type: ExceptionType
    reference: string
    orderId?: string | null
    cartId?: string | null
    amountPaise?: Paise | null
  },
): Promise<void> {
  await sql(
    `insert into checkout_exception (id, type, reference, order_id, cart_id, amount_paise) values (?, ?, ?, ?, ?, ?)
     on conflict (type, reference) do nothing`,
    [
      letterId("cexc"),
      one.type,
      one.reference,
      one.orderId ?? null,
      one.cartId ?? null,
      one.amountPaise ?? null,
    ],
  )
}

export type RefundReason =
  "duplicate_payment" | "paid_but_sold" | "paid_too_late" | "paid_coupon_used" | "order_cancelled"
const KEY: Record<RefundReason, string> = {
  duplicate_payment: "double",
  paid_but_sold: "late",
  paid_too_late: "late",
  paid_coupon_used: "late",
  order_cancelled: "cancel",
}

/** Asks for the whole payment back, once. TODO(Task 7.2): carry it out at Razorpay with this key. */
export async function requestRefund(
  sql: Sql,
  {
    reason,
    paymentId,
    orderId,
    amountPaise,
  }: {
    reason: RefundReason
    paymentId: string
    orderId: string | null
    amountPaise: Paise
  },
): Promise<void> {
  const key = `${KEY[reason]}-${paymentId}`
  // Not "on conflict": the guard against asking for too much looks first, and would refuse the second time
  await sql(
    `insert into refund_request (id, key, reason, provider, payment_id, order_id, amount_paise)
     select ?, ?, ?, ?, ?, ?, ? where not exists (select 1 from refund_request where key = ?)`,
    [letterId("rreq"), key, reason, RAZORPAY, paymentId, orderId, assertPaise(amountPaise), key],
  )
}
