/** Tables for COD rules and order checks (Task 5.4, docs/adr/0021). Hashes are keyed; nothing here names a person. */
import { model } from "@medusajs/framework/utils"

/** Staff blocked cash on delivery for a customer or a phone number. A lifted block stays, to show who did what. */
export const CodBlock = model.define(
  { name: "codBlock", tableName: "cod_block" },
  {
    id: model.id({ prefix: "cblk" }).primaryKey(),
    customer_id: model.text().nullable(),
    phone_hash: model.text().nullable(),
    /** Masked phone number or email */
    label: model.text(),
    reason: model.text(),
    created_by: model.text(),
    lifted_at: model.dateTime().nullable(),
    lifted_by: model.text().nullable(),
  },
)

/** A parcel paid in cash that the customer refused. */
export const CodRefusal = model.define(
  { name: "codRefusal", tableName: "cod_refusal" },
  {
    id: model.id({ prefix: "cref" }).primaryKey(),
    order_id: model.text().unique(),
    customer_id: model.text().index().nullable(),
    phone_hash: model.text().index().nullable(),
  },
)

/** From where a cart was turned into an order; kept for two days. */
export const OrderSignal = model.define(
  { name: "orderSignal", tableName: "order_signal" },
  {
    id: model.id({ prefix: "osig" }).primaryKey(),
    cart_id: model.text().unique(),
    phone_hash: model.text().index().nullable(),
    address_hash: model.text().index().nullable(),
    network_hash: model.text().index(),
  },
)

/** Somebody with this phone number wanted a parcel at a pincode where COD is blocked; kept for two days. */
export const BlockedPincodeAttempt = model.define(
  { name: "blockedPincodeAttempt", tableName: "blocked_pincode_attempt" },
  {
    id: model.id({ prefix: "bpin" }).primaryKey(),
    phone_hash: model.text().unique(),
  },
)
