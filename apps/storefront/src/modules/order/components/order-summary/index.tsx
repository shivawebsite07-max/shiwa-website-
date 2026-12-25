import type { OrderSummary as Summary } from "@lib/data/orders"
import PriceRows from "@modules/common/components/price-rows"

/** What was paid, from our own records: Medusa's totals aren't rounded as ours are (docs/adr/0019) */
const OrderSummary = ({ summary }: { summary: Summary }) => (
  <div>
    <h2 className="text-base-semi mb-2">Order Summary</h2>
    <PriceRows price={summary} delivery={summary.delivery?.label ?? "Delivery"} />
  </div>
)

export default OrderSummary
