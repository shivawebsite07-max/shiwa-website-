import { model } from "@medusajs/framework/utils"

/**
 * What a customer has got as store credit and what they have used (Task 7.3; RX-05; ADR 0036). The database never lets more be used than was
 * given. Changed only by LedgerService, together with the row in the ledger.
 */
export const StoreCreditAccount = model.define(
  { name: "storeCreditAccount", tableName: "store_credit_account" },
  {
    customer_id: model.text().primaryKey(),
    issued_paise: model.number().default(0),
    used_paise: model.number().default(0),
  },
)

/** The customer wants to pay this cart with their credit. While a payment runs, its part is kept for it, so no other cart can use it. */
export const CartStoreCredit = model.define(
  { name: "cartStoreCredit", tableName: "cart_store_credit" },
  {
    id: model.id({ prefix: "ccred" }).primaryKey(),
    cart_id: model.text(),
    customer_id: model.text(),
    held_paise: model.number().default(0),
    /** As long as the pieces are kept; without end once a payment has arrived, until the order is made */
    held_until: model.dateTime().nullable(),
  },
)

/**
 * Where the money of a cash order goes (Task 7.3; PRD §19): encrypted, and deleted as soon as it is paid. One per refund.
 */
export const PayoutAccount = model.define(
  { name: "payoutAccount", tableName: "payout_account" },
  {
    id: model.id({ prefix: "payacc" }).primaryKey(),
    refund_request_id: model.text(),
    kind: model.enum(["upi", "bank"]),
    /** Sealed with DATA_ENCRYPTION_KEY and tied to its refund */
    sealed: model.text(),
    masked: model.text(),
    /** The owner has compared the name with the buyer's */
    checked_by: model.text().nullable(),
    checked_at: model.dateTime().nullable(),
    /** Who has opened it last */
    shown_by: model.text().nullable(),
    shown_at: model.dateTime().nullable(),
  },
)
