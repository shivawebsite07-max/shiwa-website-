/**
 * Erases a customer's personal data (AC-05, T25). Every step can run again: it looks for what is still there. Design,
 * and what stays: docs/adr/0017. Medusa's tables are changed through Medusa's own modules, with one exception below.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { loginsOf } from "../auth/codes"
import { sqlFrom } from "../lib/db"
import { requireEnv } from "../lib/env"
import { alertOwner } from "../lib/owner-alerts"
import { parseIndianMobile } from "../lib/phone"
import { unseal } from "../lib/seal"
import { messageReceiverHash, queueMessage } from "../messaging/queue"
import { MESSAGES_MODULE } from "../modules/messages"
import type MessagesModuleService from "../modules/messages/service"
import type { ErasureRow } from "../modules/privacy/service"
import { privacyOf } from "./consent"
import { MAX_ERASE_ATTEMPTS } from "./delete-request"
import { CURRENT_NOTICE } from "./notice"
import { openOrdersOf, personOf } from "./person"

const contactSchema = z.object({ channel: z.enum(["email", "whatsapp"]), to: z.string() })

/** Throws only when the queue should try again. */
export async function eraseCustomer(container: MedusaContainer, requestId: string): Promise<void> {
  const privacy = privacyOf(container)
  await container.resolve(Modules.LOCKING).execute(
    `erase:${requestId}`,
    async () => {
      const request = await privacy.claimErasure(requestId)
      if (!request) return
      try {
        await work(container, request)
      } catch (error) {
        if (request.attempts < MAX_ERASE_ATTEMPTS) throw error
        await privacy.pauseErasure(requestId)
        const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
        logger.error(`Deletion ${requestId} failed`, error as Error)
        await alertOwner(logger, {
          severity: "critical",
          key: `erasure:${requestId}`,
          title: "A customer's data could not be deleted",
          details: `Request ${requestId}. It is tried again every night. The law gives us limited time, so please have it checked if this message comes back.`,
        })
      }
    },
    { timeout: 30 },
  )
}

async function work(container: MedusaContainer, request: ErasureRow): Promise<void> {
  const privacy = privacyOf(container)
  let customerIds = request.customer_ids
  if (request.status === "queued") {
    const person = await personOf(container, request.customer_id)
    customerIds = person?.customerIds ?? [request.customer_id]
    // They were told before; an order may have come in since
    const orders = await openOrdersOf(container, customerIds)
    if (orders.length > 0) {
      await tellCustomer(container, request, "account_not_deleted", { orders: orders.join(", ") })
      await privacy.endErasure(request.id, "blocked", { open_orders: orders.length })
      return
    }
    await privacy.beginErasing(request.id, customerIds)
  }

  const messages = await eraseMessages(container, customerIds)
  await eraseLogins(container, customerIds)
  const carts = await eraseCarts(container, customerIds)
  // Nothing new can be bought from here on. An order that slipped in keeps its address: the nightly job tries again
  // until it is delivered, and the owner hears of it.
  if ((await openOrdersOf(container, customerIds)).length > 0) {
    throw new Error("An order came in while the data was being deleted")
  }
  const orders = await eraseOrders(container, customerIds)
  const addresses = await eraseCustomers(container, customerIds)
  const consents = await privacy.forgetConsents(customerIds, CURRENT_NOTICE)
  await assertErased(container, customerIds)

  await tellCustomer(container, request, "account_deleted", {})
  await privacy.endErasure(request.id, "done", { orders, carts, addresses, messages, consents })
}

async function tellCustomer(
  container: MedusaContainer,
  { id, sealed_contact }: ErasureRow,
  template: "account_deleted" | "account_not_deleted",
  params: { orders: string } | Record<string, never>,
): Promise<void> {
  let contact
  try {
    contact = contactSchema.parse(
      unseal(sealed_contact ?? "", id, requireEnv(process.env, "COOKIE_SECRET")),
    )
  } catch {
    // Only after COOKIE_SECRET was changed in between. The deletion itself must not hang on it.
    container
      .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
      .warn(`Deletion ${id}: the customer can't be told, the address is unreadable`)
    return
  }
  await queueMessage(container, {
    event: `privacy.${template}`,
    ...contact,
    template,
    params: params as never,
    idempotencyKey: `${template}:${id}`,
  })
}

/** First, because later steps remove the emails and numbers that lead to the messages */
async function eraseMessages(container: MedusaContainer, ids: string[]): Promise<number> {
  const rows = await sqlFrom(container)<{ to: string }>(
    `select email as "to" from customer where id = any(?) and email is not null
     union select phone from customer where id = any(?) and phone is not null
     union select email from "order" where customer_id = any(?) and email is not null
     union select a.phone from "order" o
       join order_address a on a.id in (o.shipping_address_id, o.billing_address_id)
       where o.customer_id = any(?) and a.phone is not null`,
    [ids, ids, ids, ids],
  )
  return container
    .resolve<MessagesModuleService>(MESSAGES_MODULE)
    .forgetReceivers(rows.map(({ to }) => messageReceiverHash(parseIndianMobile(to) ?? to)))
}

async function eraseLogins(container: MedusaContainer, ids: string[]): Promise<void> {
  const identities = await sqlFrom(container)<{ id: string }>(
    `select id from auth_identity
     where app_metadata->>'customer_id' = any(?) and app_metadata->>'user_id' is null`,
    [ids],
  )
  if (identities.length > 0) {
    await container.resolve(Modules.AUTH).deleteAuthIdentities(identities.map(({ id }) => id))
  }
  for (const id of ids) await loginsOf(container).endSessions(id, null)
}

/** Also the carts behind finished orders: the order has its own copy of everything. */
async function eraseCarts(container: MedusaContainer, ids: string[]): Promise<number> {
  const sql = sqlFrom(container)
  const module = container.resolve(Modules.CART)
  const addresses = await sql<{ id: string }>(
    `select id from cart_address where customer_id = any(?)
     union select a.id from cart c join cart_address a on a.id in (c.shipping_address_id, c.billing_address_id)
       where c.customer_id = any(?)`,
    [ids, ids],
  )
  const carts = await sql<{ id: string }>("select id from cart where customer_id = any(?)", [ids])
  // Addresses first: once the carts are gone, nothing leads to them any more
  if (addresses.length > 0) await module.deleteAddresses(addresses.map(({ id }) => id))
  if (carts.length > 0) await module.deleteCarts(carts.map(({ id }) => id))
  return carts.length
}

/**
 * The order stays, with its amounts and the state that decides the GST split. Who bought it and where it went is
 * removed, also from Medusa's list of changes. The invoice (Phase 8) keeps its own copy of what tax law needs.
 */
async function eraseOrders(container: MedusaContainer, ids: string[]): Promise<number> {
  const sql = sqlFrom(container)
  const module = container.resolve(Modules.ORDER)
  const orders = await sql<{ id: string }>(`select id from "order" where customer_id = any(?)`, [
    ids,
  ])
  if (orders.length === 0) return 0
  const orderIds = orders.map(({ id }) => id)

  // An address that was corrected later stays in the database; only the list of changes still knows its id
  const changes = await sql<{ id: string; type: string | null; address_ids: string[] }>(
    `select id, details->>'type' as type,
       array_remove(array[details->'old'->>'id', details->'new'->>'id'], null) as address_ids
     from order_change_action where order_id = any(?) and action = 'UPDATE_ORDER_PROPERTIES'`,
    [orderIds],
  )
  const addresses = await sql<{ id: string; state_gst_code: string | null }>(
    `select id, metadata->>'state_gst_code' as state_gst_code from order_address
     where customer_id = any(?) or id = any(?) or id in (
       select unnest(array[shipping_address_id, billing_address_id]) from "order" where id = any(?))`,
    [ids, changes.flatMap(({ address_ids }) => address_ids), orderIds],
  )
  await module.updateOrderAddresses(
    addresses.map(({ id }) => ({ id, ...NOBODY, metadata: null })) as never,
  )
  // In two steps, because Medusa merges JSON values into what is there instead of replacing them
  await module.updateOrderAddresses(
    addresses.flatMap(({ id, state_gst_code }) =>
      state_gst_code ? [{ id, metadata: { state_gst_code } }] : [],
    ),
  )
  await module.updateOrders(orderIds.map((id) => ({ id, email: null, metadata: null })) as never)
  const blanked = (value: unknown) => (one: { id: string; type: string | null }) => ({
    id: one.id,
    details: { type: one.type, old: value, new: value },
  })
  await module.updateOrderChangeActions(changes.map(blanked("")))
  // Medusa's admin reads the parts of an address here
  await module.updateOrderChangeActions(
    changes.filter(({ type }) => type?.endsWith("_address")).map(blanked({})),
  )

  // Medusa has no function that changes the address of a parcel, so this is the one direct change of its tables
  await sql(
    `update fulfillment_address set first_name = 'Deleted', last_name = 'customer', company = null,
       address_1 = null, address_2 = null, city = null, postal_code = null, phone = null, updated_at = now(),
       metadata = case when jsonb_exists(metadata, 'state_gst_code')
         then jsonb_build_object('state_gst_code', metadata->'state_gst_code') end
     where id in (select f.delivery_address_id from order_fulfillment l
       join fulfillment f on f.id = l.fulfillment_id where l.order_id = any(?))`,
    [orderIds],
  )
  return orderIds.length
}

const NOBODY = {
  first_name: "Deleted",
  last_name: "customer",
  company: null,
  address_1: null,
  address_2: null,
  city: null,
  postal_code: null,
  phone: null,
}

/** The customer row stays without a person in it, because orders point to it. */
async function eraseCustomers(container: MedusaContainer, ids: string[]): Promise<number> {
  const sql = sqlFrom(container)
  const module = container.resolve(Modules.CUSTOMER)
  const addresses = await sql<{ id: string }>(
    "select id from customer_address where customer_id = any(?)",
    [ids],
  )
  if (addresses.length > 0) await module.deleteCustomerAddresses(addresses.map(({ id }) => id))
  await module.updateCustomers(ids, {
    first_name: "Deleted",
    last_name: "customer",
    company_name: null,
    email: null,
    phone: null,
    metadata: null,
  })
  return addresses.length
}

/** Something new may have come in meanwhile, or Medusa may have skipped a row: then the queue tries again. */
async function assertErased(container: MedusaContainer, ids: string[]): Promise<void> {
  const [left] = await sqlFrom(container)<Record<string, boolean>>(
    `select
       exists (select 1 from customer where id = any(?) and (email is not null or phone is not null)) as customer,
       exists (select 1 from cart where customer_id = any(?)) as cart,
       exists (select 1 from auth_identity where app_metadata->>'customer_id' = any(?)
         and app_metadata->>'user_id' is null) as login,
       exists (select 1 from "order" o left join order_address a
           on a.id in (o.shipping_address_id, o.billing_address_id)
         where o.customer_id = any(?) and (o.email is not null or a.phone is not null or a.address_1 is not null)
       ) as "order"`,
    [ids, ids, ids, ids],
  )
  const kinds = Object.entries(left ?? {}).flatMap(([kind, found]) => (found ? [kind] : []))
  if (kinds.length > 0) throw new Error(`Personal data is still there: ${kinds.join(", ")}`)
}
