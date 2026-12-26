/**
 * The one coupon of a cart: chosen, looked at again after every change, and held while the customer pays (Task 5.5;
 * CT-03, T08, T35; docs/adr/0022).
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { phoneHash } from "../checkout/signals"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import type { Paise } from "../lib/money"
import { getSetting, onlinePaymentPossible, readSetting } from "../settings"
import { readCoupons } from "./coupons"
import {
  buyerOf,
  cartFacts,
  cartLines,
  couponFacts,
  linesFor,
  orderedBefore,
  usesOf,
  type Buyer,
  type CartFacts,
} from "./facts"
import {
  NO_EFFECT,
  PHONE_NEEDED,
  UNKNOWN_COUPON,
  couponProblem,
  discountIsRight,
  onlineSaving,
  onlineSavingText,
  showCoupon,
  withinReach,
  type Coupon,
  type CouponFacts,
  type CouponProblem,
  type ShownCoupon,
} from "./rules"

type Payment = CouponFacts["payment"]
export type Chosen = {
  coupon: Coupon
  problem: CouponProblem | null
  /** It has ended, but this cart began to pay before that */
  kept: boolean
  /** What Medusa has saved as the discount belongs to this coupon and to the pieces as they are now */
  settled: boolean
  facts: CartFacts
}

/** What can happen to a coupon while a customer pays, without them doing anything */
const ENDED: CouponProblem["code"][] = ["unknown", "expired", "limit_reached"]

/** The coupon of a cart and whether it still fits. Null when there is none. */
export async function chosenCoupon(
  sql: Sql,
  cartId: string,
  payment: Payment,
): Promise<Chosen | null> {
  const [row] = await sql<{ promotion_id: string; held: boolean }>(
    "select promotion_id, coalesce(held_until > now(), false) as held from cart_coupon where cart_id = ?",
    [cartId],
  )
  const [coupon] = row ? await readCoupons(sql, { promotion_id: row.promotion_id }) : []
  if (!coupon) return null
  const facts = await cartFacts(sql, cartId, payment)
  const problem = couponProblem(coupon, await couponFacts(sql, cartId, coupon, facts))
  const kept = row?.held === true && problem !== null && ENDED.includes(problem.code)
  const fits = await linesFor(sql, coupon, facts.lines)
  const settled = discountIsRight(
    problem === null || kept ? coupon : null,
    facts.lines.map((line) => ({ ...line, fits: fits.has(line.id) })),
  )
  return { coupon, facts, problem: kept ? null : problem, kept, settled }
}

/** Lets Medusa work out the cart again: our hook tells it which coupon fits, our delivery fee follows. */
async function refreshCart(container: MedusaContainer, cartId: string): Promise<void> {
  await updateCartPromotionsWorkflow(container).run({
    input: { cart_id: cartId, promo_codes: [], force_refresh_payment_collection: true },
  })
}

export async function assertOpen(sql: Sql, cartId: string): Promise<void> {
  const [cart] = await sql<{ done: boolean }>(
    "select completed_at is not null as done from cart where id = ? and deleted_at is null",
    [cartId],
  )
  if (!cart) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cart was not found")
  if (cart.done) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order has already been placed.")
  }
}

/**
 * Uses this coupon instead of an earlier one. A coupon that doesn't fit changes nothing. Call it and `removeCoupon` with the lock of the cart
 * (`withCartLock`), so that it never happens in the middle of a payment that starts.
 */
export async function chooseCoupon(
  container: MedusaContainer,
  cartId: string,
  code: string,
): Promise<CouponProblem | null> {
  const sql = sqlFrom(container)
  await assertOpen(sql, cartId)
  const [coupon] = await readCoupons(sql, { code })
  if (!coupon) return UNKNOWN_COUPON
  const facts = await cartFacts(sql, cartId, null)
  const problem = couponProblem(coupon, await couponFacts(sql, cartId, coupon, facts))
  if (problem) return problem
  const [before] = await sql<{ promotion_id: string }>(
    "select promotion_id from cart_coupon where cart_id = ?",
    [cartId],
  )
  const undo = () =>
    before
      ? save(sql, cartId, before.promotion_id)
      : sql("delete from cart_coupon where cart_id = ?", [cartId])
  await save(sql, cartId, coupon.promotion_id)
  try {
    await refreshCart(container, cartId)
  } catch (error) {
    // The customer is told that it didn't work, so the old coupon stays
    await undo()
    throw error
  }
  if (coupon.kind === "free_shipping") return null
  const lines = await cartLines(sql, cartId)
  if (lines.some(({ discount_paise }) => discount_paise > 0)) return null
  // Medusa found nothing to take off: back to how it was
  await undo()
  await refreshCart(container, cartId)
  return NO_EFFECT
}

const save = (sql: Sql, cartId: string, promotionId: string) =>
  sql(
    `insert into cart_coupon (id, cart_id, promotion_id) values (?, ?, ?)
     on conflict (cart_id) where deleted_at is null do update
       set promotion_id = excluded.promotion_id, held_until = null, updated_at = now()`,
    [letterId("ccoup"), cartId, promotionId],
  )

export async function removeCoupon(container: MedusaContainer, cartId: string): Promise<void> {
  const sql = sqlFrom(container)
  await assertOpen(sql, cartId)
  await sql("delete from cart_coupon where cart_id = ?", [cartId])
  await refreshCart(container, cartId)
}

/** First-order coupons with different codes: the same person can't pay with two at once */
async function lockPerson(
  sql: Sql,
  { customer_id, phones }: Pick<Buyer, "customer_id" | "phones">,
): Promise<void> {
  const keys = [...phones.map(phoneHash), ...(customer_id ? [customer_id] : [])]
  for (const key of [...new Set(keys)].sort()) {
    await sql("select pg_advisory_xact_lock(hashtextextended(?, 0))", [key])
  }
}

/**
 * Called when a payment starts (T35). Everybody who wants the last use of a coupon waits here for one row of the
 * database, so only one gets it. It stays theirs as long as their pieces do; an unpaid hold ends by itself.
 */
export async function holdCoupon(
  container: MedusaContainer,
  cartId: string,
  payment: "cod" | "online",
): Promise<CouponProblem | null> {
  const { reservation_minutes } = await getSetting(container, "payment")
  return inTransaction(container, async (sql) => {
    const [locked] = await sql(
      `select t.id from coupon_terms t join cart_coupon c on c.promotion_id = t.promotion_id
       where c.cart_id = ? for update of t`,
      [cartId],
    )
    if (!locked) return null
    const buyer = await buyerOf(sql, cartId)
    await lockPerson(sql, buyer)
    const hash = buyer.phone ? phoneHash(buyer.phone) : null
    const chosen = await chosenCoupon(sql, cartId, payment)
    if (!chosen) return null
    const { coupon } = chosen
    const personal = coupon.first_order_only || coupon.per_customer_limit !== null
    const problem = chosen.problem ?? (personal && !hash ? PHONE_NEEDED : null)
    await sql(
      // One that has ended isn't held any longer than it was
      `update cart_coupon set held_until =
           case when ? then held_until when ? then now() + make_interval(mins => ?) end,
         customer_id = ?, phone_hash = ?, updated_at = now() where cart_id = ?`,
      [chosen.kept, problem === null, reservation_minutes, buyer.customer_id, hash, cartId],
    )
    return problem
  })
}

/**
 * A payment has arrived after the coupon was free for others again (T35, ADR 0033). True: its limit was reached in other carts since. Only the
 * limits count here: a coupon that has ended or was switched off still belongs to whoever saw its discount. Call it in the transaction that
 * accepts the payment: it waits for the same row as `holdCoupon`, so two of them never both get the last use.
 */
export async function couponUsedUp(
  sql: Sql,
  cartId: string,
  promotionId: string,
  who: Pick<Buyer, "customer_id" | "email" | "phone">,
): Promise<boolean> {
  await sql("select id from coupon_terms where promotion_id = ? for update", [promotionId])
  const accounts = await sql<{ phone: string }>(
    "select phone from customer where id = ? and has_account and phone is not null",
    [who.customer_id],
  )
  const phones = [who.phone, ...accounts.map(({ phone }) => phone)].flatMap((one) => one ?? [])
  const buyer = { ...who, phones }
  await lockPerson(sql, buyer)
  const [coupon] = await readCoupons(sql, { promotion_id: promotionId })
  // Deleted: nobody else can use it any more
  if (!coupon) return false
  const { uses, own, first } = await usesOf(sql, cartId, promotionId, buyer)
  const { total_limit, per_customer_limit, first_order_only } = coupon
  return (
    (total_limit !== null && uses >= total_limit) ||
    (per_customer_limit !== null && own >= per_customer_limit) ||
    (first_order_only && (first > 0 || (await orderedBefore(sql, buyer))))
  )
}

/**
 * The pieces of this cart were given back (Task 6.4). The cart keeps the coupon, but others can use it now. Not while the cart has another
 * hold: a changed cart takes the coupon along.
 */
export async function releaseCoupon(sql: Sql, cartId: string): Promise<void> {
  await sql(
    `update cart_coupon set held_until = null, updated_at = now() where cart_id = ? and not exists (
       select 1 from checkout_hold h where h.cart_id = cart_coupon.cart_id and h.status in ('opening', 'active', 'confirming', 'converted'))`,
    [cartId],
  )
}

/** The coupon is kept exactly as long as the pieces. One that has ended isn't held any longer than it was. */
export async function holdCouponUntil(sql: Sql, cartId: string, until: Date): Promise<void> {
  await sql(
    "update cart_coupon set held_until = least(held_until, ?::timestamptz) where cart_id = ? and held_until is not null",
    [until, cartId],
  )
}

export type Offers = {
  coupon:
    | (ShownCoupon & {
        applied: boolean
        problem: CouponProblem | null
        discount_paise: Paise
      })
    | null
  online_saving: { amount_paise: Paise; applied: boolean; text: string } | null
  coupons: (ShownCoupon & { usable: boolean; problem: CouponProblem | null })[]
}

export async function savingRules(sql: Sql) {
  const [payment, switches] = await Promise.all([
    readSetting(sql, "payment"),
    readSetting(sql, "switches"),
  ])
  return {
    saving: payment.prepaid_saving,
    online_payment_enabled: onlinePaymentPossible(switches),
  }
}

/** Everything about offers that the cart and the checkout show. */
export async function offersOfCart(sql: Sql, cartId: string, payment: Payment): Promise<Offers> {
  const [chosen, listed, rules, facts] = await Promise.all([
    chosenCoupon(sql, cartId, payment),
    readCoupons(sql, { listed: true }),
    savingRules(sql),
    cartFacts(sql, cartId, payment),
  ])
  const applied = chosen !== null && chosen.problem === null
  const discount = applied ? facts.lines.reduce((sum, l) => sum + l.discount_paise, 0) : 0
  const saving = onlineSaving(facts.pieces_paise - discount, rules)
  const text = onlineSavingText(rules, saving)
  const others = await Promise.all(
    listed.map(async (coupon) => {
      const problem = couponProblem(coupon, await couponFacts(sql, cartId, coupon, facts))
      return { coupon, problem }
    }),
  )
  return {
    coupon: chosen && {
      ...showCoupon(chosen.coupon),
      applied,
      problem: chosen.problem,
      discount_paise: discount,
    },
    online_saving: text ? { amount_paise: saving, applied: payment === "online", text } : null,
    coupons: others
      .filter(({ problem }) => withinReach(problem))
      .sort((a, b) => Number(a.problem !== null) - Number(b.problem !== null))
      .map(({ coupon, problem }) => ({ ...showCoupon(coupon), usable: !problem, problem })),
  }
}

/** For product pages (PD-16): the same for every visitor. */
export async function publicOffers(
  sql: Sql,
  productId: string | null,
): Promise<{ coupons: ShownCoupon[]; online_saving_text: string | null }> {
  const [listed, rules] = await Promise.all([readCoupons(sql, { listed: true }), savingRules(sql)])
  const fits = await Promise.all(listed.map((coupon) => stillThere(sql, coupon, productId)))
  return {
    coupons: listed.filter((_, index) => fits[index]).map(showCoupon),
    online_saving_text: onlineSavingText(rules),
  }
}

/** Not used up, and for this piece */
async function stillThere(sql: Sql, coupon: Coupon, productId: string | null): Promise<boolean> {
  const piece = { id: "piece", product_id: productId, variant_id: null, quantity: 1 }
  const facts = await couponFacts(sql, "", coupon, {
    lines: [{ ...piece, gross_paise: 0, discount_paise: 0, discountable: true }],
    buyer: { customer_id: null, email: null, phone: null, phones: [] },
    pieces_paise: 0,
    delivery_is_free: false,
    ordered_before: false,
    payment: null,
    now: new Date(),
  })
  const left = coupon.total_limit === null || facts.uses < coupon.total_limit
  return left && (productId === null || facts.matching_pieces > 0)
}

/** Coupons chosen in carts that were never ordered. The uses of real orders stay, so limits keep working. */
export async function forgetOldCartCoupons(sql: Sql): Promise<number> {
  const old = await sql(
    `delete from cart_coupon h where h.updated_at < now() - interval '30 days' and h.order_id is null
       and not exists (select 1 from order_cart l where l.cart_id = h.cart_id) returning 1`,
  )
  return old.length
}

/** Forgets a person (AC-05): the use of the coupon still counts, but not whose it was. Before the carts are deleted. */
export async function forgetCouponsOf(
  sql: Sql,
  customerIds: string[],
  contacts: string[],
): Promise<void> {
  const phones = contacts.filter((contact) => !contact.includes("@")).map(phoneHash)
  const theirs = `(h.customer_id = any(?) or h.phone_hash = any(?)
    or h.cart_id in (select id from cart where customer_id = any(?)))`
  const who = [customerIds, phones, customerIds]
  await sql(
    `update cart_coupon h set customer_id = null, phone_hash = null,
       order_id = coalesce(h.order_id, (select l.order_id from order_cart l where l.cart_id = h.cart_id limit 1))
     where ${theirs}`,
    who,
  )
  await sql(
    `delete from cart_coupon h where h.order_id is null
       and h.cart_id in (select id from cart where customer_id = any(?))`,
    [customerIds],
  )
}
