"use server"

import { sdk } from "@lib/config"
import { messageOf, visitorHeaders } from "@lib/util/backend-call"
import { FetchError } from "@medusajs/js-sdk"
import { revalidateTag } from "next/cache"
import {
  getAuthHeaders,
  getCacheTag,
  getCartId,
  getPayingCart,
  removeCartId,
  setCartId,
  setOrderPass,
  setPayingCart,
} from "./cookies"

/**
 * Paying (ADR 0024, 0027, 0028 and 0030). The browser never names a cart: it is in a cookie that scripts can't read. What it says about a
 * payment is only a hint; the backend checks the signature and asks Razorpay.
 */
export type PayMethod = "online" | "cod"

/** What Razorpay's window needs, from the backend */
export type RazorpayStart = {
  key_id: string
  order_id: string
  amount_paise: number
  currency: "INR"
  timeout_seconds: number
  hidden_methods: string[]
}
export type StartedPayment = {
  method: PayMethod
  held_until: string
  razorpay: RazorpayStart | null
  /** The order of a cash customer, or of one whose store credit pays for everything. Null: it is still being made, so ask `getPaymentState()` */
  order: { id: string; number: string } | null
}
export type PaymentState = {
  state: "none" | "open" | "expired" | "checking" | "confirmed" | "money_back"
  held_until?: string
  order?: { id: string; number: string }
  next_cart_id?: string | null
}
/** `type` is the backend's word for the reason: total_changed, sold_out, try_again, ... */
export type Problem = { type: string; message: string }
type Answer<T> = ({ problem: null } & T) | { problem: Problem }

const NO_CART: Problem = { type: "no_cart", message: "Your cart is empty. Add a piece first." }

async function call<T>(cartId: string, path: string, init: { headers?: object; body?: object }) {
  return sdk.client.fetch<T>(`/store/carts/${encodeURIComponent(cartId)}/${path}`, {
    method: init.body ? "POST" : "GET",
    ...(init.body ? { body: init.body } : {}),
    headers: { ...(await getAuthHeaders()), ...(await visitorHeaders()), ...init.headers },
    cache: "no-store",
  })
}
const problemOf = (error: unknown): Problem => ({
  type: (error instanceof FetchError && error.type) || "error",
  message: messageOf(error),
})

/** `version`: of the total that the customer has in front of them. The backend refuses when it has changed. */
export async function startPayment(
  method: PayMethod,
  version: string,
): Promise<Answer<{ payment: StartedPayment }>> {
  const cartId = await getCartId()
  if (!cartId) return { problem: NO_CART }
  try {
    const { payment } = await call<{ payment: StartedPayment }>(cartId, "pay", {
      headers: { "x-total-version": version },
      body: { method },
    })
    await setPayingCart(cartId)
    return { problem: null, payment }
  } catch (error) {
    return { problem: problemOf(error) }
  }
}

/** The three fields that Razorpay's window gives to its `handler` */
export async function reportPayment(fields: {
  razorpay_payment_id: string
  razorpay_order_id: string
  razorpay_signature: string
}): Promise<Answer<{ payment: PaymentState }>> {
  const cartId = await getPayingCart()
  if (!cartId) return { problem: NO_CART }
  const { razorpay_payment_id, razorpay_order_id, razorpay_signature } = fields
  try {
    const { payment } = await call<{ payment: PaymentState }>(cartId, "payment-callback", {
      body: { razorpay_payment_id, razorpay_order_id, razorpay_signature },
    })
    return { problem: null, payment }
  } catch (error) {
    return { problem: problemOf(error) }
  }
}

export async function getPaymentState(): Promise<Answer<{ payment: PaymentState }>> {
  const cartId = await getPayingCart()
  if (!cartId) return { problem: NO_CART }
  try {
    return {
      problem: null,
      ...(await call<{ payment: PaymentState }>(cartId, "payment-status", {})),
    }
  } catch (error) {
    return { problem: problemOf(error) }
  }
}

/** After "confirmed": the guest gets the pass for the order's page, and the bought cart is forgotten. Safe to repeat. */
export async function finishPayment(): Promise<Answer<{ order_id: string }>> {
  const paid = await getPayingCart()
  if (!paid) return { problem: NO_CART }
  try {
    const [{ order_id, token }, { payment }] = await Promise.all([
      call<{ order_id: string; token: string }>(paid, "order-access", { body: {} }),
      call<{ payment: PaymentState }>(paid, "payment-status", {}),
    ])
    await setOrderPass(token)
    // Not when the customer has begun another cart in the meantime
    if ((await getCartId()) === paid) {
      if (payment.next_cart_id) await setCartId(payment.next_cart_id)
      else await removeCartId()
      for (const name of ["carts", "fulfillment"]) {
        const tag = await getCacheTag(name)
        if (tag) revalidateTag(tag, { expire: 0 })
      }
    }
    return { problem: null, order_id }
  } catch (error) {
    return { problem: problemOf(error) }
  }
}
