/**
 * Messages to customers go through the queue (Task 4.1, rule 9): queueMessage() notes the message and returns at
 * once, the subscriber message-send calls deliverMessage(). Design: docs/adr/0013.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { keyedHash } from "../auth/keyed-hash"
import { maskEmail } from "../lib/email"
import { requireEnv } from "../lib/env"
import { alertOwner } from "../lib/owner-alerts"
import { maskPhone } from "../lib/phone"
import { seal, unseal } from "../lib/seal"
import { SendError } from "../lib/send-error"
import { MESSAGES_MODULE } from "../modules/messages"
import type MessagesModuleService from "../modules/messages/service"
import type { Channel, ClaimedMessage, MessageStatus } from "../modules/messages/service"
import { channelsFrom, type Channels } from "./channels"
import { TEMPLATES, type TemplateName, type TemplateParams } from "./templates"

export const SEND_EVENT = "message.send"
export const MAX_ATTEMPTS = 3

const RECEIVERS = { email: z.email().max(254), whatsapp: z.string().regex(/^\+91[6-9]\d{9}$/) }
/** No phone number may hide in a key, because keys are saved as they are. */
const KEY = /^(?!.*\d{10})[A-Za-z0-9_.:-]{8,200}$/

export type Message<Name extends TemplateName> = {
  /** What happened, e.g. auth.login_code */
  event: string
  channel: Channel
  /** An email address, or +91 and 10 digits */
  to: string
  template: Name
  params: TemplateParams<Name>
  /** When it is about one order */
  orderId?: string
  /** Calling again with the same key never sends a second message. */
  idempotencyKey: string
  /** Not sent after this moment */
  expiresAt?: Date
}

const messagesOf = (container: MedusaContainer): MessagesModuleService =>
  container.resolve(MESSAGES_MODULE)
const cookieSecret = () => requireEnv(process.env, "COOKIE_SECRET")

/** Finds the messages to one phone number or email without keeping either. */
export const messageReceiverHash = (to: string): string =>
  keyedHash("message-receiver", to.trim().toLowerCase())

export async function queueMessage<Name extends TemplateName>(
  container: MedusaContainer,
  message: Message<Name>,
): Promise<{ id: string; status: MessageStatus }> {
  const { event, channel, to, template, params, orderId, idempotencyKey, expiresAt } = message
  // The reason names no value, because errors are logged
  const wrong = (what: string) =>
    new MedusaError(MedusaError.Types.INVALID_DATA, `This message has a wrong ${what}`)
  if (!RECEIVERS[channel].safeParse(to).success) throw wrong("receiver")
  if (!TEMPLATES[template].params.safeParse(params).success) throw wrong("content")
  if (!KEY.test(idempotencyKey)) throw wrong("idempotency key")

  const { id, status } = await messagesOf(container).addMessage({
    event,
    channel,
    template,
    language: "en",
    to_masked: channel === "email" ? maskEmail(to) : maskPhone(to),
    receiver_hash: messageReceiverHash(to),
    order_id: orderId ?? null,
    idempotency_key: idempotencyKey,
    expires_at: expiresAt ?? null,
  })
  // A message that is still "queued" may have missed the queue the first time. Twice in the queue is harmless.
  if (status === "queued") {
    await container.resolve(Modules.EVENT_BUS).emit(
      { name: SEND_EVENT, data: { id, sealed: seal({ to, params }, id, cookieSecret()) } },
      // Before imports and reindexing. A failed one leaves nothing behind in Redis; the log keeps it.
      { priority: 10, attempts: MAX_ATTEMPTS, removeOnFail: true },
    )
  }
  return { id, status }
}

const contentSchema = z.object({ to: z.string(), params: z.unknown() })

/** Sends one queued message. Throws only when the queue should try it again. */
export async function deliverMessage(
  container: MedusaContainer,
  { id, sealed }: { id: string; sealed: string },
  channels: () => Channels = () => channelsFrom(process.env),
): Promise<void> {
  const messages = messagesOf(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const claimed = await messages.claimMessage(id)
  if (!claimed) return
  const about = `Message ${id} (${claimed.template}, ${claimed.channel}) to ${claimed.to_masked}`

  let sent
  try {
    if (claimed.expired) return await giveUp(container, claimed, "failed", "expired")
    let content
    try {
      content = contentSchema.parse(unseal(sealed, id, cookieSecret()))
    } catch {
      return await giveUp(container, claimed, "failed", "unreadable")
    }
    sent = await channels()[claimed.channel]({
      to: content.to,
      params: content.params,
      template: claimed.template as TemplateName,
      language: claimed.language,
      idempotencyKey: claimed.idempotency_key,
    })
  } catch (error) {
    // Anything unexpected may have happened after the message left, so it counts as unknown
    const problem = error instanceof SendError ? error : new SendError("unknown")
    if (!problem.canRetry || claimed.attempts >= MAX_ATTEMPTS) {
      const status = problem.failure === "unknown" ? "unknown" : "failed"
      return giveUp(container, claimed, status, problem.failure)
    }
    await messages.markNotSent(id, "retrying", problem.failure)
    throw new Error(`${about}: try ${claimed.attempts} failed (${problem.failure})`)
  }
  await messages.markSent(id, sent.provider, sent.messageId)
  logger.info(`${about}: sent (${sent.provider})`)
}

async function giveUp(
  container: MedusaContainer,
  { id, template, channel, to_masked }: ClaimedMessage,
  status: "failed" | "unknown",
  reason: string,
): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  await messagesOf(container).markNotSent(id, status, reason)
  logger.warn(`Message ${id} (${template}, ${channel}) to ${to_masked}: not sent (${reason})`)
  // A mistyped address is the customer's to correct
  if (reason === "invalid_recipient") return
  await alertOwner(logger, {
    severity: "warning",
    key: `message:${channel}:${reason}`,
    title: `A ${channel === "email" ? "email" : "WhatsApp"} message was not sent`,
    details: `Type: ${template}. Reason: ${reason}. Message id: ${id}.`,
  })
}
