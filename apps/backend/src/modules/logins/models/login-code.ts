import { model } from "@medusajs/framework/utils"

/** What a code may be used for. A code for one purpose never works for another. */
export const CODE_PURPOSES = [
  "login",
  /** To the customer's present email or phone, before another one is accepted */
  "confirm_change",
  "add_contact",
  "order_details",
  "delete_account",
  /** Not a code: a link that confirms the marketing box. It is counted here, so it has the same limits. */
  "confirm_marketing",
] as const

/**
 * One row per code that was asked for: the limits count these rows (PRD §12). Holds only keyed hashes, never the
 * code, the phone number, the email or the internet address. Deleted after 2 days.
 */
const LoginCode = model.define(
  { name: "loginCode", tableName: "login_code" },
  {
    id: model.id({ prefix: "code" }).primaryKey(),
    purpose: model.enum([...CODE_PURPOSES]),
    channel: model.enum(["email", "whatsapp"]),
    receiver_hash: model.text(),
    ip_hash: model.text(),
    code_hash: model.text(),
    attempts: model.number().default(0),
    expires_at: model.dateTime(),
    used_at: model.dateTime().nullable(),
  },
)

export default LoginCode
