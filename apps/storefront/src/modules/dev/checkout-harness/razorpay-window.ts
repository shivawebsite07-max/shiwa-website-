import type { RazorpayStart } from "@lib/data/payment"

/**
 * Razorpay's own window (checkout.js, "standard checkout"). Options and answers as in its documentation, read on 24 Dec 2026:
 * https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps
 */
export const CHECKOUT_JS = "https://checkout.razorpay.com/v1/checkout.js"

export type WindowAnswer = {
  razorpay_payment_id: string
  razorpay_order_id: string
  razorpay_signature: string
}
type FailedAnswer = {
  error: { code?: string; description?: string; reason?: string; step?: string }
}
type RazorpayWindow = {
  open(): void
  on(event: "payment.failed", listener: (answer: FailedAnswer) => void): void
}
declare global {
  interface Window {
    Razorpay?: new (options: object) => RazorpayWindow
  }
}

export function openRazorpay(
  start: RazorpayStart,
  buyer: { name: string; email: string; phone: string },
  on: {
    paid: (answer: WindowAnswer) => void
    failed: (text: string) => void
    closed: () => void
  },
  { noTimeLimit = false } = {},
): boolean {
  if (!window.Razorpay) return false
  const razorpay = new window.Razorpay({
    key: start.key_id,
    order_id: start.order_id,
    amount: start.amount_paise,
    currency: start.currency,
    name: "Shiva Jewel (test)",
    prefill: { name: buyer.name, email: buyer.email, contact: buyer.phone },
    ...(noTimeLimit ? {} : { timeout: start.timeout_seconds }),
    ...(start.hidden_methods.length > 0
      ? {
          config: {
            display: {
              hide: start.hidden_methods.map((method) => ({ method })),
              preferences: { show_default_blocks: true },
            },
          },
        }
      : {}),
    handler: on.paid,
    modal: { ondismiss: on.closed },
  })
  razorpay.on("payment.failed", ({ error }) =>
    on.failed([error.reason, error.description].filter(Boolean).join(": ") || "no reason given"),
  )
  razorpay.open()
  return true
}
