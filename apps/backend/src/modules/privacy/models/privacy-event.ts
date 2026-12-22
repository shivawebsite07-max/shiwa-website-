import { model } from "@medusajs/framework/utils"

export const PRIVACY_EVENTS = [
  "data_exported",
  "deletion_requested",
  "deletion_refused",
  "deletion_done",
  "deletion_failed",
  "retention_run",
] as const

/**
 * What was done with personal data, and when (PRD §20). Holds ids and counts, never a name, phone or email. Rows are
 * never changed or deleted (a database trigger).
 */
const PrivacyEvent = model.define(
  { name: "privacyEvent", tableName: "privacy_event" },
  {
    id: model.id({ prefix: "prev" }).primaryKey(),
    position: model.autoincrement(),
    event: model.enum([...PRIVACY_EVENTS]),
    actor: model.enum(["customer", "system"]),
    customer_id: model.text().nullable(),
    details: model.json(),
  },
)

export default PrivacyEvent
