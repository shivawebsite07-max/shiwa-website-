import { model } from "@medusajs/framework/utils"

export const ERASURE_STATUSES = ["queued", "erasing", "done", "blocked", "failed"] as const

/** One "delete my account and data" (AC-05), confirmed with a code. */
const ErasureRequest = model.define(
  { name: "erasureRequest", tableName: "erasure_request" },
  {
    /** Letters only, because it is part of a message key */
    id: model.text().primaryKey(),
    customer_id: model.text(),
    /** The account, and guest customers with the same proven email. Known once the work starts. */
    customer_ids: model.json(),
    /**
     * Open guest orders with the customer's email. We can't know that the customer placed them, so they don't stop the
     * deletion; their address is erased once they are closed.
     */
    waiting_order_ids: model.json().default([] as never),
    /** blocked: an order was still open. failed: gave up for now, the nightly job tries again. */
    status: model.enum([...ERASURE_STATUSES]).default("queued"),
    attempts: model.number().default(0),
    /** Where the confirmation goes: encrypted, and removed as soon as it is on its way */
    sealed_contact: model.text().nullable(),
    finished_at: model.dateTime().nullable(),
  },
)

export default ErasureRequest
