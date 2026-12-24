/** Razorpay's keys (Task 6.2, ADR 0025). Test or live is decided by the keys in .env, never by code. */
import { EnvError, type Env } from "../env"
import { appEnv, type AppEnv } from "../live-key-guard"

export type RazorpayConfig = { keyId: string; keySecret: string; environment: AppEnv }

const KEY_ID = /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/
/** Words in the examples of .env.example and in the placeholder of the cloud environment */
const NOT_A_SECRET = /fake|example|placeholder|proxy|change-me/i

/** Null when both are empty: the shop runs, but nobody can pay online. Throws on half or wrong settings. */
export function razorpayConfig(env: Env): RazorpayConfig | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim()
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim()
  if (!keyId && !keySecret) return null
  if (!keyId || !keySecret) {
    throw new EnvError(
      "Set both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET, or neither. See .env.example.",
    )
  }
  if (!KEY_ID.test(keyId)) {
    throw new EnvError("RAZORPAY_KEY_ID must start with rzp_test_ (or rzp_live_ on the live shop).")
  }
  if (/[\s:]/.test(keySecret) || keySecret.startsWith("rzp_")) {
    throw new EnvError("RAZORPAY_KEY_SECRET doesn't look like a secret. Was the key id pasted?")
  }
  return { keyId, keySecret, environment: appEnv(env) }
}

/**
 * Refuses to start with half or wrong keys, and the live shop without live ones. Live keys anywhere else are stopped by
 * assertNoLiveKeys().
 */
export function assertPaymentSettings(env: Env): void {
  const config = razorpayConfig(env)
  if (appEnv(env) !== "production") return
  if (!config?.keyId.startsWith("rzp_live_") || NOT_A_SECRET.test(config.keySecret)) {
    throw new EnvError(
      "The live shop needs Razorpay's live keys (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET). See .env.example.",
    )
  }
}
