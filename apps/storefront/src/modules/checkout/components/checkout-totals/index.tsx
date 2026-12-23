import type { CheckoutTotals } from "@lib/data/cart"
import { showPaise } from "@lib/util/money"

type Row = [label: string, paise: number, testId: string]

/** Every part of the price, as the server worked it out (Task 5.6; CO-08, CT-04). Final design: Phase 13. */
const CheckoutTotalsBox = ({ totals }: { totals: CheckoutTotals | null }) => {
  if (!totals) {
    return <p role="alert">We can’t work out the total right now. Please reload the page.</p>
  }
  const { coupon } = totals
  const optional = (row: Row): Row[] => (row[1] === 0 ? [] : [row])
  const rows: Row[] = [
    ["Pieces", totals.subtotal_paise, "cart-subtotal"],
    ...optional([
      coupon ? `Coupon ${coupon.code}` : "Discount",
      -totals.discount_total_paise,
      "cart-discount",
    ]),
    ...optional(["Saving for paying online", -totals.prepaid_saving_paise, "cart-online-saving"]),
    [
      totals.shipping_is_estimate ? "Standard delivery" : "Delivery",
      totals.shipping_paise,
      "cart-shipping",
    ],
    ...optional(["Gift wrap", totals.gift_wrap_paise, "cart-gift-wrap"]),
    ...optional(["Cash on delivery fee", totals.cod_fee_paise, "cart-cod-fee"]),
  ]
  return (
    <div>
      {totals.warnings.length > 0 && (
        <ul
          role="alert"
          data-testid="cart-warnings"
          className="mb-4 flex flex-col gap-y-2 border border-ui-border-base p-3 txt-small"
        >
          {totals.warnings.map(({ code, text, line_id }) => (
            <li key={`${code}-${line_id ?? ""}`}>{text}</li>
          ))}
        </ul>
      )}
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
            data-value={totals.grand_total_paise}
          >
            {showPaise(totals.grand_total_paise)}
          </dd>
        </div>
      </dl>
      {totals.prepaid_saving_paise === 0 && totals.online_saving_text && (
        <p className="mt-2 txt-small text-ui-fg-subtle">{totals.online_saving_text}</p>
      )}
    </div>
  )
}

export default CheckoutTotalsBox
