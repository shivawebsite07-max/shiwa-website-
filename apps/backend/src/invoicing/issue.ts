/**
 * Writes the invoice of an order, once (Task 8.1; AD-05, OP-03; PRD §13, §20; ADR 0040): for a paid order when it is confirmed, for a cash order when
 * it is packed. Its number is taken in the same transaction, so there is never a number without an invoice; the database checks that too.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import type { BuyerAddress } from "../checkout/buyer"
import type { Snapshot } from "../checkout/snapshot"
import { inTransaction, sqlFrom, type Sql, type SqlValue } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { letterId } from "../lib/letter-id"
import { alertOwner } from "../lib/owner-alerts"
import { RestList } from "../lib/rest-list"
import { invoiceNumberText, reserveInvoiceNumber, type Clock } from "../orders/books"
import { orderNumber } from "../orders/find-for-tracking"
import { readSetting } from "../settings"
import { buildInvoice, InvoiceProblem, type InvoiceDraft } from "./build"

/** One row. The names of the columns are ours, never from outside */
export const insertRow = <Row = { id: string }>(
  sql: Sql,
  table: string,
  row: Record<string, SqlValue>,
  returning = "id",
): Promise<Row[]> =>
  sql<Row>(
    `insert into ${table} (${Object.keys(row).join(", ")}) values (${Object.keys(row)
      .map(() => "?")
      .join(", ")}) returning ${returning}`,
    Object.values(row),
  )

type Order = {
  snapshot: Snapshot
  number: number
  ordered_at: Date
  method: "online" | "cod"
  tax_identity: "pan" | "form97" | null
  shipping: BuyerAddress | null
  billing: BuyerAddress | null
}
const address = (alias: string) =>
  `case when ${alias}.id is not null then json_build_object('first_name', ${alias}.first_name, 'last_name', ${alias}.last_name, 'address_1', ${alias}.address_1,
     'address_2', ${alias}.address_2, 'city', ${alias}.city, 'province', ${alias}.province, 'postal_code', ${alias}.postal_code) end`

const orderOf = async (sql: Sql, orderId: string): Promise<Order | undefined> =>
  (
    await sql<Order>(
      `select a.snapshot, o.display_id as number, coalesce(s.placed_at, o.created_at) as ordered_at, s.payment_method as method, t.kind as tax_identity,
         ${address("d")} as shipping, ${address("b")} as billing
       from order_ops s join checkout_attempt a on a.id = s.attempt_id join "order" o on o.id = s.order_id
       left join order_address d on d.id = o.shipping_address_id left join order_address b on b.id = o.billing_address_id
       left join tax_identity t on t.cart_id = s.cart_id and t.deleted_at is null where s.order_id = ?`,
      [orderId],
    )
  )[0]

/**
 * Call it last in the transaction: others wait for the next number until that ends. An order that has its invoice keeps it. Throws `InvoiceProblem`
 * before it has written anything when the order can't have one.
 */
export async function issueInvoice(
  sql: Sql,
  orderId: string,
  clock: Clock = () => new Date(),
): Promise<string> {
  const [known] = await sql<{ id: string }>("select id from invoice where order_id = ?", [orderId])
  if (known) return known.id
  const [order, shop, checks] = [
    await orderOf(sql, orderId),
    await readSetting(sql, "invoice"),
    await readSetting(sql, "order_checks"),
  ]
  if (!order) throw new InvoiceProblem("The order has nothing that an invoice can be written from")
  const { lines, seller, buyer, ship_to, ...amounts } = draftOf(order, {
    shop,
    ewayAbovePaise: checks.eway_bill_threshold_paise,
  })

  const taken = await reserveInvoiceNumber(sql, orderId, clock)
  const id = letterId("inv")
  await insertRow(sql, "invoice", {
    id,
    order_id: orderId,
    series: taken.series,
    number: taken.number,
    number_text: invoiceNumberText(taken.series, taken.number),
    issued_at: taken.at,
    order_number: orderNumber(order.number),
    ordered_at: order.ordered_at,
    seller: JSON.stringify(seller),
    buyer: JSON.stringify(buyer),
    ship_to: ship_to && JSON.stringify(ship_to),
    payment_method: order.method,
    tax_identity: order.tax_identity,
    ...amounts,
  })
  for (const line of lines) {
    await insertRow(sql, "invoice_line", { id: letterId("invl"), invoice_id: id, ...line })
  }
  return id
}

function draftOf(
  { snapshot, shipping, billing }: Order,
  more: Pick<Parameters<typeof buildInvoice>[0], "shop" | "ewayAbovePaise">,
): InvoiceDraft {
  try {
    return buildInvoice({ snapshot, shipping, billing, ...more })
  } catch (error) {
    if (error instanceof InvoiceProblem) throw error
    // An order with something that nobody thought of. It must not stop somebody who has paid
    throw new InvoiceProblem(errorNote(error))
  }
}

/**
 * For the confirmation of a payment: whoever has paid gets their order, also when its invoice can't be written yet, or when the database refuses it.
 * `writeMissingInvoices` tries again every minute and tells the owner.
 */
export async function issueInvoiceIfPossible(sql: Sql, orderId: string): Promise<void> {
  await sql("savepoint invoice")
  try {
    await issueInvoice(sql, orderId)
    // These would only be checked when the whole order is saved, and would take it with them
    await sql("set constraints invoice_sums, invoice_line_sums, invoice_number_used immediate")
    await sql("release savepoint invoice")
  } catch {
    await sql("rollback to savepoint invoice")
  }
}

/** Paid when it was placed, or packed: from then on an order has an invoice. Usually there are none without */
const MISSING = `s.placed_at is not null and not exists (select 1 from invoice i where i.order_id = s.order_id)
  and (s.payment_method = 'online' or exists (select 1 from order_ops_history h where h.order_id = s.order_id and h.to_status = 'packed'))`

/** Which of these orders should have an invoice and have none */
export const withoutInvoice = (sql: Sql, orderIds: readonly string[]): Promise<{ id: string }[]> =>
  sql<{ id: string }>(
    `select s.order_id as id from order_ops s where s.order_id = any(?) and ${MISSING}`,
    [[...orderIds]],
  )

/** False: another run was faster, and the order has its invoice */
const writeMissing = (container: MedusaContainer, orderId: string): Promise<boolean> =>
  inTransaction(container, async (sql) => {
    // The other run holds the order until it is done
    await sql("select 1 from order_ops where order_id = ? for update", [orderId])
    const [there] = await sql("select 1 from invoice where order_id = ?", [orderId])
    if (there) return false
    await issueInvoice(sql, orderId)
    return true
  })

const failed = new RestList()
/** Every minute, and for the orders from before Task 8.1, which have a number but no invoice. Returns how many were written. */
export async function writeMissingInvoices(
  container: MedusaContainer,
  { stopAt = Date.now() + 10_000 } = {},
): Promise<number> {
  const rows = await sqlFrom(container)<{ id: string }>(
    // In the order of their numbers; those without one at the end
    `select s.order_id as id from order_ops s left join invoice_number n on n.order_id = s.order_id where ${MISSING}
       and s.order_id <> all(?) order by n.series nulls last, n.number, s.placed_at limit 200`,
    [failed.resting()],
  )
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  let written = 0
  for (const { id } of rows) {
    if (Date.now() >= stopAt) break
    try {
      if (await writeMissing(container, id)) written += 1
      failed.done(id)
    } catch (error) {
      failed.failedAgain(id)
      logger.error(`Order ${id} has no invoice: ${errorNote(error)}`)
      await alertOwner(logger, {
        severity: "critical",
        key: `invoice:missing:${id}`,
        title: "An order has no invoice yet",
        details: `Order ${id}. ${error instanceof InvoiceProblem ? error.message : "The shop could not write it"}. It can't be packed before that. Please follow runbook 12.`,
      })
    }
  }
  if (written > 0) logger.info(`Invoices: ${written} written afterwards`)
  return written
}
