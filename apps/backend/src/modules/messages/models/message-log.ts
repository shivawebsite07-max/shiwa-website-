import { model } from "@medusajs/framework/utils"

export const CHANNELS = ["email", "whatsapp"] as const
export const MESSAGE_STATUSES = [
  "queued",
  "sending",
  "retrying",
  "sent",
  "failed",
  "unknown",
] as const

/**
 * One row per message to a customer (PRD §18 "Message log"). Never holds the text, a code or the full phone number
 * or email. Rows with status failed or unknown are the list of failed messages (rule 9).
 */
const MessageLog = model.define(
  { name: "messageLog", tableName: "message_log" },
  {
    id: model.id({ prefix: "msglog" }).primaryKey(),
    /** What happened in the shop, e.g. auth.login_code */
    event: model.text(),
    channel: model.enum([...CHANNELS]),
    template: model.text(),
    language: model.text(),
    /** "erased" after the customer's data was deleted */
    to_masked: model.text(),
    /** Keyed hash of the phone number or email: finds a customer's messages when they ask for deletion or a copy */
    receiver_hash: model.text().index().nullable(),
    /** The order it is about, so that order's messages are found when its buyer is erased */
    order_id: model.text().index().nullable(),
    /** The same key never sends a second message. */
    idempotency_key: model.text().unique(),
    status: model
      .enum([...MESSAGE_STATUSES])
      .default("queued")
      .index(),
    /** A short word such as invalid_recipient, never the server's own text */
    error: model.text().nullable(),
    attempts: model.number().default(0),
    provider: model.text().nullable(),
    provider_message_id: model.text().nullable(),
    /** Not sent after this moment, e.g. when a login code has run out */
    expires_at: model.dateTime().nullable(),
    sent_at: model.dateTime().nullable(),
  },
)

export default MessageLog
