import type { CheckoutTotals } from "@lib/data/cart"
import PriceRows from "@modules/common/components/price-rows"

/** Every part of the price, as the server worked it out (Task 5.6; CO-08, CT-04). Final design: Phase 13. */
const CheckoutTotalsBox = ({ totals }: { totals: CheckoutTotals | null }) => {
  if (!totals) {
    return <p role="alert">We can’t work out the total right now. Please reload the page.</p>
  }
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
      <PriceRows
        price={totals}
        delivery={totals.shipping_is_estimate ? "Standard delivery" : "Delivery"}
      />
      {totals.prepaid_saving_paise === 0 && totals.online_saving_text && (
        <p className="mt-2 txt-small text-ui-fg-subtle">{totals.online_saving_text}</p>
      )}
    </div>
  )
}

export default CheckoutTotalsBox
