import type { Env } from "../env"
import { RazorpayClient } from "./client"
import { razorpayConfig } from "./config"

export * from "./client"
export * from "./config"
export * from "./signature"
export * from "./verdict"
export * from "./webhook"

/** The client with the keys of this copy of the shop, or null while no keys are set. */
export function razorpayFrom(env: Env): RazorpayClient | null {
  const config = razorpayConfig(env)
  return config && new RazorpayClient(config)
}
