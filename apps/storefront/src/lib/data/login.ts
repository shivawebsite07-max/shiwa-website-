"use server"

// Logging in with a code (AC-01, CO-02). The server decides everything; this only passes the form on and keeps the
// token in an HttpOnly cookie, where no script on the page can read it.
import { sdk } from "@lib/config"
import { revalidateTag } from "next/cache"

import { messageOf, visitorHeaders } from "@lib/util/backend-call"
import { getCacheTag, getCartId, setAuthToken, setCartId } from "./cookies"

export type LoginMethods = { email: boolean; whatsapp: boolean }
export type LoginState = {
  step: "contact" | "code"
  contact: string
  requestId: string
  validMinutes: number
  error: string | null
}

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
  const again = (error: string): LoginState => ({
    step: "contact",
    contact,
    requestId: "",
    validMinutes: 0,
    error,
  })
  if (!turnstile_token) return again("Please wait for the check above the button, then try again.")
  try {
    const { request_id, valid_minutes } = await sdk.client.fetch<{
      request_id: string
      valid_minutes: number
    }>("/store/auth/otp/request", {
      method: "POST",
      headers: await visitorHeaders(),
      body: { ...receiver(contact), turnstile_token },
    })
    return {
      step: "code",
      contact,
      requestId: request_id,
      validMinutes: valid_minutes,
      error: null,
    }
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
