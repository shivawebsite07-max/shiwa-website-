/**
 * The statuses of an order and the only moves between them (PRD §10; ADR 0024, section 5; ADR 0028). The database has the same list in a
 * trigger (src/modules/order-ops); a test compares the two.
 */
export const STATUSES = [
  "pending_payment",
  "paid",
  "cod_placed",
  "cod_confirmed",
  "on_hold",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivery_failed",
  "delivered",
  "rto",
  "rto_received",
  "return_requested",
  "return_approved",
  "return_rejected",
  "return_received",
  "qc_passed",
  "qc_failed",
  "refunded",
  "exchanged",
  "store_credit",
  "cancelled",
  "closed",
] as const
export type OrderStatus = (typeof STATUSES)[number]

export const ACTORS = ["user", "system", "customer", "webhook"] as const
export type ActorType = (typeof ACTORS)[number]
/** `user` is somebody of the staff. Its id is the one of their login. */
export type Actor = { type: ActorType; id?: string | null }
export const SYSTEM: Actor = { type: "system" }

export const MOVES: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  // To "COD placed": every cash order, also after "Change method" (CO-10), which goes on with the same order
  pending_payment: ["paid", "cod_placed", "closed"],
  cod_placed: ["cod_confirmed", "cancelled"],
  paid: ["packed", "on_hold", "cancelled"],
  cod_confirmed: ["packed", "on_hold", "cancelled"],
  // Only back to where it came from
  on_hold: ["paid", "cod_confirmed", "cancelled"],
  packed: ["shipped"],
  shipped: ["out_for_delivery", "delivery_failed", "rto"],
  out_for_delivery: ["delivered", "delivery_failed"],
  delivery_failed: ["shipped", "rto"],
  rto: ["rto_received"],
  rto_received: [],
  delivered: ["return_requested", "closed"],
  return_requested: ["return_approved", "return_rejected"],
  // Refused after all: the parcel never came
  return_approved: ["return_received", "return_rejected"],
  return_rejected: ["closed", "return_requested"],
  return_received: ["qc_passed", "qc_failed"],
  qc_passed: ["refunded", "exchanged", "store_credit"],
  qc_failed: ["closed", "return_requested"],
  // Another piece of the same order, as long as the days for returns run (Task 7.4)
  refunded: ["return_requested"],
  exchanged: ["return_requested"],
  store_credit: ["return_requested"],
  cancelled: [],
  closed: [],
}

/** Every order starts here, when the customer taps Pay or Place order */
export const FIRST: OrderStatus = "pending_payment"

/** Nobody needs the buyer's name and address any more. Money that isn't back yet is looked at separately (src/privacy/person.ts). */
export const DONE: readonly OrderStatus[] = [
  "closed",
  "cancelled",
  "delivered",
  "rto_received",
  "refunded",
  "exchanged",
  "store_credit",
]

export type ShownStatus =
  | "placed"
  | "packed"
  | "shipped"
  | "out_for_delivery"
  | "delivery_failed"
  | "delivered"
  | "returning"
  | "returned"
  | "cancelled"

/** For the customer. That an order is being checked by hand isn't shown: it would tell people how to avoid it (ADR 0021). */
export const shownStatus = (status: OrderStatus): ShownStatus => {
  switch (status) {
    case "packed":
    case "shipped":
    case "out_for_delivery":
    case "delivery_failed":
    case "delivered":
    case "cancelled":
      return status
    case "closed":
      return "delivered"
    case "rto":
    case "return_requested":
    case "return_approved":
    case "return_rejected":
    case "return_received":
    case "qc_passed":
    case "qc_failed":
      return "returning"
    case "rto_received":
    case "refunded":
    case "exchanged":
    case "store_credit":
      return "returned"
    default:
      return "placed"
  }
}
