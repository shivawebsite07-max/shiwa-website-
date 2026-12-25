import { model } from "@medusajs/framework/utils"

/** Why an order was cancelled, and whether everything that follows is done (Task 6.8; OP-04, OP-05, T14; ADR 0030). One per order. */
export const OrderCancellation = model.define(
  { name: "orderCancellation", tableName: "order_cancellation" },
  {
    id: model.id({ prefix: "ocan" }).primaryKey(),
    order_id: model.text(),
    code: model.enum(["by_customer", "not_confirmed", "by_shop"]),
    /** What the customer chose, or a few words of the staff. Never who the customer is */
    note: model.text().nullable(),
    /** The pieces are free again, Medusa's order is closed, and the customer has been told */
    finished_at: model.dateTime().nullable(),
  },
)
