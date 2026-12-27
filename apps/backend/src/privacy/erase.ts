/**
 * Erases a customer's personal data (AC-05, T25). Every step can run again: it looks for what is still there. Design,
 * and what stays: docs/adr/0017. Medusa's tables are changed through Medusa's own modules, with one exception below.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { loginsOf } from "../auth/codes"
import { endHoldsOf } from "../checkout/expire-holds"
import { forgetGiftWraps } from "../checkout/gift-wrap"
import { forgetHoldsOf } from "../checkout/holds"
import { forgetChecksOf, phoneHash } from "../checkout/signals"
import { forgetCreditOf } from "../checkout/store-credit"
import { withoutInvoice, writeMissingInvoices } from "../invoicing/issue"
import { inTransaction, sqlFrom } from "../lib/db"
import { requireEnv } from "../lib/env"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { unseal } from "../lib/seal"
import { messageReceiverHash, queueMessage } from "../messaging/queue"
import { forgetCouponsOf } from "../offers/cart-coupon"
import { MESSAGES_MODULE } from "../modules/messages"
import type MessagesModuleService from "../modules/messages/service"
import { forgetReturnsOf } from "../returns/personal"
import type { ErasureRow } from "../modules/privacy/service"
import { privacyOf } from "./consent"
import { MAX_ERASE_ATTEMPTS } from "./delete-request"
import { CURRENT_NOTICE } from "./notice"
import { blocking, ordersOf, personOf, stillOpen } from "./person"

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
        logger.error(`Deletion ${requestId} failed: ${errorNote(error)}`)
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
  const { customer_id } = request
  const person = await personOf(container, customer_id)
  let customerIds = request.customer_ids
  if (request.status === "queued") {
    customerIds = [customer_id, ...(person?.guestIds ?? [])]
    // They were told before; an order may have come in since
    const open = person ? blocking(await ordersOf(container, person)) : []
    if (open.length > 0) {
      await tellCustomer(container, request, "account_not_deleted", { orders: open.join(", ") })
      await privacy.endErasure(request.id, "blocked", { open_orders: open.length })
      return
    }
    await privacy.beginErasing(request.id, customerIds)
  }

  // First, because a payment of theirs that is on its way becomes an order: then all this waits
  const phones = (person?.contacts ?? []).filter((contact) => !contact.includes("@")).map(phoneHash)
  await endHoldsOf(container, customerIds, phones)
  await forgetHoldsOf(container, customerIds, phones)
  const hashes = (person?.contacts ?? []).map(messageReceiverHash)
  const messages = await messagesOf(container).forgetReceivers(hashes, [])
  await eraseLogins(container, customerIds)
  await emptyPayments(container, customerIds)
  // Needs the carts to know which PANs belong to an order
  await forgetChecksOf(sqlFrom(container), customerIds, person?.contacts ?? [])
  await forgetCouponsOf(sqlFrom(container), customerIds, person?.contacts ?? [])
  await forgetGiftWraps(sqlFrom(container), { customerIds })
  await inTransaction(container, (sql) => forgetCreditOf(sql, customerIds))
  const carts = await eraseCarts(container, customerIds)
  // Nothing new can be bought from here on. An order that slipped in keeps its address: the nightly job tries again
  // until it is delivered, and the owner hears of it.
  const found = await ordersOf(container, {
    id: customer_id,
    contacts: person?.contacts ?? [],
    guestIds: customerIds.filter((id) => id !== customer_id),
  })
  if (blocking(found).length > 0) {
    throw new Error("An order came in while the data was being deleted")
  }
  // Open guest orders with this email may be somebody else's, and the parcel needs its address. The email goes now,
  // the rest when they are closed (eraseClosedGuestOrders).
  const waiting = found.filter(({ open }) => open).map(({ id }) => id)
  const closed = found.filter(({ open }) => !open).map(({ id }) => id)
  await container
    .resolve(Modules.ORDER)
    .updateOrders(waiting.map((id) => ({ id, email: null })) as never)
  const aboutOrders = await eraseOrders(container, closed, customer_id)
  const addresses = await emptyCustomers(container, customerIds)
  await loginsOf(container).forgetContacts(customer_id)
  // Once more: a login that had begun before the customer was emptied. After that none can be opened.
  await loginsOf(container).endSessions(customer_id, null)
  const consents = await privacy.forgetConsents(customerIds, CURRENT_NOTICE)
  await assertErased(container, customer_id, customerIds, waiting)

  await tellCustomer(container, request, "account_deleted", {})
  const counts = { carts, addresses, consents, messages: messages + aboutOrders }
  await privacy.endErasure(
    request.id,
    "done",
    { ...counts, orders: closed.length, waiting_orders: waiting.length },
    waiting,
  )
}

/**
 * Finishes earlier deletions: guest orders that were open then and are closed now. Can run again at any time. Returns
 * how many orders were emptied.
 */
export async function eraseClosedGuestOrders(container: MedusaContainer): Promise<number> {
  const privacy = privacyOf(container)
  let count = 0
  const failed: unknown[] = []
  for (const { id, waiting_order_ids } of await privacy.waitingErasures()) {
    try {
      const open = await stillOpen(container, waiting_order_ids)
      const closed = waiting_order_ids.filter((orderId) => !open.includes(orderId))
      if (closed.length === 0) continue
      await eraseOrders(container, closed, null)
      await privacy.setWaitingOrders(id, open)
      count += closed.length
    } catch (error) {
      failed.push(error)
    }
  }
  // One that fails doesn't hold up the others; the clean-up job tells the owner
  if (failed.length > 0) throw failed[0]
  return count
}

const messagesOf = (container: MedusaContainer): MessagesModuleService =>
  container.resolve(MESSAGES_MODULE)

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

type PaymentRows = {
  updatePaymentSessions: (rows: { id: string; context: null }[]) => Promise<unknown>
}

/**
 * Medusa copies the whole customer, with addresses, into every payment session, and keeps an "account holder" with
 * their email per payment provider. Deleting the holder also tells the provider, if it has such a function.
 */
export async function emptyPayments(container: MedusaContainer, ids: string[]): Promise<void> {
  const sql = sqlFrom(container)
  const payments = container.resolve(Modules.PAYMENT)
  const sessions = await sql<{ id: string }>(
    "select id from payment_session where context->'customer'->>'id' = any(?)",
    [ids],
  )
  // A generated function of Medusa's payment module (its types leave it out): changes our row, not the provider's
  await (payments as unknown as PaymentRows).updatePaymentSessions(
    sessions.map(({ id }) => ({ id, context: null })),
  )
  const holders = await sql<{ id: string; customer_id: string }>(
    `select l.account_holder_id as id, l.customer_id from customer_account_holder l
     join account_holder h on h.id = l.account_holder_id where l.customer_id = any(?)`,
    [ids],
  )
  for (const { id, customer_id } of holders) {
    await payments.deleteAccountHolder(id)
    await container.resolve(ContainerRegistrationKeys.LINK).dismiss({
      [Modules.CUSTOMER]: { customer_id },
      [Modules.PAYMENT]: { account_holder_id: id },
    })
  }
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
 * removed, also from Medusa's list of changes and from the messages about it. The invoice keeps its own copy of what tax
 * law needs, so an order that still waits for its invoice stops this. Returns how many messages were emptied.
 */
async function eraseOrders(
  container: MedusaContainer,
  orderIds: string[],
  accountId: string | null,
): Promise<number> {
  if (orderIds.length === 0) return 0
  const sql = sqlFrom(container)
  const module = container.resolve(Modules.ORDER)
  // Name and address on it come from the order
  if ((await withoutInvoice(sql, orderIds)).length > 0) {
    await writeMissingInvoices(container)
    if ((await withoutInvoice(sql, orderIds)).length > 0) throw new Error("An order has no invoice")
  }
  const messages = await messagesOf(container).forgetReceivers([], orderIds)
  await forgetGiftWraps(sql, { orderIds })
  await forgetReturnsOf(sql, orderIds)

  // An address that was corrected later stays in the database; only the list of changes still knows its id
  const changes = await sql<{ id: string; type: string | null; address_ids: string[] }>(
    `select id, details->>'type' as type,
       array_remove(array[details->'old'->>'id', details->'new'->>'id'], null) as address_ids
     from order_change_action where order_id = any(?) and action = 'UPDATE_ORDER_PROPERTIES'`,
    [orderIds],
  )
  const addresses = await sql<{ id: string; state_gst_code: string | null }>(
    `select id, metadata->>'state_gst_code' as state_gst_code from order_address
     where customer_id = ? or id = any(?) or id in (
       select unnest(array[shipping_address_id, billing_address_id]) from "order" where id = any(?))`,
    [accountId, changes.flatMap(({ address_ids }) => address_ids), orderIds],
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
  return messages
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
export async function emptyCustomers(container: MedusaContainer, ids: string[]): Promise<number> {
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
async function assertErased(
  container: MedusaContainer,
  accountId: string,
  ids: string[],
  waiting: string[],
): Promise<void> {
  const [left] = await sqlFrom(container)<Record<string, boolean>>(
    `select
       exists (select 1 from customer where id = any(?) and (email is not null or phone is not null)) as customer,
       exists (select 1 from cart where customer_id = any(?)) as cart,
       exists (select 1 from auth_identity where app_metadata->>'customer_id' = any(?)
         and app_metadata->>'user_id' is null) as login,
       exists (select 1 from customer_session where customer_id = ? and ended_at is null) as session,
       exists (select 1 from payment_session where context->'customer'->>'id' = any(?)) as payment,
       exists (select 1 from checkout_hold h left join checkout_attempt a on a.hold_id = h.id
         where h.customer_id = any(?) or a.buyer->>'customer_id' = any(?)) as hold,
       exists (select 1 from "order" o left join order_address a
           on a.id in (o.shipping_address_id, o.billing_address_id)
         where o.customer_id = any(?) and (o.email is not null
           or (o.id <> all(?) and (a.phone is not null or a.address_1 is not null)))
       ) as "order"`,
    [ids, ids, ids, accountId, ids, ids, ids, ids, waiting],
  )
  const kinds = Object.entries(left ?? {}).flatMap(([kind, found]) => (found ? [kind] : []))
  if (kinds.length > 0) throw new Error(`Personal data is still there: ${kinds.join(", ")}`)
}
