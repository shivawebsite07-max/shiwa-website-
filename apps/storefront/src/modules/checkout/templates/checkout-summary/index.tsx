import { Heading } from "@modules/common/components/ui"

import ItemsPreviewTemplate from "@modules/cart/templates/preview"
import DiscountCode from "@modules/checkout/components/discount-code"
import CheckoutTotalsBox from "@modules/checkout/components/checkout-totals"
import type { CheckoutTotals } from "@lib/data/cart"
import Divider from "@modules/common/components/divider"
import { HttpTypes } from "@medusajs/types"

const CheckoutSummary = ({
  cart,
  totals,
}: {
  cart: HttpTypes.StoreCart
  totals: CheckoutTotals | null
}) => {
  return (
    <div className="sticky top-0 flex flex-col-reverse small:flex-col gap-y-8 py-8 small:py-0 ">
      <div className="w-full bg-white flex flex-col">
        <Divider className="my-6 small:hidden" />
        <Heading level="h2" className="flex flex-row text-3xl-regular items-baseline">
          In your Cart
        </Heading>
        <Divider className="my-6" />
        <CheckoutTotalsBox totals={totals} />
        <ItemsPreviewTemplate cart={cart} />
        <div className="my-6">
          <DiscountCode cart={cart} />
        </div>
      </div>
    </div>
  )
}

export default CheckoutSummary
