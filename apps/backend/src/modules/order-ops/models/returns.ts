import { model } from "@medusajs/framework/utils"

/** What was put into the parcel, before it leaves the shop (Task 7.4; AD-19; ADR 0037). One per order; the database lets no order be packed without it. */
export const PackingRecord = model.define(
  { name: "packingRecord", tableName: "packing_record" },
  {
    id: model.id({ prefix: "pack" }).primaryKey(),
    order_id: model.text(),
    /** As many rows as `packed_piece` has for the order */
    pieces: model.number(),
    packed_by: model.text(),
    packed_at: model.dateTime(),
  },
)

/** One piece with its own numbered tag and its weight. A return is compared with this. */
export const PackedPiece = model.define(
  { name: "packedPiece", tableName: "packed_piece" },
  {
    id: model.id({ prefix: "ppiece" }).primaryKey(),
    order_id: model.text(),
    order_line_id: model.text(),
    /** Capitals and digits only: "SJ 104233" is SJ104233 */
    tag_number: model.text(),
    /** Tenths of a gram */
    weight_dg: model.number(),
  },
)

/**
 * A photo or video of a parcel, of a return, or of the check of a return. The file is in the private storage (src/lib/private-files).
 * `waiting`: a link for it was made. `sent`: it belongs to a record and waits to be cleaned. `ready`: can be looked at.
 */
export const ProofFile = model.define(
  { name: "proofFile", tableName: "proof_file" },
  {
    id: model.id({ prefix: "proof" }).primaryKey(),
    order_id: model.text(),
    purpose: model.enum(["packing", "return", "qc"]),
    return_id: model.text().nullable(),
    kind: model.enum(["photo", "video"]),
    type: model.text(),
    size_bytes: model.number(),
    status: model.enum(["waiting", "sent", "ready", "refused", "deleted"]).default("waiting"),
    problem: model.text().nullable(),
    /** Null: the customer */
    sent_by: model.text().nullable(),
    sent_at: model.dateTime().nullable(),
    ready_at: model.dateTime().nullable(),
    tries: model.number().default(0),
    next_try_at: model.dateTime().nullable(),
  },
)

/** What a customer wants to send back (RX-01 to RX-06, AD-06). One open return per order; another one can follow. */
export const ReturnRequest = model.define(
  { name: "returnRequest", tableName: "return_request" },
  {
    id: model.id({ prefix: "ret" }).primaryKey(),
    order_id: model.text(),
    /** 1 for the first return of an order */
    number: model.number(),
    /** `checked`: a piece has passed, and its money or replacement isn't done yet */
    status: model
      .enum(["requested", "approved", "rejected", "received", "checked", "settled"])
      .default("requested"),
    /** Damaged or wrong, reported in time: the shop pays for the pickup */
    at_fault: model.boolean(),
    fee_paise: model.number(),
    /** Whose store credit it becomes, or pays the replacement */
    credit_customer_id: model.text().nullable(),
    /** The customer's own words. Personal data */
    note: model.text().nullable(),
    decided_by: model.text().nullable(),
    decided_at: model.dateTime().nullable(),
    /** Why it was refused. The customer reads it */
    refuse_reason: model.text().nullable(),
    received_by: model.text().nullable(),
    received_at: model.dateTime().nullable(),
    checked_by: model.text().nullable(),
    checked_at: model.dateTime().nullable(),
    /** Pieces that didn't pass went back to the customer */
    sent_back_by: model.text().nullable(),
    sent_back_at: model.dateTime().nullable(),
    sent_back_note: model.text().nullable(),
    /** What keeps it from being finished, for the staff */
    problem: model.enum(["sold_out", "refund_refused", "pieces_paid_back"]).nullable(),
    /** Goes up when the staff changes what the customer gets: then money is asked for again */
    round: model.number().default(1),
    settled_at: model.dateTime().nullable(),
  },
)

/** One row for each piece, also for two of the same kind: each has its own tag. */
export const ReturnPiece = model.define(
  { name: "returnPiece", tableName: "return_piece" },
  {
    id: model.id({ prefix: "rpiece" }).primaryKey(),
    return_id: model.text(),
    order_id: model.text(),
    order_line_id: model.text(),
    reason: model.enum(["damaged", "wrong_item", "quality", "not_liked"]),
    at_fault: model.boolean(),
    outcome: model.enum(["exchange", "store_credit", "refund"]),
    /** Null: the same piece again, for one that was damaged or wrong */
    exchange_variant_id: model.text().nullable(),
    /** What the customer paid for it */
    value_paise: model.number(),
    /** Its money, credit or replacement was asked for in this round of the return */
    round: model.number().default(1),
    /** What of its worth has gone back in an earlier round: one of two payments was refunded, the other one could not be */
    paid_paise: model.number().default(0),
    result: model.enum(["passed", "failed"]).nullable(),
    /** Why it failed: tag_missing, tag_unknown, tag_used, weight, photos */
    problems: model.json().nullable(),
    tag_seen: model.text().nullable(),
    packed_piece_id: model.text().nullable(),
    weight_dg: model.number().nullable(),
    photos_match: model.boolean().nullable(),
    check_note: model.text().nullable(),
    /** Can be sold again */
    restock: model.boolean().nullable(),
    restocked_at: model.dateTime().nullable(),
  },
)

/** The replacement for a return: a cart that nobody can change, paid with the value of what came back. */
export const ReturnExchange = model.define(
  { name: "returnExchange", tableName: "return_exchange" },
  {
    id: model.id({ prefix: "rexch" }).primaryKey(),
    return_id: model.text(),
    round: model.number(),
    status: model.enum(["open", "ordered", "ended"]).default("open"),
    cart_id: model.text().nullable(),
    /** What the returned pieces pay */
    credit_paise: model.number(),
    /** Until then the customer can pay the difference. After that it stays store credit */
    expires_at: model.dateTime(),
    told_at: model.dateTime().nullable(),
    order_id: model.text().nullable(),
  },
)
