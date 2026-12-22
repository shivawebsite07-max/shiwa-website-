import { EmailSender, smtpConfig } from "../email"
import type { Env } from "../env"
import { testInbox, whatsAppProvider } from "./config"
import { ConsoleSender } from "./console-sender"
import type { WhatsAppSender } from "./types"

/** The WhatsApp sender chosen by WHATSAPP_PROVIDER, or null when WhatsApp is off. */
export function whatsAppSender(env: Env): WhatsAppSender | null {
  if (whatsAppProvider(env) === "off") return null
  const { host, port } = testInbox(env)
  return new ConsoleSender(
    new EmailSender(smtpConfig({ SMTP_HOST: host, SMTP_PORT: String(port) })),
  )
}

export type { TemplateComponents, WhatsAppResult, WhatsAppSender } from "./types"
