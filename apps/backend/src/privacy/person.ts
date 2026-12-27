/** What belongs to one person: their account, and what was bought as a guest with an email they proved. */
import type { MedusaContainer } from "@medusajs/framework/types"

import { loginsOf } from "../auth/codes"
import type { Receiver } from "../auth/receiver"
import { sqlFrom } from "../lib/db"
import { parseIndianMobile } from "../lib/phone"
import { DONE } from "../orders/moves"

export type Person = {
  id: string
  email: string | null
  phone: string | null
  /** Every email and phone number they proved with a code, now or earlier */
  contacts: string[]
  /** Guest customers with one of these emails */
  guestIds: string[]
}

/**
 * Null when there is no such account. Medusa makes one guest customer per email, whoever typed it. So a guest customer
 * only shows that somebody used the email; which orders are really this person's is decided per order (`ordersOf`).
 */
export async function personOf(
  container: MedusaContainer,
  customerId: string,
): Promise<Person | null> {
  const sql = sqlFrom(container)
  const [account] = await sql<{ id: string; email: string | null; phone: string | null }>(
    "select id, email, phone from customer where id = ? and has_account and deleted_at is null",
    [customerId],
  )
  if (!account) return null
  const former = await loginsOf(container).formerContacts(customerId)
  const contacts = [account.email, account.phone, ...former.map(({ contact }) => contact)].flatMap(
    (contact) => (contact ? [contact] : []),
  )
  const emails = contacts.filter((contact) => contact.includes("@"))
  const guests = await sql<{ id: string }>(
    "select id from customer where lower(email) = any(?) and not has_account order by id",
    [emails.map((email) => email.toLowerCase())],
  )
  return { ...account, contacts: [...new Set(contacts)], guestIds: guests.map(({ id }) => id) }
}

/** Where codes and confirmations about the account go: the email if codes by email work, otherwise WhatsApp. */
export function receiverFor(
  person: Pick<Person, "email" | "phone">,
  methods: { email: boolean; whatsapp: boolean },
): Receiver | null {
  const email = person.email ? { channel: "email" as const, to: person.email } : null
  const whatsapp = person.phone ? { channel: "whatsapp" as const, to: person.phone } : null
  if (email && methods.email) return email
  if (whatsapp && methods.whatsapp) return whatsapp
  return email ?? whatsapp
}

export type OrderOfPerson = {
  id: string
  number: string
  /**
   * Still needs the buyer's name and address (AC-05), by our own order status: not delivered, cancelled or closed yet, or on its way back. Or
   * its money isn't back yet (Task 7.3), or a return isn't finished (Task 7.4).
   */
  open: boolean
  /**
   * Certainly this person's: bought while logged in, or as a guest with a phone number they proved with a code. The
   * email alone isn't enough, because anybody can type it, also by mistake.
   */
  proven: boolean
}

const OPEN = `(exists (select 1 from order_ops s where s.order_id = o.id and s.status not in (${DONE.map((status) => `'${status}'`).join(", ")}))
  or exists (select 1 from refund_request r where r.order_id = o.id and r.status not in ('completed', 'rejected'))
  or exists (select 1 from payment_dispute d where d.order_id = o.id and d.ended_at is null)
  or exists (select 1 from return_request r where r.order_id = o.id and (r.status not in ('rejected', 'settled') or (r.sent_back_at is null
    and exists (select 1 from return_piece p where p.return_id = r.id and p.result = 'failed')))))`

export async function ordersOf(
  container: MedusaContainer,
  { id, contacts, guestIds }: Pick<Person, "id" | "contacts" | "guestIds">,
): Promise<OrderOfPerson[]> {
  const rows = await sqlFrom(container)<
    Omit<OrderOfPerson, "number"> & { display_id: number; typed: string | null; own: boolean }
  >(
    `select o.id, o.display_id, ${OPEN} as open, o.customer_id = ? as own, a.phone as typed
     from "order" o left join order_address a on a.id = o.shipping_address_id
     where o.customer_id = ? or o.customer_id = any(?) order by o.display_id`,
    [id, id, guestIds],
  )
  return rows.map(({ id: orderId, display_id, open, own, typed }) => ({
    id: orderId,
    number: String(display_id),
    open,
    proven: own || contacts.includes(parseIndianMobile(typed ?? "") ?? ""),
  }))
}

/** The orders that stop a deletion */
export const blocking = (orders: OrderOfPerson[]): string[] =>
  orders.filter(({ open, proven }) => open && proven).map(({ number }) => number)

/** Which of these orders are still open */
export async function stillOpen(container: MedusaContainer, orderIds: string[]): Promise<string[]> {
  const rows = await sqlFrom(container)<{ id: string }>(
    `select o.id from "order" o where o.id = any(?) and ${OPEN} order by o.id`,
    [orderIds],
  )
  return rows.map(({ id }) => id)
}
