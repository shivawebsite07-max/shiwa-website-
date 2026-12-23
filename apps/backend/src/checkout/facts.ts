/** Collects what the checkout rules need about a cart, from the database, and applies them (Task 5.4). The amount comes from totals.ts. */
import type { Sql } from "../lib/db"
import type { Paise } from "../lib/money"
import { readSetting } from "../settings"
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

export type Decided = {
  decision: CheckoutDecision
  tax_identity: TaxIdentity | null
}

/** Applies the rules to a cart whose amount is known: pieces after the coupon, delivery and gift wrap. */
export async function decideCheckout(
  sql: Sql,
  cartId: string,
  cart: { total_paise: Paise; pincode: string | null; weight_g: number },
  { ip, payment }: { ip: string; payment: CheckoutFacts["payment"] },
): Promise<Decided> {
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
  const [courier, history, recent_orders, tried] = await Promise.all([
    serviceabilityFrom(shipping).check(cart.pincode ?? "", cart.weight_g, true),
    codHistory(sql, buyer?.customer_id ?? null, phones),
    recentOrders(sql, cartId, place, ip),
    place?.phone ? triedBlockedPincode(sql, place.phone) : false,
  ])
  const facts: CheckoutFacts = {
    total_paise: cart.total_paise,
    pincode: cart.pincode,
    courier,
    payment,
    // TODO(Task 6.8): count earlier cash orders. There are none yet, so each one is a first one.
    customer: { ...history, previous_cod_orders: 0 },
    recent_orders,
    tried_blocked_pincode: tried,
    tax_identity: tax_identity?.kind ?? null,
  }
  return { decision: evaluateCheckoutRules(facts, rules), tax_identity }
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
