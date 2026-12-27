/**
 * Razorpay inside Medusa's payment module (Task 6.2; PRD §7, §9, CO-06, §12; docs/adr/0025). Medusa only keeps the record: what is
 * paid comes from our own attempt (src/checkout/attempts.ts), and whether it is paid from Razorpay. Card numbers never
 * reach us, because the customer types them in Razorpay's window.
 */
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  Logger,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  AbstractPaymentProvider,
  ContainerRegistrationKeys,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"

import { attemptById, RAZORPAY, saveGatewayOrder, type Attempt } from "../../checkout/attempts"
import { sqlOn, type Sql } from "../../lib/db"
import { fromMedusaAmount, type MedusaAmount } from "../../lib/money"
import { alertOwner } from "../../lib/owner-alerts"
import {
  decidingPayment,
  RazorpayError,
  razorpayFrom,
  type RazorpayClient,
  type RazorpayPayment,
  type Verdict,
} from "../../lib/razorpay"

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

/**
 * Medusa's word for each verdict. Never "authorized": Medusa would then record a payment before the money is there. A failed
 * try stays "pending", because the customer can try again and Razorpay can still change its mind.
 */
const STATUS: Record<Verdict, PaymentSessionStatus> = {
  paid: PaymentSessionStatus.CAPTURED,
  not_yet: PaymentSessionStatus.PENDING,
  failed: PaymentSessionStatus.PENDING,
  refunded: PaymentSessionStatus.CANCELED,
  mismatch: PaymentSessionStatus.ERROR,
}

/** What Medusa saves. The customer's browser can read it, so only ids. */
const sessionData = (attempt: Attempt, payment?: RazorpayPayment) => ({
  attempt_id: attempt.id,
  razorpay_order_id: attempt.gatewayOrderId,
  ...(payment ? { razorpay_payment_id: payment.id, method: payment.method ?? null } : {}),
})

class RazorpayProvider extends AbstractPaymentProvider {
  static override identifier = RAZORPAY
  private readonly sql: Sql
  private readonly logger: Logger

  constructor(container: Record<string, unknown>, options?: Record<string, unknown>) {
    super(container, options)
    this.sql = sqlOn(container[ContainerRegistrationKeys.PG_CONNECTION])
    this.logger = container[ContainerRegistrationKeys.LOGGER] as Logger
  }

  private client(): RazorpayClient {
    const client = razorpayFrom(process.env)
    if (!client) throw refuse("Online payment isn't set up yet.")
    return client
  }

  /** `data` can come from a browser. Only the id of the attempt is read from it; the rest is ours. */
  private async attemptIn(data: Record<string, unknown> | undefined): Promise<Attempt> {
    const id = data?.attempt_id
    const attempt = typeof id === "string" ? await attemptById(this.sql, id) : undefined
    if (attempt?.provider !== RAZORPAY) throw refuse("A payment can only start at checkout.")
    return attempt
  }

  /** The attempt has the amount of computeCheckoutTotals(). Any other amount is refused (T33, rule 2). */
  private async attemptFor(
    data: Record<string, unknown> | undefined,
    { amount, currency_code }: { amount: unknown; currency_code: string },
  ): Promise<Attempt> {
    const attempt = await this.attemptIn(data)
    if (attempt.status !== "open") throw refuse("This payment was replaced by a newer one.")
    if (
      currency_code.toLowerCase() !== "inr" ||
      fromMedusaAmount(amount as MedusaAmount) !== attempt.amountPaise
    ) {
      throw refuse("The amount isn't the total of this order.")
    }
    return attempt
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    let attempt = await this.attemptFor(input.data, input)
    if (!attempt.gatewayOrderId) {
      const order = await this.createOrder(attempt)
      attempt = await saveGatewayOrder(this.sql, attempt.id, order)
      // Replaced while Razorpay was answering: the order stays known, but this customer gets the newer one
      if (attempt.status !== "open") throw refuse("This payment was replaced by a newer one.")
    }
    return {
      id: attempt.gatewayOrderId as string,
      status: PaymentSessionStatus.PENDING,
      data: sessionData(attempt),
    }
  }

  private async createOrder(attempt: Attempt): Promise<string> {
    const { id: attemptId, cartId, holdId, amountPaise } = attempt
    try {
      return (await this.client().createOrder({ attemptId, cartId, holdId, amountPaise })).id
    } catch (error) {
      if (error instanceof RazorpayError && ["keys", "odd_answer"].includes(error.kind)) {
        void alertOwner(this.logger, {
          severity: "critical",
          key: `razorpay:${error.kind}`,
          title: "Customers can't pay online: Razorpay doesn't make orders as we expect",
          details: `${error.message}. Check the keys and Razorpay's dashboard.`,
        })
      }
      throw error
    }
  }

  /** An attempt never changes its amount. Another total needs a new attempt, and so a new session. */
  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    return { data: sessionData(await this.attemptFor(input.data, input)) }
  }

  /** Also for a replaced attempt: it can be paid in another tab, and the first payment wins (ADR 0024, 1.5). */
  private async look(data: Record<string, unknown> | undefined) {
    const attempt = await this.attemptIn(data)
    const { gatewayOrderId, amountPaise } = attempt
    const found = gatewayOrderId
      ? decidingPayment(await this.client().paymentsOf(gatewayOrderId), {
          gatewayOrderId,
          amountPaise,
        })
      : undefined
    return {
      verdict: found?.verdict,
      status: found ? STATUS[found.verdict] : PaymentSessionStatus.PENDING,
      data: sessionData(attempt, found?.payment),
    }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const { status, data } = await this.look(input.data)
    return { status, data }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const { status, data } = await this.look(input.data)
    return { status, data }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data: (await this.look(input.data)).data }
  }

  /** Razorpay captures by itself. This only checks that it did. */
  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const { verdict, data } = await this.look(input.data)
    if (verdict !== "paid") throw refuse("Razorpay hasn't captured this payment.")
    return { data }
  }

  /**
   * Closed on purpose: money goes back only through src/refunds, which has the approval, the one key and the limit (ADR 0035). Medusa's own
   * refund button knows none of these.
   */
  async refundPayment(_input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    throw refuse("Refunds go through the shop's own list of refunds.")
  }

  /** Medusa cancels when one of its own steps fails. The customer's money stays where it is (ADR 0024, 3.3). */
  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    return { data: input.data }
  }

  /** Called for every session that Medusa replaces. Nothing to do at Razorpay: an unpaid order costs nothing. */
  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data }
  }

  /** Webhooks come to our own route /hooks/razorpay (ADR 0026). Medusa's own is closed. */
  async getWebhookActionAndData(): Promise<WebhookActionResult> {
    return { action: PaymentActions.NOT_SUPPORTED }
  }
}

export default RazorpayProvider
