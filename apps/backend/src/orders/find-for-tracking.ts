/** Finds an order by its number and phone number, for the public "Track order" page (TR-01). */
import type { MedusaContainer } from "@medusajs/framework/types"

import type { Receiver } from "../auth/receiver"
import { sqlFrom } from "../lib/db"
import { parseIndianMobile } from "../lib/phone"
import { shownStatus, type OrderStatus, type ShownStatus } from "./moves"

export type TrackedOrder = {
  id: string
  number: number
  placed_at: Date
  status: ShownStatus
  email: string | null
  /** +91 and 10 digits */
  phone: string
}

/** As customers know it: "SJ10482" */
export const orderNumber = (displayId: number | string): string => `SJ${displayId}`

/** "SJ10482", "#10482" and "10482" are the same order. */
export function parseOrderNumber(typed: string): number | null {
  const match = /^#?\s*(?:SJ)?[\s-]*(\d{1,9})$/i.exec(typed.trim())
  return match ? Number(match[1]) : null
}

/** Null when there is no such order, or when the phone number is another one: nobody learns which of the two. */
export async function findForTracking(
  container: MedusaContainer,
  number: number,
  phone: string,
): Promise<TrackedOrder | null> {
  const [row] = await sqlFrom(container)<
    Omit<TrackedOrder, "status"> & { typed_phone: string | null; ops: OrderStatus }
  >(
    `select o.id, o.display_id as number, s.placed_at, o.email, a.phone as typed_phone, s.status as ops
     from "order" o join order_ops s on s.order_id = o.id and s.placed_at is not null
     join order_address a on a.id = o.shipping_address_id
     where o.display_id = ? and o.deleted_at is null and o.is_draft_order = false`,
    [number],
  )
  if (!row || parseIndianMobile(row.typed_phone ?? "") !== phone) return null
  const { typed_phone: _, ops, ...order } = row
  return { ...order, status: shownStatus(ops), phone }
}

/** Where the code for the details goes: the order's phone once WhatsApp is on, until then its email. */
export function trackingReceiver(order: TrackedOrder, whatsapp: boolean): Receiver | null {
  if (whatsapp) return { channel: "whatsapp", to: order.phone }
  return order.email ? { channel: "email", to: order.email.trim().toLowerCase() } : null
}
