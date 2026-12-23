import { EnvError, requireEnv, type Env } from "../lib/env"
import { appEnv } from "../lib/live-key-guard"
import { storefrontUrl } from "../lib/storefront-url"
import { isTestSecret } from "../lib/turnstile"

/** Refuses to start the live shop when login codes would not be protected (Task 4.2). */
export function assertLoginSettings(env: Env): void {
  storefrontUrl(env)
  if (appEnv(env) !== "production") return
  if (isTestSecret(requireEnv(env, "TURNSTILE_SECRET_KEY"))) {
    throw new EnvError(
      "TURNSTILE_SECRET_KEY is Cloudflare's public test key, which lets every robot through. The live shop needs its own key (infra/cloudflare/README-2A.md part 3).",
    )
  }
  if (!env.TRUSTED_IP_HEADER?.trim()) {
    throw new EnvError(
      "TRUSTED_IP_HEADER is not set, so all visitors would look like one and login codes would stop after a few. See .env.example.",
    )
  }
}
