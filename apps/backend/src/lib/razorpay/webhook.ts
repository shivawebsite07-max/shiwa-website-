/**
 * Reads Razorpay's webhook messages (Task 6.3; ADR 0024, section 4). Only ids, the type, an amount and a time are taken out: the
 * message also holds the customer's email, phone and UPI id, and none of that gets further.
 * Shapes: Razorpay's Indian pages on payment, order, refund and dispute events, 24 Dec 2026.
 */
import { createHash } from "node:crypto"
import { z } from "@medusajs/framework/zod"

/** What the owner ticks in Razorpay's dashboard: `docs/owner-setup.md`, step 7. A test compares both lists. */
export const RAZORPAY_EVENTS = [
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "order.paid",
  "refund.created",
  "refund.processed",
  "refund.failed",
  "payment.dispute.created",
  "payment.dispute.won",
  "payment.dispute.lost",
  "payment.dispute.closed",
  "payment.dispute.under_review",
  "payment.dispute.action_required",
] as const

/** The type of a signed message that we can't read. It is saved all the same, and a person looks at it. */
export const UNREADABLE = "unreadable"

export type EventNote = {
  type: string
  paymentId: string | null
  gatewayOrderId: string | null
  refundId: string | null
  disputeId: string | null
  /** Of the refund, the dispute or the payment. Only to show: decisions use what Razorpay answers when asked */
  amountPaise: number | null
  createdAt: Date | null
}

const id = (prefix: string) =>
  z
    .string()
    .regex(new RegExp(`^${prefix}_[A-Za-z0-9]{6,40}$`))
    .nullish()
    .catch(null)
const paise = z.number().int().nonnegative().nullish().catch(null)
const entity = <Shape extends z.ZodRawShape>(shape: Shape) =>
  z
    .object({ entity: z.object(shape) })
    .nullish()
    .catch(null)
const money = { amount: paise, currency: z.string().nullish().catch(null) }

/** Razorpay may add fields at any time, so unknown ones are dropped here and not refused. */
const messageSchema = z.object({
  event: z.string().regex(/^[a-z0-9_]+(\.[a-z0-9_]+){1,4}$/),
  created_at: z.number().int().positive().max(9_999_999_999).nullish().catch(null),
  payload: z
    .object({
      payment: entity({ id: id("pay"), order_id: id("order"), ...money }),
      order: entity({ id: id("order") }),
      refund: entity({ id: id("rfnd"), payment_id: id("pay"), ...money }),
      dispute: entity({ id: id("disp"), payment_id: id("pay"), ...money }),
    })
    .catch({}),
})

export function readWebhook(body: unknown): EventNote {
  const read = messageSchema.safeParse(body)
  if (!read.success) {
    return {
      type: UNREADABLE,
      paymentId: null,
      gatewayOrderId: null,
      refundId: null,
      disputeId: null,
      amountPaise: null,
      createdAt: null,
    }
  }
  const { event, created_at, payload } = read.data
  const payment = payload.payment?.entity
  const refund = payload.refund?.entity
  const dispute = payload.dispute?.entity
  const about = refund ?? dispute ?? payment
  return {
    type: event,
    paymentId: payment?.id ?? refund?.payment_id ?? dispute?.payment_id ?? null,
    gatewayOrderId: payment?.order_id ?? payload.order?.entity.id ?? null,
    refundId: refund?.id ?? null,
    disputeId: dispute?.id ?? null,
    amountPaise: about?.currency === "INR" ? (about.amount ?? null) : null,
    createdAt: created_at ? new Date(created_at * 1000) : null,
  }
}

export const bodyHash = (raw: Buffer): string => createHash("sha256").update(raw).digest("hex")

/** Razorpay's own id of the event, the same for each repeat. Without one, the same message still has the same name. */
export const eventIdOf = (header: unknown, hash: string): string =>
  typeof header === "string" && /^[A-Za-z0-9_-]{6,100}$/.test(header) ? header : `sha256:${hash}`
