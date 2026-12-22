/** What belongs to one person: their account, and what they bought as a guest with the same email. */
import type { MedusaContainer } from "@medusajs/framework/types"

import type { Receiver } from "../auth/receiver"
import { sqlFrom } from "../lib/db"

export type Person = {
  id: string
  email: string | null
  phone: string | null
  /** The account first, then the guest customers */
  customerIds: string[]
}

/**
 * Null when there is no such account. Logging in proved the email, so a guest customer with that email is the same
 * person; the phone number a guest typed proves nothing and is not used.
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
  const guests = account.email
    ? await sql<{ id: string }>(
        "select id from customer where lower(email) = lower(?) and not has_account order by id",
        [account.email],
      )
    : []
  return { ...account, customerIds: [account.id, ...guests.map(({ id }) => id)] }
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

/**
 * Numbers of the orders that still need the customer's name and address (AC-05): not cancelled, and a piece is not
 * delivered yet or on its way back.
 * TODO(Phase 5): use our own order status (PRD §10). TODO(Phases 7, 8): also open refunds and return requests.
 */
export async function openOrdersOf(
  container: MedusaContainer,
  customerIds: string[],
): Promise<string[]> {
  const rows = await sqlFrom(container)<{ number: number }>(
    `select o.display_id as number from "order" o
     where o.customer_id = any(?) and o.deleted_at is null and o.is_draft_order = false
       and o.status <> 'canceled' and exists (
         select 1 from order_item i
         where i.order_id = o.id and i.version = o.version and i.deleted_at is null
           and (i.return_requested_quantity > 0 or i.delivered_quantity < i.quantity))
     order by o.display_id`,
    [customerIds],
  )
  return rows.map(({ number }) => String(number))
}
