/**
 * The formula for what an order costs (Task 5.6; CO-08, CO-15, CT-04, PRD §12; docs/pricing.md, docs/adr/0023).
 * Pure: totals.ts collects the facts. Every amount is in whole paise and includes GST.
 *
 *   total = pieces − coupon − saving for paying online + delivery + gift wrap + COD fee
 */
import { MoneyError, assertPaise, shareOut, type Paise } from "../lib/money"
import { onlineSaving, type SavingRules } from "../offers/rules"
import type { Setting } from "../settings"
import { gstBreakdown, type GstBreakdown, type GstLineInput } from "../tax/gst"

export type Payment = "cod" | "online" | null

export type PricedPiece = {
  id: string
  unit_price_paise: Paise
  quantity: number
  /** What the coupon takes off this line */
  coupon_paise: Paise
  hsn_sac: string
  gst_rate_bp: number
  /** The same piece again for a damaged one: it costs what was paid for that, and nothing more is taken off (Task 7.4) */
  own_price?: boolean
}

export type OrderFacts = {
  pieces: readonly PricedPiece[]
  /** null while the customer hasn't chosen: neither the saving nor the COD fee is counted */
  payment: Payment
  saving: SavingRules
  delivery_fee_paise: Paise
  /** 0 = no gift wrap */
  gift_wrap_paise: Paise
  cod_fee_paise: Paise
  charges: Setting<"tax">
  /** GST code of the state the parcel goes to */
  place_of_supply: string | null
}

export type PricedLine = PricedPiece & {
  line_total_paise: Paise
  /** This line's share of the saving for paying online */
  saving_paise: Paise
  to_pay_paise: Paise
}
export type OrderAmounts = {
  lines: PricedLine[]
  subtotal_paise: Paise
  discount_total_paise: Paise
  prepaid_saving_paise: Paise
  shipping_paise: Paise
  gift_wrap_paise: Paise
  cod_fee_paise: Paise
  grand_total_paise: Paise
  /** Contained in the grand total, never added to it */
  gst: GstBreakdown
}

const sum = (amounts: readonly Paise[]): Paise => assertPaise(amounts.reduce((a, b) => a + b, 0))

export function priceOrder(facts: OrderFacts): OrderAmounts {
  const { pieces, charges } = facts
  const gross = pieces.map((piece) => assertPaise(piece.unit_price_paise * piece.quantity))
  const afterCoupon = pieces.map((piece, i) => (gross[i] as Paise) - piece.coupon_paise)
  const savedOn = pieces.map(({ own_price }, i) => (own_price ? 0 : (afterCoupon[i] as Paise)))
  const saving = facts.payment === "online" ? onlineSaving(sum(savedOn), facts.saving) : 0
  // Part of the price of every piece, so each line's GST is on what is really paid for it
  const shares = shareOut(saving, savedOn)
  const lines = pieces.map((piece, i) => ({
    ...piece,
    line_total_paise: gross[i] as Paise,
    saving_paise: shares[i] as Paise,
    to_pay_paise: (afterCoupon[i] as Paise) - (shares[i] as Paise),
  }))

  const charge = (amount: Paise): Paise => (pieces.length === 0 ? 0 : amount)
  const shipping = charge(facts.delivery_fee_paise)
  const giftWrap = charge(facts.gift_wrap_paise)
  const codFee = facts.payment === "cod" ? charge(facts.cod_fee_paise) : 0
  const extra = (kind: "shipping" | "gift_wrap" | "cod_fee", amount: Paise): GstLineInput[] =>
    amount === 0
      ? []
      : [
          {
            id: kind,
            kind,
            hsn_sac: charges[`${kind}_hsn_sac`],
            gst_rate_bp: charges[`${kind}_gst_rate_bp`],
            gross_paise: amount,
            discount_paise: 0,
          },
        ]
  const gst = gstBreakdown(
    [
      ...lines.map((line) => ({
        id: line.id,
        kind: "product" as const,
        hsn_sac: line.hsn_sac,
        gst_rate_bp: line.gst_rate_bp,
        gross_paise: line.line_total_paise,
        discount_paise: line.coupon_paise + line.saving_paise,
      })),
      ...extra("shipping", shipping),
      ...extra("gift_wrap", giftWrap),
      ...extra("cod_fee", codFee),
    ],
    facts.place_of_supply,
  )

  const subtotal = sum(gross)
  const discount = sum(pieces.map(({ coupon_paise }) => coupon_paise))
  const total = subtotal - discount - saving + shipping + giftWrap + codFee
  // Worked out in two ways. If they ever differ, nobody is charged.
  if (total !== gst.totals.total_paise) {
    throw new MoneyError(`The total ${total} differs from its lines ${gst.totals.total_paise}`)
  }
  return {
    lines,
    subtotal_paise: subtotal,
    discount_total_paise: discount,
    prepaid_saving_paise: saving,
    shipping_paise: shipping,
    gift_wrap_paise: giftWrap,
    cod_fee_paise: codFee,
    grand_total_paise: total,
    gst,
  }
}
