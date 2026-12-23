import { model } from "@medusajs/framework/utils"

/** One row per device a customer is logged in on. A token works only while its row is open (Task 4.2, ADR 0014). */
const CustomerSession = model.define(
  { name: "customerSession", tableName: "customer_session" },
  {
    id: model.id({ prefix: "cses" }).primaryKey(),
    customer_id: model.text().index(),
    expires_at: model.dateTime(),
    ended_at: model.dateTime().nullable(),
  },
)

export default CustomerSession
