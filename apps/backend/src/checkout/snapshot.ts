/**
 * What the customer saw when they tapped Pay, kept with the attempt (Task 6.4; ADR 0024, 2.2; ADR 0027). The order is made from this and
 * not from the cart, so a change in a second tab can't change what somebody pays for.
 */
import type { Paise } from "../lib/money"
import type { Buyer } from "./buyer"
import type { CartDetails, PieceDetails } from "./cart-details"
import type { HoldLine } from "./holds"
import type { CheckoutTotals } from "./totals"

type Kept = Omit<
  CheckoutTotals,
  | "lines"
  | "warnings"
  | "can_pay"
  | "buyer"
  | "gift_wrap"
  | "tax_identity"
  | "online_saving_text"
  | "shipping_is_estimate"
  | "store_credit"
  | "to_pay_paise"
>
export type Snapshot = Kept & {
  region_id: string | null
  sales_channel_id: string | null
  source: Record<string, string>
  lines: (CheckoutTotals["lines"][number] & {
    details: PieceDetails
    order_line_id: string
    /** Made to order */
    backorder: boolean
  })[]
  gift_wrap: { price_paise: Paise } | null
  /** Store credit that pays for a part. Missing in orders from before Task 7.3 */
  store_credit_paise?: Paise
}

/** The part of an order that its store credit pays, and the part that Razorpay or the courier gets */
export const creditIn = ({ store_credit_paise = 0 }: Pick<Snapshot, "store_credit_paise">): Paise =>
  store_credit_paise
export const toPayIn = (
  snapshot: Pick<Snapshot, "store_credit_paise" | "grand_total_paise">,
): Paise => snapshot.grand_total_paise - creditIn(snapshot)

/** The part that names a person. Emptied by the retention rules and by "Delete my data". Never the PAN: that has its own table. */
export type AttemptBuyer = Buyer & { gift_message: string | null }

/** The line was taken out of the cart in the same moment. What was bought is still known by its name and variant. */
const NO_DETAILS: PieceDetails = {
  product_id: null,
  handle: null,
  variant_title: null,
  sku: null,
  thumbnail: null,
  requires_shipping: true,
}

/** Each line of the cart gets one line of the hold with the same piece and quantity. */
export function takeSnapshot(
  totals: CheckoutTotals,
  held: readonly HoldLine[],
  { pieces, ...cart }: CartDetails,
): { snapshot: Snapshot; buyer: AttemptBuyer } {
  const {
    lines,
    buyer,
    gift_wrap,
    warnings: _warnings,
    can_pay: _can,
    tax_identity: _pan,
    online_saving_text: _text,
    shipping_is_estimate: _estimate,
    store_credit,
    to_pay_paise: _toPay,
    ...kept
  } = totals
  if (!buyer) throw new Error("A payment needs a buyer")
  const left = [...held]
  return {
    snapshot: {
      ...kept,
      ...cart,
      lines: lines.map((line) => {
        const at = left.findIndex(
          (one) => one.variantId === line.variant_id && one.quantity === line.quantity,
        )
        const [mine] = at < 0 ? [] : left.splice(at, 1)
        if (!mine) throw new Error("The hold doesn't have the pieces of the cart")
        return {
          ...line,
          details: pieces.get(line.id) ?? NO_DETAILS,
          order_line_id: mine.orderLineId,
          backorder: mine.backorder,
        }
      }),
      gift_wrap: gift_wrap?.chosen ? { price_paise: gift_wrap.price_paise } : null,
      store_credit_paise: store_credit?.used_paise ?? 0,
    },
    buyer: { ...buyer, gift_message: (gift_wrap?.chosen && gift_wrap.message) || null },
  }
}
