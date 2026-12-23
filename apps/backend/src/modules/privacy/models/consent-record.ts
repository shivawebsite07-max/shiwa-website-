import { model } from "@medusajs/framework/utils"

export const CONSENT_PURPOSES = [
  "marketing_whatsapp",
  "marketing_email",
  "analytics_cookies",
  "ads_cookies",
] as const
export const CONSENT_SOURCES = [
  "checkout",
  "account",
  "banner",
  "signup_form",
  /** The link in our email, for people without an account: agreeing after the checkout box, or stopping */
  "email_link",
  /** Withdrawn by us, because the customer had their data deleted */
  "deletion",
] as const

/**
 * Every choice a customer or browser made (PRD §18 "Consent record"). The newest row per purpose counts. Rows are only
 * added; a database trigger lets go of them only while that customer's data is being deleted.
 */
const ConsentRecord = model.define(
  { name: "consentRecord", tableName: "consent_record" },
  {
    id: model.id({ prefix: "cons" }).primaryKey(),
    /** Counts up, so the newest row is certain */
    position: model.autoincrement(),
    /** Exactly one of these two */
    customer_id: model.text().nullable(),
    anonymous_id: model.text().nullable(),
    purpose: model.enum([...CONSENT_PURPOSES]),
    action: model.enum(["given", "withdrawn"]),
    source: model.enum([...CONSENT_SOURCES]),
    /** Which privacy notice was shown (src/privacy/notice.ts) */
    notice_version: model.text(),
    /** Keyed hashes, never the address or browser itself */
    ip_hash: model.text().nullable(),
    user_agent_hash: model.text().nullable(),
  },
)

export default ConsentRecord
