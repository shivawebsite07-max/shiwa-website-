import { showPaise } from "@lib/util/money"

export type PriceParts = {
  subtotal_paise: number
  coupon: { code: string } | null
  discount_total_paise: number
  prepaid_saving_paise: number
  shipping_paise: number
  gift_wrap_paise: number
  cod_fee_paise: number
  grand_total_paise: number
  /** Only for an order: the part that store credit paid, and what was left */
  store_credit_paise?: number
  to_pay_paise?: number
}
type Row = [label: string, paise: number, testId: string]

/** Every part of a price, as the server worked it out (Tasks 5.6 and 6.5; CO-08, CT-04). Final design: Phase 13. */
const PriceRows = ({ price, delivery }: { price: PriceParts; delivery: string }) => {
  const optional = (row: Row): Row[] => (row[1] === 0 ? [] : [row])
  const rows: Row[] = [
    ["Pieces", price.subtotal_paise, "cart-subtotal"],
    ...optional([
      price.coupon ? `Coupon ${price.coupon.code}` : "Discount",
      -price.discount_total_paise,
      "cart-discount",
    ]),
    ...optional(["Saving for paying online", -price.prepaid_saving_paise, "cart-online-saving"]),
    [delivery, price.shipping_paise, "cart-shipping"],
    ...optional(["Gift wrap", price.gift_wrap_paise, "cart-gift-wrap"]),
    ...optional(["Cash on delivery fee", price.cod_fee_paise, "cart-cod-fee"]),
  ]
  return (
    <dl className="flex flex-col gap-y-2 txt-medium text-ui-fg-subtle">
      {rows.map(([label, paise, testId]) => (
        <div key={testId} className="flex items-center justify-between">
          <dt>{label}</dt>
          <dd data-testid={testId} data-value={paise}>
            {paise === 0 ? "Free" : `${paise < 0 ? "− " : ""}${showPaise(Math.abs(paise))}`}
          </dd>
        </div>
      ))}
      <div className="mt-2 flex items-center justify-between border-t border-gray-200 pt-4 text-ui-fg-base">
        <dt>
          Total <span className="txt-small text-ui-fg-subtle">(inclusive of GST)</span>
        </dt>
        <dd
          className="txt-xlarge-plus"
          data-testid="cart-total"
          data-value={price.grand_total_paise}
        >
          {showPaise(price.grand_total_paise)}
        </dd>
      </div>
      {!!price.store_credit_paise && (
        <>
          <div className="flex items-center justify-between">
            <dt>Paid with store credit</dt>
            <dd data-testid="order-store-credit">{showPaise(price.store_credit_paise)}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt>Left to pay online or in cash</dt>
            <dd data-testid="order-to-pay">{showPaise(price.to_pay_paise ?? 0)}</dd>
          </div>
        </>
      )}
    </dl>
  )
}

export default PriceRows
