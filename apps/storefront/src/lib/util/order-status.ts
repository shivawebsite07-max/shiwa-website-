/** The status of an order in words, as the backend shows it to customers (its src/orders/moves.ts). Final texts: Phase 13. */
export type OrderStatus =
  | "placed"
  | "packed"
  | "shipped"
  | "out_for_delivery"
  | "delivery_failed"
  | "delivered"
  | "returning"
  | "returned"
  | "cancelled"

export const STATUS_TEXT: Record<OrderStatus, string> = {
  placed: "Order placed",
  packed: "Packed",
  shipped: "On its way",
  out_for_delivery: "Out for delivery",
  delivery_failed: "Delivery was tried",
  delivered: "Delivered",
  returning: "On its way back",
  returned: "Returned",
  cancelled: "Cancelled",
}

/** "23 Dec 2026", by the clock in India */
export const showDate = (date: string): string =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(date))
