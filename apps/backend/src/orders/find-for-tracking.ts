/** Finds an order by its number and phone number, for the public "Track order" page (TR-01). */
import type { MedusaContainer } from "@medusajs/framework/types"

import type { Receiver } from "../auth/receiver"
import { sqlFrom } from "../lib/db"
import { parseIndianMobile } from "../lib/phone"

export type TrackedOrder = {
  id: string
  number: number
  placed_at: Date
  status: "placed" | "shipped" | "delivered" | "cancelled"
  email: string | null
  /** +91 and 10 digits */
  phone: string
}

/** "SJ10482", "#10482" and "10482" are the same order. The real numbers come with the orders of Phase 6. */
export function parseOrderNumber(typed: string): number | null {
  const match = /^#?\s*(?:SJ)?[\s-]*(\d{1,9})$/i.exec(typed.trim())
  return match ? Number(match[1]) : null
}

/**
 * Null when there is no such order, or when the phone number is another one: nobody learns which of the two.
 * TODO(Task 6.5): take the status from our own order status (PRD §10) once it exists.
 */
export async function findForTracking(
  container: MedusaContainer,
  number: number,
  phone: string,
): Promise<TrackedOrder | null> {
  const [row] = await sqlFrom(container)<TrackedOrder & { typed_phone: string | null }>(
    `select o.id, o.display_id as number, o.created_at as placed_at, o.email, a.phone as typed_phone,
       case when o.status = 'canceled' then 'cancelled'
         when f.parcels > 0 and f.parcels = f.delivered then 'delivered'
         when f.shipped > 0 then 'shipped' else 'placed' end as status
     from "order" o
     join order_address a on a.id = o.shipping_address_id
     cross join lateral (
       select count(*) as parcels, count(p.delivered_at) as delivered,
         count(coalesce(p.shipped_at, p.delivered_at)) as shipped
       from order_fulfillment l join fulfillment p on p.id = l.fulfillment_id
       where l.order_id = o.id and l.deleted_at is null and p.deleted_at is null and p.canceled_at is null
     ) f
     where o.display_id = ? and o.deleted_at is null and o.is_draft_order = false`,
    [number],
  )
  if (!row || parseIndianMobile(row.typed_phone ?? "") !== phone) return null
  const { typed_phone: _, ...order } = row
  return { ...order, phone }
}

/** Where the code for the details goes: the order's phone once WhatsApp is on, until then its email. */
export function trackingReceiver(order: TrackedOrder, whatsapp: boolean): Receiver | null {
  if (whatsapp) return { channel: "whatsapp", to: order.phone }
  return order.email ? { channel: "email", to: order.email.trim().toLowerCase() } : null
}
