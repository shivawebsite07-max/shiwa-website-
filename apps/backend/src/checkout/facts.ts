/** Collects what the checkout rules need about a cart, from the database, and applies them (Task 5.4). */
import type { Sql } from "../lib/db"
import { fromMedusaAmount, roundMedusaAmount, type Paise } from "../lib/money"
import { readSetting } from "../settings"
import { deliveryFee } from "../shipping/options"
import { cartParcel } from "../shipping/parcel"
import { serviceabilityFrom } from "../shipping/serviceability"
import { codHistory } from "./cod-blocks"
import {
  codProblemAt,
  evaluateCheckoutRules,
  type CheckoutDecision,
  type CheckoutFacts,
  type CheckoutRules,
} from "./rules"
import { placeOf, recentOrders, triedBlockedPincode } from "./signals"
import { taxIdentityOf, type TaxIdentity } from "./tax-identity"

export async function readCheckoutRules(sql: Sql): Promise<CheckoutRules> {
  const [cod, order_checks, switches] = await Promise.all([
    readSetting(sql, "cod"),
    readSetting(sql, "order_checks"),
    readSetting(sql, "switches"),
  ])
  return { cod, order_checks, switches }
}

/** The chosen delivery, or the standard fee while nothing is chosen */
async function deliveryCost(sql: Sql, cartId: string, standard: Paise): Promise<Paise> {
  const chosen = await sql<{ amount: string; discount: string }>(
    `select m.amount::text, coalesce((select sum(a.amount) from cart_shipping_method_adjustment a
         where a.shipping_method_id = m.id and a.deleted_at is null), 0)::text as discount
     from cart_shipping_method m where m.cart_id = ? and m.deleted_at is null`,
    [cartId],
  )
  if (!chosen.length) return standard
  return chosen.reduce(
    (sum, { amount, discount }) =>
      sum + Math.max(fromMedusaAmount(amount) - roundMedusaAmount(discount), 0),
    0,
  )
}

export type CheckedCart = {
  facts: CheckoutFacts
  decision: CheckoutDecision
  tax_identity: TaxIdentity | null
}

/** Null for an unknown cart. TODO(Task 5.6): the total comes from computeCheckoutTotals. */
export async function checkCart(
  sql: Sql,
  cartId: string,
  { ip, payment }: { ip: string; payment: CheckoutFacts["payment"] },
): Promise<CheckedCart | null> {
  const parcel = await cartParcel(sql, cartId)
  if (!parcel) return null
  const [rules, shipping, place, tax_identity, [buyer]] = await Promise.all([
    readCheckoutRules(sql),
    readSetting(sql, "shipping"),
    placeOf(sql, cartId),
    taxIdentityOf(sql, cartId),
    sql<{ customer_id: string | null; phone: string | null }>(
      `select c.customer_id, u.phone from cart c
       left join customer u on u.id = c.customer_id and u.has_account where c.id = ?`,
      [cartId],
    ),
  ])
  const phones = [place?.phone, buyer?.phone].flatMap((phone) => (phone ? [phone] : []))
  const [delivery, courier, history, recent_orders, tried] = await Promise.all([
    deliveryCost(
      sql,
      cartId,
      deliveryFee("standard", parcel.subtotal_paise, shipping, parcel.free_by_coupon),
    ),
    serviceabilityFrom(shipping).check(parcel.pincode ?? "", parcel.weight_g, true),
    codHistory(sql, buyer?.customer_id ?? null, phones),
    recentOrders(sql, cartId, place, ip),
    place?.phone ? triedBlockedPincode(sql, place.phone) : false,
  ])
  const facts: CheckoutFacts = {
    total_paise: parcel.empty ? 0 : parcel.subtotal_paise + delivery,
    pincode: parcel.pincode,
    courier,
    payment,
    // TODO(Phase 6): count earlier cash orders. There are none yet, so each one is a first one.
    customer: { ...history, previous_cod_orders: 0 },
    recent_orders,
    tried_blocked_pincode: tried,
    tax_identity: tax_identity?.kind ?? null,
  }
  return { facts, decision: evaluateCheckoutRules(facts, rules), tax_identity }
}

/** For the pincode check on product pages (PD-09); the order's amount and customer are judged at checkout. */
export async function codPossibleAt(sql: Sql, pincode: string, weightG: number): Promise<boolean> {
  const [rules, shipping] = await Promise.all([
    readCheckoutRules(sql),
    readSetting(sql, "shipping"),
  ])
  const courier = await serviceabilityFrom(shipping).check(pincode, weightG, true)
  return codProblemAt(pincode, courier, rules) === null
}
