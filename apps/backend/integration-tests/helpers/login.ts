import { randomInt } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { SITEVERIFY_URL } from "../../src/lib/turnstile"
import { eventually } from "./shop"

const MAILPIT = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025/api/v1"

/** The visitor's address in tests: set per request with this header. */
export const IP_HEADER = "x-test-ip"
process.env.TRUSTED_IP_HEADER = IP_HEADER
process.env.TURNSTILE_SECRET_KEY = "fake-secret"

/** Never throws for a 4xx answer, so tests can look at it. */
export const quiet = { validateStatus: () => true }

export const newEmail = () => `priya.${randomInt(1e9).toString(36)}@example.com`
const usedPhones = new Set<string>()
/**
 * Fake numbers, each only once in a test file: the test inbox shows just the first and last two digits, so two equal
 * ones would find each other's code.
 */
export function newPhone(): string {
  const phone = `9${randomInt(10)}000000${String(randomInt(100)).padStart(2, "0")}`
  if (usedPhones.has(phone)) return newPhone()
  usedPhones.add(phone)
  return phone
}
/** Messages from before belong to other test files */
const STARTED = Date.now()
const usedIps = new Set<string>()
/** Each address only once in a test file: attempts are counted per visitor, and two equal ones would count together (GitHub, 25 Dec 2026). */
export function newIp(): string {
  const ip = `198.51.${randomInt(256)}.${randomInt(256)}`
  if (usedIps.has(ip)) return newIp()
  usedIps.add(ip)
  return ip
}

export async function publishableKey(container: MedusaContainer): Promise<string> {
  const key = await container
    .resolve(Modules.API_KEY)
    .createApiKeys({ title: "Test", type: "publishable", created_by: "test" })
  return key.token
}

/** What answers now: the real one, or the fake of before, so that several fakes can stand in front of each other */
export const fetchBefore = (): typeof fetch => {
  const now = globalThis.fetch as typeof fetch & Partial<jest.MockInstance<unknown, unknown[]>>
  return (now.getMockImplementation?.() as typeof fetch | undefined) ?? now
}

/**
 * Cloudflare's answer, faked: the token "robot" fails, "down" is a broken Cloudflare, everything else is a person.
 * All other requests go out as usual.
 */
export function fakeTurnstile(): jest.SpyInstance {
  const real = fetchBefore()
  return jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (String(input) !== SITEVERIFY_URL) return real(input, init)
    const token = (init?.body as URLSearchParams).get("response")
    if (token === "down") throw new TypeError("fetch failed")
    return Response.json(
      token === "robot"
        ? { success: false, "error-codes": ["invalid-input-response"] }
        : { success: true, "error-codes": [] },
    )
  })
}

type Mail = { ID: string; Subject: string; Created: string }

/** The newest code that the test inbox got for this email or mobile number, once `nth` codes have arrived. */
export async function codeFor({ email, phone }: { email?: string; phone?: string }, nth = 1) {
  const mobile = phone?.replace(/\D/g, "").slice(-10)
  const query = email
    ? `to:"${email}"`
    : `subject:"sj_login_otp for ${mobile?.slice(0, 2)}******${mobile?.slice(-2)}"`
  return eventually(async () => {
    const found = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(query)}`)
    const all = ((await found.json()) as { messages: Mail[] }).messages
    const messages = all.filter(
      ({ Subject, Created }) =>
        /\bcode\b|sj_login_otp/.test(Subject) && Date.parse(Created) >= STARTED,
    )
    if (messages.length < nth) throw new Error(`Only ${messages.length} of ${nth} messages arrived`)
    // As times: as text, "30Z" would come after "30.258Z"
    const newest = messages.sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created))[0] as Mail
    const { Text } = (await (await fetch(`${MAILPIT}/message/${newest.ID}`)).json()) as {
      Text: string
    }
    const code = /\b\d{6}\b/.exec(Text)?.[0]
    if (!code) throw new Error("There is no code in the message")
    return code
  })
}
