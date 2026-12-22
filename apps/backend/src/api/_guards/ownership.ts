/**
 * The ownership check on every /store route (CLAUDE.md rule 7; PRD §12, T34; docs/adr/0015). It runs before the
 * route. Something that isn't yours and something that doesn't exist get the same answer, so nobody can find out
 * which ids are real.
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { opensOrder } from "../../auth/order-access"
import { sqlFrom, type Sql } from "../../lib/db"
import { reportBlocked } from "../../lib/security-log"
import { clientIp } from "../_lib"
import { findAccess, type FoundAccess, type Kind, type OwnedId } from "./access"

/** The pass a guest gets for one order (src/auth/order-access.ts) */
export const ORDER_TOKEN_HEADER = "x-order-token"
/** After buying, a guest's cart can still be opened this long, e.g. when the bank's page sends them back. */
export const BOUGHT_CART_MINUTES = 30

type Visitor = { sql: Sql; customerId: string | null; orderToken: string | undefined }
type Answer = "yours" | "foreign" | "unknown"

const customerOf = (req: MedusaRequest): string | null => {
  const login = (req as { auth_context?: { actor_type?: string; actor_id?: string } }).auth_context
  return login?.actor_type === "customer" ? (login.actor_id ?? null) : null
}

/** A customer's cart needs their login. A guest has no login: the random id in their cookie is the key. */
async function checkCart({ sql, customerId }: Visitor, id: string): Promise<Answer> {
  const [cart] = await sql<{ owner: string | null; closed: boolean }>(
    `select case when u.has_account then u.id end as owner,
       coalesce(c.completed_at < now() - interval '${BOUGHT_CART_MINUTES} minutes', false) as closed
     from cart c left join customer u on u.id = c.customer_id
     where c.id = ? and c.deleted_at is null`,
    [id],
  )
  if (!cart) return "unknown"
  if (cart.owner) return cart.owner === customerId ? "yours" : "foreign"
  return cart.closed ? "unknown" : "yours"
}

async function checkOrder(visitor: Visitor, id: string): Promise<Answer> {
  const [order] = await visitor.sql<{ customer_id: string | null }>(
    `select customer_id from "order" where id = ? and deleted_at is null and is_draft_order = false`,
    [id],
  )
  if (!order) return "unknown"
  if (visitor.customerId && order.customer_id === visitor.customerId) return "yours"
  return opensOrder(visitor.orderToken, id) ? "yours" : "foreign"
}

/** `parent`: the first id of the same route, which has already been checked */
const CHECKS: Record<
  Kind,
  (visitor: Visitor, id: string, parent: string | undefined) => Promise<Answer>
> = {
  cart: checkCart,
  order: checkOrder,
  async cart_item({ sql }, id, cartId) {
    const [item] = await sql<{ cart_id: string }>(
      "select cart_id from cart_line_item where id = ? and deleted_at is null",
      [id],
    )
    return !item ? "unknown" : item.cart_id === cartId ? "yours" : "foreign"
  },
  /** Medusa takes any cart's address by its id and shows it; only the cart's own ones are allowed. */
  async cart_address({ sql }, id, cartId) {
    const carts = await sql<{ id: string }>(
      "select id from cart where shipping_address_id = ? or billing_address_id = ?",
      [id, id],
    )
    if (!carts.length) return "unknown"
    return carts.every((cart) => cart.id === cartId) ? "yours" : "foreign"
  },
  async payment_collection(visitor, id) {
    const [link] = await visitor.sql<{ cart_id: string | null; order_id: string | null }>(
      `select (select cart_id from cart_payment_collection
          where payment_collection_id = p.id and deleted_at is null limit 1) as cart_id,
        (select order_id from order_payment_collection
          where payment_collection_id = p.id and deleted_at is null limit 1) as order_id
       from payment_collection p where p.id = ? and p.deleted_at is null`,
      [id],
    )
    if (link?.order_id) return checkOrder(visitor, link.order_id)
    return link?.cart_id ? checkCart(visitor, link.cart_id) : "unknown"
  },
  async payment_session({ sql }, id, collectionId) {
    const [session] = await sql<{ payment_collection_id: string }>(
      "select payment_collection_id from payment_session where id = ? and deleted_at is null",
      [id],
    )
    if (!session) return "unknown"
    return session.payment_collection_id === collectionId ? "yours" : "foreign"
  },
  async address({ sql, customerId }, id) {
    const [address] = await sql<{ customer_id: string }>(
      "select customer_id from customer_address where id = ? and deleted_at is null",
      [id],
    )
    return !address ? "unknown" : address.customer_id === customerId ? "yours" : "foreign"
  },
}

/** An address is sent as an id, as an object with an id, or as a new address without one. */
function readId({ from, name, kind }: OwnedId, req: MedusaRequest, found: FoundAccess): unknown {
  if (from === "params") return found.params[name]
  const source = (from === "query" ? req.query : req.body) as Record<string, unknown> | undefined
  const value = source?.[name]
  return kind === "cart_address" && value && typeof value === "object"
    ? (value as { id?: unknown }).id
    : value
}

export const sayNotFound = (res: MedusaResponse): void => {
  res.setHeader("Cache-Control", "no-store")
  res.status(404).json({ type: "not_found", message: "Not found" })
}

export async function guardOwnership(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  if (req.method === "OPTIONS") return next()
  // Express moves the matched part of the address from req.path to req.baseUrl
  const found = findAccess(req.method, `${req.baseUrl}${req.path}`)
  if (!found || "closed" in found.access) return sayNotFound(res)
  const { access, route } = found
  if ("open" in access) return next()

  // Nothing personal may stay in a cache between us and the visitor
  res.setHeader("Cache-Control", "private, no-store")
  const customerId = customerOf(req)
  if ("login" in access && !customerId) {
    res.status(401).json({ type: "unauthorized", message: "Please log in first." })
    return
  }
  const header = req.headers[ORDER_TOKEN_HEADER]
  const visitor: Visitor = {
    sql: sqlFrom(req.scope),
    customerId,
    orderToken: typeof header === "string" ? header : undefined,
  }
  for (const wanted of access.owns ?? []) {
    const value = readId(wanted, req, found)
    if (wanted.optional && (value === undefined || value === null)) continue
    const answer =
      typeof value === "string"
        ? await CHECKS[wanted.kind](visitor, value, found.params.id)
        : "unknown"
    if (answer === "yours") continue
    reportBlocked(req, {
      route,
      kind: wanted.kind,
      answer,
      customerId,
      ip: clientIp(req),
      // An old cart cookie after a logout or a purchase is normal, not an attack
      suspicious: wanted.kind !== "cart" || (answer === "foreign" && customerId !== null),
    })
    return sayNotFound(res)
  }
  next()
}
