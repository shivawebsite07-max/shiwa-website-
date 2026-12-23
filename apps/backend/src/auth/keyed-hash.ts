import { createHmac, hkdfSync } from "node:crypto"

import { requireEnv } from "../lib/env"

/**
 * A hash that nobody can repeat without the shop's secret. Each purpose has its own key, so a value made for one
 * is worth nothing for another.
 */
export function keyedHash(purpose: string, ...parts: string[]): string {
  const secret = requireEnv(process.env, "COOKIE_SECRET")
  const key = Buffer.from(hkdfSync("sha256", secret, "", `shiva-jewel/${purpose}/v1`, 32))
  return createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex")
}
