import { isLocalMailHost, smtpConfig } from "../email"
import { EnvError, optionalEnv, type Env } from "../env"
import { appEnv } from "../live-key-guard"

/**
 * console = messages go to the test inbox (Mailpit) on this computer. off = no WhatsApp at all.
 * TODO(Task 10.1): "meta", the real WhatsApp Cloud API (owner, 22 Dec 2026: docs/decisions.md Part 0, item 8).
 */
export type WhatsAppProvider = "console" | "off"

export function whatsAppProvider(env: Env): WhatsAppProvider {
  const live = appEnv(env) === "production"
  const value = optionalEnv(env, "WHATSAPP_PROVIDER", live ? "off" : "console")
  if (value === "meta") {
    throw new EnvError("WHATSAPP_PROVIDER=meta is not built yet (Phase 10). Use console or off.")
  }
  if (value !== "console" && value !== "off") {
    throw new EnvError(`WHATSAPP_PROVIDER must be "console" or "off" (got "${value}").`)
  }
  if (live && value === "console") {
    throw new EnvError(
      "WHATSAPP_PROVIDER=console puts login codes in a test inbox, so the live shop refuses it. Use off.",
    )
  }
  return value
}

/** The test inbox. Its own setting, so WhatsApp test messages stay here even when SMTP_HOST is Gmail. */
export function testInbox(env: Env): { host: string; port: number } {
  const host = optionalEnv(env, "TEST_INBOX_HOST", "localhost").toLowerCase()
  const portText = optionalEnv(env, "TEST_INBOX_PORT", "1025")
  const port = Number(portText)
  if (!isLocalMailHost(host)) {
    throw new EnvError(`TEST_INBOX_HOST must be on this computer (localhost or mailpit).`)
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new EnvError(`TEST_INBOX_PORT must be a port number (got "${portText}").`)
  }
  return { host, port }
}

/** Runs before the backend starts: wrong message settings stop it, and the live shop never uses a test inbox. */
export function assertMessageSettings(env: Env): void {
  const email = smtpConfig(env)
  if (whatsAppProvider(env) === "console") testInbox(env)
  if (appEnv(env) === "production" && isLocalMailHost(email.host)) {
    throw new EnvError(
      "SMTP_HOST is the test inbox, so customers would never get their emails and login codes. " +
        "The live shop needs a real email account (infra/email/README.md).",
    )
  }
}
