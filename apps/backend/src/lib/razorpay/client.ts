/**
 * Our own small Razorpay client (Task 6.2, ADR 0025). Endpoints and fields: Razorpay's Indian documentation and answers
 * of the test account, 24 Dec 2026 (the list is in ADR 0024, "What we rely on").
 *
 * - Every call has a time limit. Only reading calls are repeated.
 * - Answers are checked, and only the fields we need are kept: no name, email, phone, card or UPI id gets further.
 * - Errors never hold a key, a header or what was sent.
 */
import { z } from "@medusajs/framework/zod"

import { assertPaise, type Paise } from "../money"
import { scrubText } from "../scrub"
import type { RazorpayConfig } from "./config"

export const RAZORPAY_API = "https://api.razorpay.com/v1"
export const CREATE_TIMEOUT_MS = 8000
/** For one try. All tries together stay within READ_BUDGET_MS. */
export const READ_TIMEOUT_MS = 3000
export const READ_BUDGET_MS = 8000
const READ_TRIES = 3
/** Its maximum. More answers "The count may not be greater than 100." (tried 24 Dec 2026) */
const LIST_SIZE = 100
const LIST_PAGES = 200

/** Minutes, counted from the start of the payment. Later, Razorpay sends the money back by itself (ADR 0024, 3.4). */
const EXPIRY_MINUTES = 45

const paise = z.number().int().nonnegative()
const orderId = z.string().regex(/^order_[A-Za-z0-9]{6,40}$/)
const paymentId = z.string().regex(/^pay_[A-Za-z0-9]{6,40}$/)

export const razorpayOrderSchema = z.object({
  id: orderId,
  amount: paise,
  amount_paid: paise,
  currency: z.string(),
  receipt: z.string().nullable(),
  status: z.enum(["created", "attempted", "paid"]),
})
export type RazorpayOrder = z.infer<typeof razorpayOrderSchema>

export const razorpayPaymentSchema = z.object({
  id: paymentId,
  order_id: orderId.nullish(),
  amount: paise,
  currency: z.string(),
  // A status we don't know is an error: guessing could make an order, or lose one
  status: z.enum(["created", "authorized", "captured", "refunded", "failed"]),
  method: z.string().nullish(),
  amount_refunded: paise.nullish(),
  created_at: z.number().int(),
})
export type RazorpayPayment = z.infer<typeof razorpayPaymentSchema>

const paymentList = z.object({ items: z.array(razorpayPaymentSchema) })
const refusal = z.object({
  error: z.object({ code: z.string().optional(), description: z.string().optional() }),
})

/**
 * - `no_answer`: time ran out or no connection. For createOrder it isn't known whether the order exists
 * - `busy`: Razorpay has a problem or gets too many calls (5xx, 429)
 * - `refused`: Razorpay understood and said no
 * - `keys`: our keys are wrong
 * - `odd_answer`: an answer that we don't understand, or that isn't what we asked for
 */
export type RazorpayErrorKind = "no_answer" | "busy" | "refused" | "keys" | "odd_answer"

export class RazorpayError extends Error {
  override name = "RazorpayError"
  constructor(
    readonly kind: RazorpayErrorKind,
    /** Without ids: "GET payments" */
    readonly call: string,
    detail: string,
  ) {
    super(`Razorpay, ${call}: ${detail}`)
  }
}

export type NewOrder = {
  attemptId: string
  cartId: string
  holdId: string
  amountPaise: Paise
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class RazorpayClient {
  private readonly authorization: string

  constructor(private readonly config: RazorpayConfig) {
    const pair = `${config.keyId}:${config.keySecret}`
    this.authorization = `Basic ${Buffer.from(pair).toString("base64")}`
  }

  /**
   * An order for exactly this amount. Asking again for the same attempt gives the same order (`unique_receipt`), so it is
   * safe after "no answer". Two trials with the test account shaped this: with another amount Razorpay silently
   * answers with the OLD order, so the answer is compared; and calls at the same moment can make two orders, so
   * the caller uses only the one that was saved first (saveGatewayOrder).
   */
  async createOrder(order: NewOrder): Promise<RazorpayOrder> {
    const call = "POST orders"
    const amount = assertPaise(order.amountPaise)
    // Razorpay accepts longer ones without a word, although its documentation says 40
    if (!/^[A-Za-z0-9_-]{10,40}$/.test(order.attemptId)) {
      throw new RazorpayError("refused", call, "the receipt must have 10 to 40 letters or digits")
    }
    const answer = await this.once("POST", "/orders", call, CREATE_TIMEOUT_MS, {
      amount,
      currency: "INR",
      receipt: order.attemptId,
      unique_receipt: true,
      notes: { cart_id: order.cartId, hold_id: order.holdId, env: this.config.environment },
      payment: {
        capture: "automatic",
        capture_options: {
          automatic_expiry_period: EXPIRY_MINUTES,
          // Without it Razorpay keeps late money for 5 days
          manual_expiry_period: EXPIRY_MINUTES,
          refund_speed: "normal",
        },
      },
    })
    const made = read(razorpayOrderSchema, answer, call)
    if (made.amount !== amount || made.currency !== "INR" || made.receipt !== order.attemptId) {
      throw new RazorpayError("odd_answer", call, "the order isn't the one we asked for")
    }
    if (made.status === "paid") {
      throw new RazorpayError("odd_answer", call, "the order is already paid")
    }
    return made
  }

  /** All payments that were tried for one order, also failed ones */
  async paymentsOf(id: string, budgetMs = READ_BUDGET_MS): Promise<RazorpayPayment[]> {
    const call = "GET orders/payments"
    const answer = await this.reading(
      `/orders/${this.id(orderId, id, call)}/payments`,
      call,
      budgetMs,
    )
    return read(paymentList, answer, call).items
  }

  async payment(id: string, budgetMs = READ_BUDGET_MS): Promise<RazorpayPayment> {
    const call = "GET payments"
    const answer = await this.reading(`/payments/${this.id(paymentId, id, call)}`, call, budgetMs)
    const found = read(razorpayPaymentSchema, answer, call)
    if (found.id !== id) throw new RazorpayError("odd_answer", call, "another payment came back")
    return found
  }

  /**
   * All payments that were started in this time, of every status, newest first. Razorpay gives at most 100 at a time. `to` keeps the pages
   * from moving while new payments come in.
   */
  async paymentsBetween(from: Date, to: Date): Promise<RazorpayPayment[]> {
    const call = "GET payments (list)"
    const seconds = (date: Date) => Math.floor(date.getTime() / 1000)
    const found = new Map<string, RazorpayPayment>()
    for (let page = 0; page < LIST_PAGES; page += 1) {
      const query = `from=${seconds(from)}&to=${seconds(to)}&count=${LIST_SIZE}&skip=${page * LIST_SIZE}`
      const { items } = read(
        paymentList,
        await this.reading(`/payments?${query}`, call, READ_BUDGET_MS),
        call,
      )
      for (const one of items) found.set(one.id, one)
      if (items.length < LIST_SIZE) return [...found.values()]
    }
    throw new RazorpayError("odd_answer", call, `more than ${LIST_PAGES * LIST_SIZE} payments`)
  }

  /** Ids can come from a browser and end up in an address */
  private id(schema: z.ZodString, id: string, call: string): string {
    if (!schema.safeParse(id).success) throw new RazorpayError("refused", call, "not a valid id")
    return id
  }

  private async reading(path: string, call: string, budgetMs: number): Promise<unknown> {
    const end = Date.now() + budgetMs
    for (let attempt = 1; ; attempt += 1) {
      try {
        const left = Math.max(1, end - Date.now())
        return await this.once("GET", path, call, Math.min(READ_TIMEOUT_MS, left))
      } catch (error) {
        const again =
          error instanceof RazorpayError && (error.kind === "no_answer" || error.kind === "busy")
        const pause = 200 * 2 ** attempt * (0.75 + Math.random() / 2)
        if (!again || attempt >= READ_TRIES || Date.now() + pause >= end) throw error
        await wait(pause)
      }
    }
  }

  private async once(
    method: "GET" | "POST",
    path: string,
    call: string,
    timeoutMs: number,
    body?: object,
  ): Promise<unknown> {
    let status: number
    let text: string
    try {
      const response = await fetch(`${RAZORPAY_API}${path}`, {
        method,
        headers: {
          Authorization: this.authorization,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        // Our keys must never follow to another address
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      })
      status = response.status
      text = await response.text()
    } catch (error) {
      // Only the name: the message of a connection error can hold addresses and credentials
      const name = error instanceof Error ? error.name : "Error"
      throw new RazorpayError("no_answer", call, `no answer (${name})`)
    }
    let answer: unknown
    try {
      answer = JSON.parse(text)
    } catch {
      answer = undefined
    }
    if (status >= 200 && status < 300 && answer !== undefined) return answer
    const said = refusal.safeParse(answer).data?.error
    const detail = scrubText(`${status} ${said?.code ?? ""} ${said?.description ?? ""}`.trim())
    const kind: RazorpayErrorKind =
      status === 401
        ? "keys"
        : status === 429 || status >= 500
          ? "busy"
          : status >= 400
            ? "refused"
            : "odd_answer"
    throw new RazorpayError(kind, call, detail.slice(0, 200))
  }
}

function read<T>(schema: z.ZodType<T>, answer: unknown, call: string): T {
  const checked = schema.safeParse(answer)
  if (checked.success) return checked.data
  // The names of the fields, never what is in them
  const fields = checked.error.issues.map(({ path }) => path.join(".") || "answer")
  throw new RazorpayError("odd_answer", call, `unexpected ${[...new Set(fields)].join(", ")}`)
}
