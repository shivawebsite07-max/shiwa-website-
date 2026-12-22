"use server"

// Logging in with a code (AC-01, CO-02). The server decides everything; this only passes the form on and keeps the
// token in an HttpOnly cookie, where no script on the page can read it.
import { sdk } from "@lib/config"
import { FetchError } from "@medusajs/js-sdk"
import { revalidateTag } from "next/cache"
import { headers as requestHeaders } from "next/headers"

import { getCacheTag, getCartId, setAuthToken, setCartId } from "./cookies"

export type LoginMethods = { email: boolean; whatsapp: boolean }
export type LoginState = {
  step: "contact" | "code"
  contact: string
  requestId: string
  error: string | null
}

/** The visitor's address, for the limits on codes. The backend sees only this server's own address otherwise. */
async function visitorHeaders(): Promise<Record<string, string>> {
  const name = process.env.TRUSTED_IP_HEADER?.toLowerCase()
  const value = name ? (await requestHeaders()).get(name) : null
  return name && value ? { [name]: value } : {}
}

/** Messages of the backend are written for customers; anything else is not. */
const messageOf = (error: unknown): string =>
  error instanceof FetchError && error.status && error.status !== 500 && error.message
    ? error.message
    : "Something went wrong. Please try again."

const receiver = (contact: string) =>
  contact.includes("@") ? { email: contact } : { phone: contact }

export async function loginMethods(): Promise<LoginMethods> {
  return sdk.client
    .fetch<LoginMethods>("/store/auth/methods", { cache: "no-store" })
    .catch(() => ({ email: true, whatsapp: false }))
}

export async function requestLoginCode(
  _state: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const contact = String(formData.get("contact") ?? "").trim()
  const turnstile_token = String(formData.get("cf-turnstile-response") ?? "")
  const again = (error: string): LoginState => ({ step: "contact", contact, requestId: "", error })
  if (!turnstile_token) return again("Please wait for the check above the button, then try again.")
  try {
    const { request_id } = await sdk.client.fetch<{ request_id: string }>(
      "/store/auth/otp/request",
      {
        method: "POST",
        headers: await visitorHeaders(),
        body: { ...receiver(contact), turnstile_token },
      },
    )
    return { step: "code", contact, requestId: request_id, error: null }
  } catch (error) {
    return again(messageOf(error))
  }
}

export async function verifyLoginCode(state: LoginState, formData: FormData): Promise<LoginState> {
  const cartId = await getCartId()
  let answer: { token: string; cart_id: string | null }
  try {
    answer = await sdk.client.fetch("/store/auth/otp/verify", {
      method: "POST",
      headers: await visitorHeaders(),
      body: {
        ...receiver(String(formData.get("contact") ?? "")),
        request_id: String(formData.get("request_id") ?? ""),
        code: String(formData.get("code") ?? "").trim(),
        ...(cartId ? { cart_id: cartId } : {}),
      },
    })
  } catch (error) {
    return { ...state, error: messageOf(error) }
  }
  await setAuthToken(answer.token)
  if (answer.cart_id) await setCartId(answer.cart_id)
  for (const tag of ["customers", "carts"]) {
    revalidateTag(await getCacheTag(tag), { expire: 0 })
  }
  return { ...state, error: null }
}
