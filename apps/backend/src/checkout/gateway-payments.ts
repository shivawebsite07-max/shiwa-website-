/**
 * What became of each payment (Task 6.5), and what a person must look at (Task 6.6; ADR 0024, 1.1, 3.2 and 3.4; ADR 0028). The database makes
 * sure that one order has at most one payment that counts, and that never more than was paid is asked back.
 */
import { LedgerService } from "../ledger/service"
import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertPaise, type Paise } from "../lib/money"
import type { RazorpayPayment } from "../lib/razorpay"
import { addRequest, leftToRefund } from "../refunds/requests"
import type { RefundType } from "../refunds/rules"
import { RAZORPAY } from "./attempts"

export type Source = "webhook" | "client_callback" | "reconciliation" | "timer"
/**
 * `too_late`: started after the time at which the unpaid order closes (decision 9). `sold_out`: on time or a little late, but the pieces are
 * gone. `coupon_used` and `credit_used`: likewise, but its coupon or store credit was used up elsewhere since (ADR 0033, 0036). The money of
 * these and of a `duplicate` goes back.
 */
export type Returned = "duplicate" | "sold_out" | "too_late" | "coupon_used" | "credit_used"
export type Outcome = "accepted" | Returned | "mismatch" | "unknown"
/** For "outcome in …" */
export const RETURNED = "('duplicate', 'sold_out', 'too_late', 'coupon_used', 'credit_used')"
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
  | "paid_credit_used"
  | "payment_mismatch"
  | "unknown_payment"
  | "order_total_differs"
  | "refund_without_request"
  // What Razorpay has paid out, against our books (src/reconciliation/settlements.ts)
  | "settlement_unknown"
  | "settlement_differs"
  | "settlement_correction"
  | "payment_not_settled"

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

type AutoReason =
  | "duplicate_payment"
  | "paid_but_sold"
  | "paid_too_late"
  | "paid_coupon_used"
  | "paid_credit_used"
  | "order_cancelled"
const AUTO: Record<AutoReason, { key: string; type: RefundType }> = {
  duplicate_payment: { key: "double", type: "auto_double_payment" },
  paid_but_sold: { key: "late", type: "auto_late_payment" },
  paid_too_late: { key: "late", type: "auto_late_payment" },
  paid_coupon_used: { key: "late", type: "auto_late_payment" },
  paid_credit_used: { key: "late", type: "auto_late_payment" },
  order_cancelled: { key: "cancel", type: "auto_cancel" },
}

/**
 * Asks for the whole payment back, once, by the shop's own rules: nobody has to approve it, and the minute job sends it (src/refunds). Store
 * credit is back at once. Was a part given back before, then the rest.
 */
export async function requestRefund(
  sql: Sql,
  { reason, paymentId, orderId }: { reason: AutoReason; paymentId: string; orderId: string | null },
): Promise<void> {
  const { key, type } = AUTO[reason]
  // Razorpay takes only letters, digits, - and _ in a key
  const wanted = `${key}-${paymentId.replace(":", "-")}`
  const [known] = await sql("select 1 from refund_request where key = ?", [wanted])
  if (known) return
  const left = await leftToRefund(sql, paymentId)
  if (left === 0) return
  await addRequest(sql, {
    key: wanted,
    type,
    reason,
    paymentId,
    orderId,
    amountPaise: left,
    computedPaise: left,
    requestedBy: null,
  })
}
