/**
 * Steps C4 and C5 (Task 6.5; ADR 0024, 3.3; ADR 0028): Medusa's order, made from the snapshot with the ids that were chosen at Pay, and
 * Medusa's record of the payment. Each part looks first whether it is there already, so this can stop anywhere and be done again.
 *
 * Until step C6 the order is a draft, which Medusa and our own lists leave out. Medusa's `completeCartWorkflow` isn't used: it sends the
 * money back when anything goes wrong.
 */
import type { MedusaContainer, UpdateOrderDTO } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { creditPayment } from "../ledger/types"
import type { Sql } from "../lib/db"
import { fromMedusaAmount, toMedusaAmount, type MedusaAmount, type Paise } from "../lib/money"
import { ratesFor } from "../modules/gst"
import type { GstLine } from "../tax/gst"
import type { Attempt } from "./attempts"
import type { Hold, HoldLine } from "./holds"
import { creditIn, type AttemptBuyer, type Snapshot } from "./snapshot"
import { TryLater } from "./try-later"

export type ToOrder = {
  hold: Hold
  lines: readonly HoldLine[]
  attempt: Attempt
  snapshot: Snapshot
  buyer: AttemptBuyer
}

/**
 * The id of the order line for each line of the snapshot. Usually it is in the snapshot. A hold that was made again for a late payment has
 * lines of its own with the same pieces (ADR 0024, 3.4).
 */
export function lineIds(snapshot: Snapshot, held: readonly HoldLine[]): Map<string, string> {
  const left = [...held]
  const take = (fits: (line: HoldLine) => boolean): string | undefined => {
    const at = left.findIndex(fits)
    return at < 0 ? undefined : left.splice(at, 1)[0]?.orderLineId
  }
  return new Map(
    snapshot.lines.map((line) => {
      const id =
        take(({ orderLineId }) => orderLineId === line.order_line_id) ??
        take(
          ({ variantId, quantity }) => variantId === line.variant_id && quantity === line.quantity,
        )
      if (!id) throw new Error("The hold doesn't have the pieces of its snapshot")
      return [line.id, id]
    }),
  )
}

/** Medusa's view of the order. The amounts that count are in the snapshot; Medusa's must add up to the same. */
export function medusaOrder({ hold, lines, snapshot, buyer }: ToOrder) {
  const ids = lineIds(snapshot, lines)
  const taxOf = (fits: (line: GstLine) => boolean) => {
    const line = snapshot.gst.lines.find(fits)
    return line
      ? ratesFor(line.gst_rate_bp, snapshot.gst.supply).map(({ rate, code, name }) => ({
          rate,
          code,
          description: name,
        }))
      : []
  }
  const takenOff = (code: string, description: string, paise: Paise, more: object = {}) =>
    paise > 0
      ? [{ code, description, amount: toMedusaAmount(paise), is_tax_inclusive: true, ...more }]
      : []
  const extra = (
    kind: GstLine["kind"],
    name: string,
    paise: Paise,
    { always = false, ...more }: { always?: boolean; shipping_option_id?: string } = {},
  ) =>
    paise > 0 || always
      ? [
          {
            name,
            amount: toMedusaAmount(paise),
            is_tax_inclusive: true,
            data: { kind },
            tax_lines: taxOf((line) => line.kind === kind),
            ...more,
          },
        ]
      : []
  const { gift_message: _, ...person } = buyer
  const option = snapshot.shipping_option_id
  return {
    id: hold.orderId,
    status: "draft",
    is_draft_order: true,
    currency_code: "inr",
    region_id: snapshot.region_id,
    sales_channel_id: snapshot.sales_channel_id,
    ...person,
    metadata: { source: snapshot.source },
    items: snapshot.lines.map((line) => ({
      id: ids.get(line.id),
      title: line.title,
      subtitle: line.details.variant_title,
      thumbnail: line.details.thumbnail,
      quantity: line.quantity,
      product_id: line.details.product_id,
      product_title: line.title,
      product_handle: line.details.handle,
      variant_id: line.variant_id,
      variant_sku: line.details.sku,
      variant_title: line.details.variant_title,
      requires_shipping: line.details.requires_shipping,
      unit_price: toMedusaAmount(line.unit_price_paise),
      is_tax_inclusive: true,
      tax_lines: taxOf(({ id }) => id === line.id),
      adjustments: [
        ...takenOff(
          snapshot.coupon?.code ?? "coupon",
          "Coupon",
          line.coupon_paise,
          snapshot.coupon_id ? { promotion_id: snapshot.coupon_id } : {},
        ),
        ...takenOff("online-saving", "Saving for paying online", line.saving_paise),
      ],
    })),
    // Delivery first and always: Medusa's shipping looks for its option
    shipping_methods: [
      ...extra("shipping", snapshot.chosen_delivery?.label ?? "Delivery", snapshot.shipping_paise, {
        always: true,
        ...(option ? { shipping_option_id: option } : {}),
      }),
      ...extra("gift_wrap", "Gift wrap", snapshot.gift_wrap_paise),
      ...extra("cod_fee", "Cash on delivery fee", snapshot.cod_fee_paise),
    ],
  }
}

type OrderInput = Parameters<ReturnType<typeof ordersOf>["createOrders"]>[0]
const ordersOf = (container: MedusaContainer) => container.resolve(Modules.ORDER)

/** C4. Returns what Medusa says the order costs. */
export async function makeOrder(
  container: MedusaContainer,
  sql: Sql,
  wanted: ToOrder,
): Promise<Paise> {
  const [there] = await sql(`select id from "order" where id = ?`, [wanted.hold.orderId])
  // The ids aren't in Medusa's types, but it keeps them (ADR 0024, E9; test N9)
  if (!there) await ordersOf(container).createOrders(medusaOrder(wanted) as unknown as OrderInput)
  const order = await ordersOf(container).retrieveOrder(wanted.hold.orderId, {
    select: ["id", "total"],
    relations: ["items", "shipping_methods"],
  })
  return fromMedusaAmount(order.total as MedusaAmount)
}

/** C5 for an online payment. Medusa's provider asks Razorpay and finds the money captured. */
export async function recordPayment(
  container: MedusaContainer,
  sql: Sql,
  { hold, attempt }: ToOrder,
): Promise<void> {
  if (!attempt.sessionId) throw new Error(`Attempt ${attempt.id} has no payment session`)
  const payment = await container
    .resolve(Modules.PAYMENT)
    .authorizePaymentSession(attempt.sessionId, {})
  if (!payment) throw new TryLater("Medusa doesn't see the payment yet")
  const [capture] = await sql<{ id: string }>(
    "select id from capture where payment_id = ? and deleted_at is null",
    [payment.id],
  )
  if (!capture) throw new Error(`Medusa has no capture for attempt ${attempt.id}`)
  await linkOrder(container, {
    [Modules.ORDER]: { order_id: hold.orderId },
    [Modules.PAYMENT]: { payment_collection_id: payment.payment_collection_id },
  })
  const amount = attempt.amountPaise
  await book(container, sql, hold.orderId, { amount, reference: "capture", id: capture.id })
}

/** C5 for the part that store credit pays, so Medusa doesn't show it as open (Task 7.3) */
export async function recordCredit(
  container: MedusaContainer,
  sql: Sql,
  { hold, snapshot }: ToOrder,
): Promise<void> {
  const amount = creditIn(snapshot)
  if (amount === 0) return
  const id = creditPayment(hold.orderId)
  await book(container, sql, hold.orderId, { amount, reference: "store_credit", id })
}

/** Once per reference */
async function book(
  container: MedusaContainer,
  sql: Sql,
  orderId: string,
  { amount, reference, id }: { amount: Paise; reference: string; id: string },
): Promise<void> {
  const [booked] = await sql(
    "select id from order_transaction where order_id = ? and reference_id = ? and deleted_at is null",
    [orderId, id],
  )
  if (booked) return
  await ordersOf(container).addOrderTransactions({
    order_id: orderId,
    amount: toMedusaAmount(amount),
    currency_code: "inr",
    reference,
    reference_id: id,
  })
}

/** C5 for every order: from now on coupon, PAN, gift wrap and order checks find it through its cart. */
export async function linkToCart(
  container: MedusaContainer,
  { hold, snapshot }: ToOrder,
): Promise<void> {
  const order = { [Modules.ORDER]: { order_id: hold.orderId } }
  await linkOrder(container, { ...order, [Modules.CART]: { cart_id: hold.cartId } })
  if (snapshot.coupon_id) {
    await linkOrder(container, {
      ...order,
      [Modules.PROMOTION]: { promotion_id: snapshot.coupon_id },
    })
  }
}

const linkOrder = async (
  container: MedusaContainer,
  link: Record<string, Record<string, string>>,
) => {
  await container.resolve(ContainerRegistrationKeys.LINK).create(link)
}

/** The order counts: it isn't a draft any more, so lists, tracking and staff see it. */
export async function showOrder(container: MedusaContainer, sql: Sql, orderId: string) {
  const [draft] = await sql(`select 1 from "order" where id = ? and is_draft_order`, [orderId])
  if (!draft) return
  const shown = [{ id: orderId, status: "pending", is_draft_order: false }]
  await ordersOf(container).updateOrders(shown as unknown as UpdateOrderDTO[])
}
