/** A customer's copy of their data (right of access, PRD §20; Task 4.5). */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { fromMedusaAmount, fromPaise, type MedusaAmount } from "../lib/money"
import { messageReceiverHash } from "../messaging/queue"
import { MESSAGES_MODULE } from "../modules/messages"
import type MessagesModuleService from "../modules/messages/service"
import { privacyOf } from "./consent"
import { ordersOf, personOf } from "./person"

const ADDRESS = [
  "first_name",
  "last_name",
  "company",
  "address_1",
  "address_2",
  "city",
  "province",
  "postal_code",
  "country_code",
  "phone",
]
type Address = Record<string, unknown> & { metadata?: { landmark?: string } | null }
type Line = {
  title: string
  variant_sku: string | null
  quantity: number
  unit_price: MedusaAmount
}

const addressOf = (address: Address | null | undefined) =>
  address && {
    ...Object.fromEntries(ADDRESS.map((name) => [name, address[name] ?? null])),
    landmark: address.metadata?.landmark || null,
  }
const rupees = (amount: MedusaAmount) => fromPaise(fromMedusaAmount(amount))
const linesOf = (items: (Line | null)[] | null | undefined) =>
  (items ?? []).flatMap((item) =>
    item
      ? [
          {
            title: item.title,
            code: item.variant_sku,
            quantity: Number(item.quantity),
            unit_price: rupees(item.unit_price),
          },
        ]
      : [],
  )

/** Null when there is no such account. Leaves out hashes and ids that say nothing about the person. */
export async function exportData(container: MedusaContainer, customerId: string) {
  const person = await personOf(container, customerId)
  if (!person) return null
  const { email, phone, contacts, guestIds } = person
  const found = await ordersOf(container, person)
  const orderIds = found.filter(({ proven }) => proven).map(({ id }) => id)
  const asGuest = found.filter(({ proven }) => !proven).map(({ id }) => id)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const address = (name: string) => [...ADDRESS, "metadata"].map((field) => `${name}.${field}`)
  const items = ["title", "variant_sku", "quantity", "unit_price"].map((field) => `items.${field}`)

  const [customers, orders, carts, sessions, consents, messages, guestOrders] = await Promise.all([
    query.graph({
      entity: "customer",
      fields: ["first_name", "last_name", "company_name", "created_at", ...address("addresses")],
      filters: { id: customerId },
    }),
    query.graph({
      entity: "order",
      fields: [
        "display_id",
        "created_at",
        "status",
        "email",
        "total",
        ...items,
        ...address("shipping_address"),
        ...address("billing_address"),
      ],
      filters: { id: orderIds },
    }),
    query.graph({
      entity: "cart",
      fields: ["created_at", "completed_at", "email", ...items, ...address("shipping_address")],
      filters: { customer_id: customerId },
    }),
    sqlFrom(container)<{ logged_in_at: Date; logged_out_at: Date | null }>(
      `select created_at as logged_in_at, ended_at as logged_out_at from customer_session
       where customer_id = ? order by created_at`,
      [customerId],
    ),
    privacyOf(container).consentHistory([customerId, ...guestIds]),
    container
      .resolve<MessagesModuleService>(MESSAGES_MODULE)
      .messagesTo(contacts.map(messageReceiverHash)),
    sqlFrom(container)<{ number: string; placed_at: Date; status: string }>(
      `select display_id::text as number, created_at as placed_at, status from "order"
       where id = any(?) order by display_id`,
      [asGuest],
    ),
  ])

  const [account] = customers.data as unknown as (Record<string, unknown> & {
    addresses: Address[]
  })[]
  return {
    made_at: new Date().toISOString(),
    amounts_in: "INR",
    account: {
      first_name: account?.first_name ?? null,
      last_name: account?.last_name ?? null,
      company: account?.company_name ?? null,
      email,
      phone,
      since: account?.created_at ?? null,
    },
    addresses: (account?.addresses ?? []).map(addressOf),
    orders: (orders.data as unknown as Record<string, any>[]).map((order) => ({
      number: String(order.display_id),
      placed_at: order.created_at,
      status: order.status,
      email: order.email,
      total: rupees(order.total),
      items: linesOf(order.items),
      delivery_address: addressOf(order.shipping_address),
      billing_address: addressOf(order.billing_address),
    })),
    carts: (carts.data as unknown as Record<string, any>[])
      .filter((cart) => !cart.completed_at)
      .map((cart) => ({
        started_at: cart.created_at,
        email: cart.email,
        items: linesOf(cart.items),
        delivery_address: addressOf(cart.shipping_address),
      })),
    /** Without name, address or pieces: somebody else may have typed this email, also by mistake */
    guest_orders: {
      about:
        "Orders placed without logging in, with your email address. We can't be sure that you placed them. To see the details, use Track order with the order number and the phone number of the order.",
      orders: guestOrders,
    },
    logins: sessions,
    consents,
    messages,
  }
}
