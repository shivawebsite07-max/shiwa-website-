import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import MessageLog, { type CHANNELS, type MESSAGE_STATUSES } from "./models/message-log"

type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }
export type Channel = (typeof CHANNELS)[number]
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]

export type NewMessage = {
  event: string
  channel: Channel
  template: string
  language: string
  to_masked: string
  idempotency_key: string
  expires_at: Date | null
}

export type ClaimedMessage = {
  id: string
  event: string
  channel: Channel
  template: string
  language: string
  to_masked: string
  idempotency_key: string
  attempts: number
  expired: boolean
}

/** Each step is one SQL statement, so two workers on the same message can't both send it. */
class MessagesModuleService extends MedusaService({ MessageLog }) {
  /** Notes a message before it goes into the queue. The same key gives the first message back. */
  @InjectTransactionManager()
  async addMessage(
    message: NewMessage,
    @MedusaContext() context: Context = {},
  ): Promise<{ id: string; status: MessageStatus; isNew: boolean }> {
    const sql = context.transactionManager as unknown as SqlManager
    const [added] = await sql.execute<{ id: string }[]>(
      `insert into message_log
         (id, event, channel, template, language, to_masked, idempotency_key, expires_at)
       values (?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (idempotency_key) where deleted_at is null do nothing returning id`,
      [
        generateEntityId(undefined, "msglog"),
        message.event,
        message.channel,
        message.template,
        message.language,
        message.to_masked,
        message.idempotency_key,
        message.expires_at,
      ],
    )
    if (added) return { id: added.id, status: "queued", isNew: true }
    const [first] = await sql.execute<{ id: string; status: MessageStatus }[]>(
      "select id, status from message_log where idempotency_key = ? and deleted_at is null",
      [message.idempotency_key],
    )
    if (!first) throw new Error("The message log lost a message while it was being queued")
    return { ...first, isNew: false }
  }

  /** Takes a waiting message for sending. Null when it was sent, given up or is being sent right now. */
  @InjectTransactionManager()
  async claimMessage(
    id: string,
    @MedusaContext() context: Context = {},
  ): Promise<ClaimedMessage | null> {
    const sql = context.transactionManager as unknown as SqlManager
    const [row] = await sql.execute<ClaimedMessage[]>(
      `update message_log set status = 'sending', attempts = attempts + 1, updated_at = now()
       where id = ? and status in ('queued', 'retrying') and deleted_at is null
       returning id, event, channel, template, language, to_masked, idempotency_key, attempts,
         coalesce(expires_at <= now(), false) as expired`,
      [id],
    )
    return row ?? null
  }

  @InjectTransactionManager()
  async markSent(
    id: string,
    provider: string,
    providerMessageId: string,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    const sql = context.transactionManager as unknown as SqlManager
    // Also from "unknown": a very slow send may finish after the check gave up on it
    await sql.execute(
      `update message_log set status = 'sent', error = null, provider = ?, provider_message_id = ?,
         sent_at = now(), updated_at = now() where id = ? and status in ('sending', 'unknown')`,
      [provider, providerMessageId, id],
    )
  }

  @InjectTransactionManager()
  async markNotSent(
    id: string,
    status: "retrying" | "failed" | "unknown",
    error: string,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    const sql = context.transactionManager as unknown as SqlManager
    await sql.execute(
      `update message_log set status = ?, error = ?, updated_at = now()
       where id = ? and status = 'sending'`,
      [status, error, id],
    )
  }

  /**
   * Closes messages that a crash or a full queue left behind: "sending" for 10 minutes means nobody knows whether it
   * went out; a waiting one is given up when it ran out, or after a day. Returns how many.
   */
  @InjectTransactionManager()
  async closeStuckMessages(@MedusaContext() context: Context = {}): Promise<number> {
    const sql = context.transactionManager as unknown as SqlManager
    const rows = await sql.execute<unknown[]>(
      `update message_log set
         status = case when status = 'sending' then 'unknown' else 'failed' end,
         error = case when status = 'sending' then 'interrupted'
           when expires_at <= now() then 'expired' else 'lost' end,
         updated_at = now()
       where deleted_at is null and (
         (status = 'sending' and updated_at < now() - interval '10 minutes')
         or (status in ('queued', 'retrying') and (
           expires_at < now() - interval '10 minutes' or updated_at < now() - interval '1 day')))
       returning id`,
    )
    return rows.length
  }
}

export default MessagesModuleService
