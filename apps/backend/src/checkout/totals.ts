/**
 * The one source of truth for what a cart costs (Task 5.6; CO-08, CO-15, CT-04, CT-05, CT-08, PRD §12, T33;
 * docs/adr/0023, formula: docs/pricing.md). The cart, the start of a payment and (Phase 6) the check of a payment all
 * use `computeCheckoutTotals`. Medusa's own totals are never shown or charged.
 */
import { createHash } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, QueryContext } from "@medusajs/framework/utils"
import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatINR, fromMedusaAmount, type MedusaAmount, type Paise } from "../lib/money"
import { chosenCoupon, savingRules } from "../offers/cart-coupon"
import { cartLines } from "../offers/facts"
import { onlineSavingText, onlineSaving, showCoupon } from "../offers/rules"
import { onlinePaymentPossible, readSetting } from "../settings"
import { deliveryFee, type DeliveryCode, type DeliveryOption } from "../shipping/options"
import { DELIVERY_PROVIDER_ID, cartParcel, deliveryOf, type Piece } from "../shipping/parcel"
import { placeOfSupply, productTaxes } from "../tax/facts"
import { buyerOfCart, placesHash, type Buyer } from "./buyer"
import { exchangeOfCart, type ExchangeCart } from "./exchange-cart"
import { decideCheckout, type Decided } from "./facts"
import { giftWrapOf } from "./gift-wrap"
import { cartBusy } from "./refusal"
import { priceOrder, type OrderAmounts, type Payment, type PricedLine } from "./price-order"
import { creditOfCart, type CreditOfCart } from "./store-credit"

type SavedLine = {
  id: string
  variant_id: string | null
  title: string
  price: string
  /** Set by the shop, for an exchange. It doesn't follow the price of the product */
  own_price: boolean
  shown_paise: number | null
}
const savedLines = (sql: Sql, cartId: string) =>
  sql<SavedLine>(
    `select i.id, i.variant_id, coalesce(i.product_title, i.title) as title, i.unit_price::text as price, i.is_custom_price as own_price,
            s.price_paise::float8 as shown_paise
     from cart_line_item i left join cart_shown_price s on s.line_id = i.id
     where i.cart_id = ? and i.deleted_at is null and i.quantity > 0 order by i.created_at, i.id`,
    [cartId],
  )

type Cart = {
  id: string
  currency_code: string
  region_id: string | null
  customer_id: string | null
  groups: string[]
  done: boolean
}
async function findCart(sql: Sql, cartId: string): Promise<Cart | null> {
  const [cart] = await sql<Cart>(
    `select c.id, c.currency_code, c.region_id, c.customer_id, c.completed_at is not null as done,
            array(select g.customer_group_id from customer_group_customer g
                  where g.customer_id = c.customer_id and g.deleted_at is null) as groups
     from cart c where c.id = ? and c.deleted_at is null`,
    [cartId],
  )
  return cart ?? null
}

/** What each variant costs this moment, asked from Medusa: sales start and end by the clock */
async function pricesNow(
  container: MedusaContainer,
  cart: Cart,
  variantIds: string[],
): Promise<Map<string, Paise>> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "variants",
    fields: ["id", "calculated_price.calculated_amount", "calculated_price.raw_calculated_amount"],
    filters: { id: variantIds },
    context: {
      calculated_price: QueryContext({
        currency_code: cart.currency_code,
        ...(cart.region_id ? { region_id: cart.region_id } : {}),
        ...(cart.customer_id
          ? {
              customer_id: cart.customer_id,
              customer: { id: cart.customer_id, groups: cart.groups.map((id) => ({ id })) },
            }
          : {}),
      }),
    },
  })
  type Priced = {
    id: string
    calculated_price?: { calculated_amount?: MedusaAmount | null } | null
  }
  return new Map(
    (data as unknown as Priced[]).flatMap(({ id, calculated_price: price }) =>
      price?.calculated_amount == null ? [] : [[id, fromMedusaAmount(price.calculated_amount)]],
    ),
  )
}

/**
 * Medusa keeps the price at which a piece went into the cart, and the discount as it was at the last change. If either
 * is out of date, Medusa works out the cart again. The price the customer knew is remembered first, so they can be told.
 * The answer names the lines without a price now: their old price must never be charged.
 */
async function bringUpToDate(
  container: MedusaContainer,
  sql: Sql,
  cart: Cart,
): Promise<Set<string> | "busy"> {
  const lines = await savedLines(sql, cart.id)
  if (lines.length === 0) return new Set()
  const unknown = lines.filter(({ shown_paise }) => shown_paise === null)
  for (const line of unknown) {
    await sql(
      `insert into cart_shown_price (id, cart_id, line_id, price_paise) values (?, ?, ?, ?)
       on conflict (line_id) where deleted_at is null do nothing`,
      [letterId("sprice"), cart.id, line.id, fromMedusaAmount(line.price)],
    )
  }
  const variantIds = [...new Set(lines.flatMap(({ variant_id }) => variant_id ?? []))]
  const [prices, coupon] = await Promise.all([
    pricesNow(container, cart, variantIds),
    chosenCoupon(sql, cart.id, null),
  ])
  // Medusa refuses to work out a cart with a deleted piece. The customer is asked to remove it.
  const unpriced = lines.filter(({ variant_id }) => !prices.has(variant_id ?? ""))
  if (unpriced.length > 0) return new Set(unpriced.map(({ id }) => id))
  const priceChanged = lines.some(
    (line) => !line.own_price && prices.get(line.variant_id ?? "") !== fromMedusaAmount(line.price),
  )
  const settled = coupon
    ? coupon.settled
    : (await cartLines(sql, cart.id)).every(({ discount_paise }) => discount_paise === 0)
  if (!priceChanged && settled) return new Set()
  try {
    await refreshCartItemsWorkflow(container).run({
      input: { cart_id: cart.id, force_refresh: true },
    })
  } catch (error) {
    // Medusa waits only 2 seconds for another change of this cart, such as the same look in a second tab
    if ((error as { type?: string }).type === MedusaError.Types.CONFLICT) return "busy"
    throw error
  }
  return new Set()
}

type ChosenDelivery = {
  option_id: string | null
  code: DeliveryCode | null
  /** Only for an option that isn't ours: what Medusa keeps for it */
  stored_paise: Paise
}
async function chosenDelivery(
  sql: Sql,
  cartId: string,
  wanted: string | undefined,
): Promise<ChosenDelivery> {
  const [method] = await sql<{ id: string | null; amount: string }>(
    `select shipping_option_id as id, amount::text from cart_shipping_method
     where cart_id = ? and deleted_at is null order by created_at desc limit 1`,
    [cartId],
  )
  const id = wanted ?? method?.id
  if (!id) return { option_id: null, code: "standard", stored_paise: 0 }
  const [option] = await sql<{ code: DeliveryCode }>(
    `select data->>'id' as code from shipping_option where id = ? and provider_id = ? and deleted_at is null`,
    [id, DELIVERY_PROVIDER_ID],
  )
  if (option) return { option_id: id, code: option.code, stored_paise: 0 }
  if (!method || method.id !== id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This delivery option isn't available.")
  }
  return { option_id: id, code: null, stored_paise: fromMedusaAmount(method.amount) }
}

export type Warning = {
  code:
    | "price_changed"
    | "unavailable"
    | "sold_out"
    | "less_stock"
    | "coupon"
    | "gift_wrap"
    | "delivery"
    | "cod"
    | "online_payment"
    | "checkout_paused"
  text: string
  /** The customer can't pay before this is solved */
  blocking: boolean
  line_id?: string
}

function pieceWarnings(
  lines: SavedLine[],
  pieces: Map<string, Piece>,
  wanted: Map<string, number>,
  unpriced: Set<string>,
): Warning[] {
  return lines.flatMap((line): Warning[] => {
    const piece = pieces.get(line.variant_id ?? "")
    const about = { line_id: line.id }
    if (!piece || unpriced.has(line.id)) {
      const text = `${line.title} isn't available any more. Please remove it from your cart.`
      return [{ code: "unavailable", text, blocking: true, ...about }]
    }
    if (!piece.ready && !piece.made_to_order) {
      if (piece.can_sell <= 0) {
        const text = `${line.title} has just sold out. Please remove it from your cart.`
        return [{ code: "sold_out", text, blocking: true, ...about }]
      }
      const text = `Only ${piece.can_sell} of ${line.title} can be ordered now, and your cart has ${wanted.get(line.variant_id ?? "")}. Please change the quantity.`
      return [{ code: "less_stock", text, blocking: true, ...about }]
    }
    const now = fromMedusaAmount(line.price)
    if (line.shown_paise === null || line.shown_paise === now) return []
    const text = `The price of ${line.title} changed from ${formatINR(line.shown_paise)} to ${formatINR(now)}.`
    return [{ code: "price_changed", text, blocking: false, ...about }]
  })
}

export type CheckoutTotals = Omit<OrderAmounts, "lines"> &
  Decided & {
    /** Changes whenever an amount, the coupon or an address changes. A payment starts only with the one the customer has seen. */
    version: string
    currency: "INR"
    payment: Payment
    /** The replacement for a returned piece: nothing in it can be changed (Task 7.4) */
    is_exchange: boolean
    lines: (PricedLine & { title: string; variant_id: string | null })[]
    coupon: { code: string; label: string; free_delivery: boolean } | null
    shipping_option_id: string | null
    /** Nothing chosen yet: the fee for standard delivery */
    shipping_is_estimate: boolean
    gift_wrap: { price_paise: Paise; chosen: boolean; message: string | null } | null
    online_saving_text: string | null
    /** A way of paying, not a discount (Task 7.3). Null for a guest */
    store_credit: CreditOfCart | null
    /** What is left for Razorpay or the courier */
    to_pay_paise: Paise
    warnings: Warning[]
    can_pay: boolean
    /** For the snapshot of a payment, never for the browser */
    chosen_delivery: DeliveryOption | null
    coupon_id: string | null
    buyer: Buyer | null
  }

export type TotalsOptions = {
  paymentMethod: Payment
  shippingOptionId?: string | undefined
  /** Of the visitor, for the order checks (AD-17) */
  ip: string
}

/** Null for an unknown cart. */
export async function computeCheckoutTotals(
  container: MedusaContainer,
  cartId: string,
  options: TotalsOptions,
): Promise<CheckoutTotals | null> {
  const sql = sqlFrom(container)
  const cart = await findCart(sql, cartId)
  if (!cart) return null
  if (cart.done) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order has already been placed.")
  }
  const exchange = await exchangeOfCart(sql, cartId)
  if (exchange?.status === "ended") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The time for this exchange is over. Its value is store credit in your account.",
    )
  }
  // Somebody can change the cart while we read it. What doesn't fit together is worked out again, and never charged (ADR 0032)
  for (let tries = 0; tries < TRIES; tries++) {
    const unpriced = await bringUpToDate(container, sql, cart)
    const totals =
      unpriced === "busy" ? null : await readTotals(sql, cartId, options, { unpriced, exchange })
    if (totals) return totals
  }
  throw cartBusy()
}
const TRIES = 5

/** Null: the cart is being changed in this moment, so its lines and its discount don't belong together */
async function readTotals(
  sql: Sql,
  cartId: string,
  { paymentMethod: payment, shippingOptionId, ip }: TotalsOptions,
  { unpriced, exchange }: { unpriced: Set<string>; exchange: ExchangeCart | null },
): Promise<CheckoutTotals | null> {
  const [parcel, saved, saving, shipping, cod, charges, wrapRules, switches, wrap, buyer] =
    await Promise.all([
      cartParcel(sql, cartId, payment),
      savedLines(sql, cartId),
      savingRules(sql),
      readSetting(sql, "shipping"),
      readSetting(sql, "cod"),
      readSetting(sql, "tax"),
      readSetting(sql, "gift_wrap"),
      readSetting(sql, "switches"),
      giftWrapOf(sql, cartId),
      buyerOfCart(sql, cartId),
    ])
  if (!parcel) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cart was not found")
  const sameLines =
    parcel.lines.length === saved.length &&
    parcel.lines.every(({ id }) => saved.some((line) => line.id === id))
  if (!parcel.settled || !sameLines) return null
  const productIds = parcel.lines.flatMap(({ product_id }) => product_id ?? [])
  const [taxes, state, delivery, possible] = await Promise.all([
    productTaxes(sql, productIds),
    placeOfSupply(sql, buyer?.shipping_address),
    chosenDelivery(sql, cartId, shippingOptionId),
    deliveryOf(sql, parcel, parcel.pincode),
  ])
  const wrapPrice = wrapRules.gift_wrap_price_paise
  const ownPrices = new Set(saved.flatMap(({ id, own_price }) => (own_price ? [id] : [])))
  const amounts = priceOrder({
    pieces: parcel.lines.map((line) => {
      const tax = taxes.get(line.product_id ?? "")
      // Every product gets its rate and HSN code when it is saved (Task 3.1). Never guess a tax.
      if (!tax) throw new Error(`No GST rate for the piece of cart line ${line.id}`)
      return {
        id: line.id,
        quantity: line.quantity,
        unit_price_paise: line.gross_paise / line.quantity,
        coupon_paise: line.discount_paise,
        ...(ownPrices.has(line.id) ? { own_price: true } : {}),
        ...tax,
      }
    }),
    payment,
    saving,
    // The shop sends the replacement free of charge
    delivery_fee_paise: exchange
      ? 0
      : delivery.code
        ? deliveryFee(delivery.code, parcel.subtotal_paise, shipping, parcel.free_by_coupon)
        : delivery.stored_paise,
    gift_wrap_paise: wrap ? wrapPrice : 0,
    cod_fee_paise: cod.cod_fee_paise,
    charges,
    place_of_supply: state,
  })
  const decided = await decideCheckout(
    sql,
    cartId,
    {
      // The same whichever way they pay: before the saving and the COD fee (docs/adr/0021)
      total_paise: amounts.grand_total_paise + amounts.prepaid_saving_paise - amounts.cod_fee_paise,
      pincode: parcel.pincode,
      weight_g: parcel.weight_g,
    },
    { ip, payment: payment ?? "online" },
  )

  const { coupon } = parcel
  const warnings: Warning[] = pieceWarnings(saved, parcel.pieces, parcel.wanted, unpriced)
  const warn = (code: Warning["code"], text: string, blocking: boolean) =>
    warnings.push({ code, text, blocking })
  if (coupon?.problem) {
    warn("coupon", `Coupon ${coupon.coupon.code} isn't used. ${coupon.problem.text}`, false)
  }
  if (wrap && wrapPrice === 0) {
    warn("gift_wrap", "Gift wrap isn't available right now, so we left it out.", false)
  }
  if (possible.deliverable === false && possible.options.length === 0) {
    warn("delivery", `We can't deliver to pincode ${parcel.pincode} yet.`, true)
  } else if (
    delivery.option_id !== null &&
    delivery.code !== null &&
    !possible.options.some(({ code }) => code === delivery.code)
  ) {
    const text = "The delivery you chose isn't possible any more. Please choose again."
    warn("delivery", text, true)
  }
  if (payment === "cod" && exchange) {
    warn("cod", "What is left for an exchange can only be paid online.", true)
  } else if (payment === "cod" && decided.decision.codReason) {
    warn("cod", decided.decision.codReason.text, true)
  }
  const credit = await creditOfCart(
    sql,
    cartId,
    buyer?.customer_id ?? null,
    amounts.grand_total_paise,
    exchange,
  )
  const toPay = amounts.grand_total_paise - (credit?.used_paise ?? 0)
  if (payment === "cod" && toPay === 0 && amounts.grand_total_paise > 0) {
    const text =
      "Your store credit pays for the whole order. Please choose online payment: you won't be charged anything."
    warn("cod", text, true)
  }
  if (payment === "online" && toPay > 0 && !onlinePaymentPossible(switches)) {
    warn("online_payment", "Online payment isn't available right now.", true)
  }
  if (switches.checkout_paused) warn("checkout_paused", switches.checkout_paused_message, true)

  const lines = amounts.lines.map((line) => {
    const { title = "", variant_id = null } = saved.find(({ id }) => id === line.id) ?? {}
    return { ...line, title, variant_id }
  })
  const couponId = coupon && !coupon.problem ? coupon.coupon.promotion_id : null
  const afterCoupon = amounts.subtotal_paise - amounts.discount_total_paise
  return {
    ...amounts,
    ...decided,
    version: versionOf(
      amounts,
      payment,
      delivery.option_id,
      wrap?.message,
      couponId,
      placesHash(buyer),
      credit?.used_paise ?? 0,
    ),
    currency: "INR",
    payment,
    is_exchange: exchange !== null,
    lines,
    coupon:
      coupon && !coupon.problem
        ? {
            code: coupon.coupon.code,
            label: showCoupon(coupon.coupon).label,
            free_delivery: coupon.coupon.kind === "free_shipping",
          }
        : null,
    shipping_option_id: delivery.option_id,
    shipping_is_estimate: delivery.option_id === null,
    gift_wrap:
      wrapPrice === 0
        ? null
        : { price_paise: wrapPrice, chosen: wrap !== null, message: wrap?.message ?? null },
    online_saving_text: onlineSavingText(saving, onlineSaving(afterCoupon, saving)),
    store_credit: credit,
    to_pay_paise: toPay,
    warnings,
    can_pay: lines.length > 0 && !warnings.some(({ blocking }) => blocking),
    coupon_id: couponId,
    chosen_delivery:
      (delivery.option_id && possible.options.find(({ code }) => code === delivery.code)) || null,
    buyer,
  }
}
function versionOf(amounts: OrderAmounts, payment: Payment, ...more: unknown[]): string {
  const { lines, gst: _, ...sums } = amounts
  const seen = [
    payment,
    more,
    Object.entries(sums).sort(),
    lines.map((l) => [l.id, l.quantity, l.unit_price_paise, l.coupon_paise]),
  ]
  return createHash("sha256").update(JSON.stringify(seen)).digest("hex").slice(0, 24)
}

/** The customer saw these prices and pays them: from now on they are the known ones. */
export async function acceptPrices(sql: Sql, totals: CheckoutTotals): Promise<void> {
  for (const { id, unit_price_paise } of totals.lines) {
    await sql(
      "update cart_shown_price set price_paise = ?, updated_at = now() where line_id = ? and price_paise <> ?",
      [unit_price_paise, id, unit_price_paise],
    )
  }
}

/** What the shop may show. Not that an order will be checked by hand: that would show how to get around it. */
export function showTotals(totals: CheckoutTotals, seen?: string) {
  const { gst, decision, tax_identity, lines, gift_wrap, gift_wrap_paise, ...more } = totals
  const { buyer: _buyer, chosen_delivery: _delivery, coupon_id: _coupon, ...rest } = more
  const { totals: tax, supply, place_of_supply } = gst
  return {
    ...rest,
    lines: lines.map((line) => {
      const taxed = gst.lines.find(({ id }) => id === line.id)
      return {
        line_id: line.id,
        variant_id: line.variant_id,
        title: line.title,
        quantity: line.quantity,
        unit_price_paise: line.unit_price_paise,
        line_total_paise: line.line_total_paise,
        discount_paise: line.coupon_paise,
        prepaid_saving_paise: line.saving_paise,
        to_pay_paise: line.to_pay_paise,
        taxable_paise: taxed?.taxable_paise ?? 0,
        tax: {
          rate_bp: line.gst_rate_bp,
          total_paise: taxed?.tax_paise ?? 0,
          cgst_paise: taxed?.cgst_paise ?? 0,
          sgst_paise: taxed?.sgst_paise ?? 0,
          igst_paise: taxed?.igst_paise ?? 0,
        },
      }
    }),
    gift_wrap_paise,
    gift_wrap,
    /** Contained in the total ("Inclusive of GST") */
    tax: {
      supply,
      place_of_supply,
      total_paise: tax.tax_paise,
      cgst_paise: tax.cgst_paise,
      sgst_paise: tax.sgst_paise,
      igst_paise: tax.igst_paise,
    },
    rules: showRules({ decision, tax_identity }),
    changed: totals.warnings.length > 0 || (seen !== undefined && seen !== totals.version),
  }
}

export const showRules = ({ decision, tax_identity }: Decided) => ({
  cod: {
    allowed: decision.codAllowed,
    reason: decision.codReason?.text ?? null,
    reason_code: decision.codReason?.code ?? null,
  },
  tax_identity: {
    required: decision.panRequired,
    given: tax_identity && { kind: tax_identity.kind, masked: tax_identity.masked },
  },
})
