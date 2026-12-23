import { EmailSender, smtpConfig } from "../lib/email"
import type { Env } from "../lib/env"
import { SendError } from "../lib/send-error"
import { smtpSendError } from "../lib/smtp-errors"
import { whatsAppSender, type WhatsAppSender } from "../lib/whatsapp"
import type { Channel } from "../modules/messages/service"
import { templateOf, type TemplateName } from "./templates"

export type Outgoing = {
  to: string
  template: TemplateName
  language: string
  params: unknown
  idempotencyKey: string
}
export type Delivered = { provider: string; messageId: string }

/** Sends one message, or throws SendError. */
export type SendOn = (message: Outgoing) => Promise<Delivered>
export type Channels = Record<Channel, SendOn>

export function emailChannel(sender: Pick<EmailSender, "send">, provider: string): SendOn {
  return async ({ to, template, params }) => {
    const definition = templateOf(template)
    const message = { to, ...definition.email(definition.params.parse(params)) }
    const result = await sender.send(message).catch((error: unknown) => {
      throw smtpSendError(error)
    })
    if (result.accepted < 1) throw new SendError("rejected")
    return { provider, messageId: result.messageId }
  }
}

export function whatsAppChannel(sender: WhatsAppSender | null): SendOn {
  return async ({ to, template, language, params, idempotencyKey }) => {
    if (!sender) throw new SendError("not_set_up")
    const definition = templateOf(template)
    const { name, components } = definition.whatsapp(definition.params.parse(params))
    return sender.sendTemplate(to, name, language, components, idempotencyKey)
  }
}

export function channelsFrom(env: Env): Channels {
  const smtp = smtpConfig(env)
  return {
    email: emailChannel(new EmailSender(smtp), smtp.auth ? "smtp" : "test-inbox"),
    whatsapp: whatsAppChannel(whatsAppSender(env)),
  }
}
