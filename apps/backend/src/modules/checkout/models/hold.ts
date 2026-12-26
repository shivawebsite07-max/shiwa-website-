import { model } from "@medusajs/framework/utils"

/**
 * The pieces set aside for one future order while its customer pays (Task 6.4; ADR 0024, 1.1, and 0027). The rules are in the
 * migration: one unfinished hold per cart, the allowed moves of the status, and rows that can't be deleted.
 */
export const CheckoutHold = model.define(
  { name: "checkoutHold", tableName: "checkout_hold" },
  {
    id: model.id({ prefix: "hold" }).primaryKey(),
    cart_id: model.text(),
    /** Chosen before the order exists, so that nothing has to be converted when it is paid */
    order_id: model.text(),
    status: model
      .enum(["opening", "active", "confirming", "converted", "expired", "closed"])
      .default("opening"),
    customer_id: model.text().nullable(),
    /** Keyed hashes, only to limit how many holds one person opens */
    phone_hash: model.text().nullable(),
    network_hash: model.text().nullable(),
    expires_at: model.dateTime(),
    /** Since when the same person has had these pieces without paying, also in holds before this one (ADR 0033) */
    held_since: model.dateTime().nullable(),
    /** When the pieces of an ended hold were given back. Empty on an ended hold: still to be done */
    released_at: model.dateTime().nullable(),
    /** The clean-up job leaves the hold alone until then */
    check_at: model.dateTime().nullable(),
    /** Made for a payment that arrived after this older hold had closed (ADR 0024, 3.4) */
    revives_hold_id: model.text().nullable(),
    /** When it was decided whether to remind the customer to pay (CO-10) */
    reminder_at: model.dateTime().nullable(),
    /** When the customer was told about the order. Empty on a converted hold: still to be done */
    announced_at: model.dateTime().nullable(),
    /** Pieces that were put into the cart during the payment are in this new one */
    next_cart_id: model.text().nullable(),
  },
)

/** One line of the future order. A piece whose stock isn't counted has no inventory item. */
export const CheckoutHoldLine = model.define(
  { name: "checkoutHoldLine", tableName: "checkout_hold_line" },
  {
    id: model.id({ prefix: "hline" }).primaryKey(),
    hold_id: model.text(),
    /** The id that the line of the order will have. Medusa's reservation carries it from the start */
    order_line_id: model.text(),
    variant_id: model.text(),
    inventory_item_id: model.text().nullable(),
    location_id: model.text().nullable(),
    quantity: model.number(),
    /** Made to order: may be promised without stock */
    backorder: model.boolean(),
  },
)
