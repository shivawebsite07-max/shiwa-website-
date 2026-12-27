/** A customer's copy of their data (right of access, PRD §20; Task 4.5). */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { codHistory } from "../checkout/cod-blocks"
import { RETURNED } from "../checkout/gateway-payments"
import { creditStatement } from "../checkout/store-credit"
import { sqlFrom } from "../lib/db"
import { shownStatus, type OrderStatus } from "../orders/moves"
import { assertPaise, fromMedusaAmount, fromPaise, type MedusaAmount } from "../lib/money"
import { messageReceiverHash } from "../messaging/queue"
import { MESSAGES_MODULE } from "../modules/messages"
import type MessagesModuleService from "../modules/messages/service"
import { returnsForExport } from "../returns/personal"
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

  const [
    customers,
    orders,
    carts,
    sessions,
    consents,
    messages,
    states,
    pans,
    cod,
    coupons,
    cards,
    payments,
    received,
    credit,
    accounts,
    returns,
    documents,
  ] = await Promise.all([
    query.graph({
      entity: "customer",
      fields: ["first_name", "last_name", "company_name", "created_at", ...address("addresses")],
      filters: { id: customerId },
    }),
    query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "created_at",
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
    // Our own status of every order; for guest orders this is all that is shown
    sqlFrom(container)<{ id: string; number: string; placed_at: Date; status: OrderStatus }>(
      `select o.id, o.display_id::text as number, o.created_at as placed_at, s.status from "order" o join order_ops s on s.order_id = o.id
       where o.id = any(?) order by o.display_id`,
      [[...orderIds, ...asGuest]],
    ),
    sqlFrom(container)<{ kind: string; masked: string | null; given_at: Date }>(
      `select t.kind, t.masked, t.updated_at as given_at from tax_identity t
       left join cart c on c.id = t.cart_id left join order_cart l on l.cart_id = t.cart_id
       where c.customer_id = ? or l.order_id = any(?) order by t.updated_at`,
      [customerId, orderIds],
    ),
    codHistory(
      sqlFrom(container),
      customerId,
      contacts.filter((contact) => !contact.includes("@")),
    ),
    sqlFrom(container)<{ code: string; ordered: boolean; chosen_at: Date }>(
      `select p.code, l.order_id is not null as ordered, h.created_at as chosen_at from cart_coupon h
       join promotion p on p.id = h.promotion_id left join cart c on c.id = h.cart_id
       left join order_cart l on l.cart_id = h.cart_id
       where c.customer_id = ? or h.customer_id = ? or l.order_id = any(?) order by h.created_at`,
      [customerId, customerId, orderIds],
    ),
    sqlFrom(container)<{ message: string | null; written_at: Date }>(
      `select g.message, g.updated_at as written_at from cart_gift_wrap g
       left join cart c on c.id = g.cart_id left join order_cart l on l.cart_id = g.cart_id
       where c.customer_id = ? or l.order_id = any(?) order by g.updated_at`,
      [customerId, orderIds],
    ),
    sqlFrom(container)<{
      started_at: Date
      method: string
      amount: string
      email: string | null
      delivery_address: Address | null
      billing_address: Address | null
    }>(
      `select a.created_at as started_at, a.method, a.amount_paise::text as amount, a.buyer->>'email' as email,
         a.buyer->'shipping_address' as delivery_address, a.buyer->'billing_address' as billing_address
       from checkout_attempt a join checkout_hold h on h.id = a.hold_id
       where (h.customer_id = ? or h.order_id = any(?)) and a.buyer is not null order by a.created_at`,
      [customerId, orderIds],
    ),
    sqlFrom(container)<{ noted_at: Date; amount: string; method: string | null; back: boolean }>(
      `select p.created_at as noted_at, p.amount_paise::text as amount, p.method, p.outcome in ${RETURNED} as back
       from gateway_payment p join checkout_hold h on h.id = p.hold_id
       where h.customer_id = ? or h.order_id = any(?) order by p.created_at`,
      [customerId, orderIds],
    ),
    creditStatement(sqlFrom(container), customerId),
    sqlFrom(container)<{ kind: string; masked: string; given_at: Date }>(
      `select p.kind, p.masked, p.updated_at as given_at from payout_account p join refund_request r on r.id = p.refund_request_id
       where r.order_id = any(?) order by p.updated_at`,
      [orderIds],
    ),
    returnsForExport(sqlFrom(container), orderIds),
    // Also after a deletion these stay, so the customer sees exactly what is in them
    sqlFrom(container)<{
      kind: string
      number: string
      issued_at: Date
      total: string
      buyer: object
      ship_to: object | null
    }>(
      `select 'invoice' as kind, number_text as number, issued_at, total_paise::text as total, buyer, ship_to from invoice where order_id = any(?)
       union all select 'credit_note', c.number_text, c.issued_at, c.total_paise::text, i.buyer, null
         from credit_note c join invoice i on i.id = c.invoice_id where c.order_id = any(?) order by issued_at, number`,
      [orderIds, orderIds],
    ),
  ])

  const statusOf = (id: string) => {
    const state = states.find((one) => one.id === id)
    return state ? shownStatus(state.status) : null
  }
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
      status: statusOf(order.id),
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
      orders: states
        .filter(({ id }) => asGuest.includes(id))
        .map(({ number, placed_at, status }) => ({
          number,
          placed_at,
          status: shownStatus(status),
        })),
    },
    /** Only for orders above ₹2 lakh. Shown in part, in case this file gets into the wrong hands. */
    pan: pans,
    cash_on_delivery: { blocked_by_staff: cod.cod_blocked, refused_parcels: cod.refusals },
    coupons,
    gift_cards: cards,
    /** Money that arrived. `sent_back`: it came twice, or too late */
    payments: received.map(({ amount, back, ...one }) => ({
      ...one,
      amount: fromPaise(assertPaise(Number(amount))),
      sent_back: back,
    })),
    store_credit: {
      balance: fromPaise(credit.balance_paise),
      lines: credit.lines.map(({ amount_paise, number, reason, at, expires_at }) => ({
        amount: fromPaise(amount_paise),
        order: number === null ? null : String(number),
        reason,
        at,
        expires_at,
      })),
    },
    /** Where money for a cash order goes. Shown in part, and deleted as soon as it is paid */
    refund_accounts: accounts,
    returns,
    /** GST invoices and credit notes. The law makes us keep them for about 7 years */
    tax_documents: documents.map(({ total, ...one }) => ({
      ...one,
      total: fromPaise(assertPaise(Number(total))),
    })),
    /** Every time Pay was tapped, with what it was for */
    started_payments: payments.map(({ amount, delivery_address, billing_address, ...one }) => ({
      ...one,
      amount: fromPaise(assertPaise(Number(amount))),
      delivery_address: addressOf(delivery_address),
      billing_address: addressOf(billing_address),
    })),
    logins: sessions,
    consents,
    messages,
  }
}
