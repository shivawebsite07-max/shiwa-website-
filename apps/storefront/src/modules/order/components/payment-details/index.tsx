import type { OrderSummary } from "@lib/data/orders"
import { showPaise } from "@lib/util/money"
import { Heading, Text } from "@modules/common/components/ui"

import Divider from "@modules/common/components/divider"

const PaymentDetails = ({ summary }: { summary: OrderSummary }) => (
  <div>
    <Heading level="h2" className="flex flex-row text-3xl-regular my-6">
      Payment
    </Heading>
    <Text className="txt-medium text-ui-fg-subtle">
      <span data-testid="payment-method">
        {summary.payment_method === "online" ? "Paid online" : "Cash on delivery"}
      </span>
      ,{" "}
      <span data-testid="payment-amount">
        {showPaise(summary.to_pay_paise ?? summary.grand_total_paise)}
      </span>
    </Text>
    <Divider className="mt-8" />
  </div>
)

export default PaymentDetails
