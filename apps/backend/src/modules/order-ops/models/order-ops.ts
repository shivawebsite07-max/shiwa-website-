import { model } from "@medusajs/framework/utils"

import { ACTORS, STATUSES } from "../../../orders/moves"

/**
 * Our own status of an order (Task 6.5; PRD §10; ADR 0024, section 5; ADR 0028). Medusa's statuses follow it and never lead. The rules are
 * in the migration: only the listed moves, no packing before a check is done, and each change writes its own history.
 */
export const OrderOps = model.define(
  { name: "orderOps", tableName: "order_ops" },
  {
    id: model.id({ prefix: "ops" }).primaryKey(),
    /** Chosen when the customer taps Pay. Until the order counts, Medusa has no visible order with it */
    order_id: model.text(),
    cart_id: model.text(),
    hold_id: model.text().nullable(),
    /** What was paid for, or ordered with cash: the amounts of this order are its snapshot */
    attempt_id: model.text().nullable(),
    payment_method: model.enum(["online", "cod"]),
    status: model.enum([...STATUSES]),
    /** Where an order on hold goes back to */
    held_from: model.text().nullable(),
    /** Why somebody must look at it before packing (AD-17). Empty: nothing to check */
    review_reasons: model.json(),
    review_cleared_at: model.dateTime().nullable(),
    review_cleared_by: model.text().nullable(),
    /** When it became an order */
    placed_at: model.dateTime().nullable(),
    /** Since when a cash order is on the list of customers to call (OP-05) */
    call_due_at: model.dateTime().nullable(),
    /** Who made the last change, and why. The database copies them into the history */
    actor_type: model.enum([...ACTORS]),
    actor_id: model.text().nullable(),
    reason: model.text().nullable(),
  },
)

/** One change of a status. Written by the database itself, and never changed. */
export const OrderOpsHistory = model.define(
  { name: "orderOpsHistory", tableName: "order_ops_history" },
  {
    id: model.id({ prefix: "opsh" }).primaryKey(),
    order_id: model.text(),
    from_status: model.text().nullable(),
    to_status: model.text(),
    actor_type: model.text(),
    actor_id: model.text().nullable(),
    reason: model.text().nullable(),
  },
)
