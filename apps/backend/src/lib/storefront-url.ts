import { appEnv } from "./live-key-guard"
import { EnvError, requireEnv, type Env } from "./env"

/** The shop's own address, for links in messages. Without a slash at the end. */
export function storefrontUrl(env: Env): string {
  const live = appEnv(env) === "production"
  const value = live ? requireEnv(env, "STOREFRONT_URL") : env.STOREFRONT_URL?.trim()
  const url = (value || "http://localhost:8000").replace(/\/+$/, "")
  if (!/^https?:\/\/[\w.-]+(:\d+)?$/.test(url) || (live && !url.startsWith("https://"))) {
    throw new EnvError("STOREFRONT_URL must be the shop's address, like https://shop.example.com")
  }
  return url
}
