import type { Order } from "@lib/data/orders"
import { showDate, STATUS_TEXT } from "@lib/util/order-status"
import { Text } from "@modules/common/components/ui"

const OrderDetails = ({ order: { order, summary } }: { order: Order }) => (
  <div>
    {order.email && (
      <Text>
        We send news about this order to{" "}
        <span className="text-ui-fg-medium-plus font-semibold" data-testid="order-email">
          {order.email}
        </span>
        .
      </Text>
    )}
    <Text className="mt-2">
      Order date: <span data-testid="order-date">{showDate(summary.placed_at)}</span>
    </Text>
    <Text className="mt-2 text-ui-fg-interactive">
      Order number: <span data-testid="order-id">{summary.number}</span>
    </Text>
    <Text className="mt-2">
      Order status: <span data-testid="order-status">{STATUS_TEXT[summary.status]}</span>
    </Text>
  </div>
)

export default OrderDetails
