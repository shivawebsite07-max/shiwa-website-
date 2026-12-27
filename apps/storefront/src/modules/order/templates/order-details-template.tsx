"use client"

import { XMark } from "@medusajs/icons"
import type { OrderPage } from "@lib/data/orders"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import CancelOrder from "@modules/order/components/cancel-order"
import Help from "@modules/order/components/help"
import Items from "@modules/order/components/items"
import OrderDetails from "@modules/order/components/order-details"
import OrderSummary from "@modules/order/components/order-summary"
import PaymentDetails from "@modules/order/components/payment-details"
import ShippingDetails from "@modules/order/components/shipping-details"
import TaxDocuments from "@modules/order/components/tax-documents"
import React from "react"

type OrderDetailsTemplateProps = {
  order: OrderPage
}

const OrderDetailsTemplate: React.FC<OrderDetailsTemplateProps> = ({ order }) => {
  return (
    <div className="flex flex-col justify-center gap-y-4">
      <div className="flex gap-2 justify-between items-center">
        <h1 className="text-2xl-semi">Order details</h1>
        <LocalizedClientLink
          href="/account/orders"
          className="flex gap-2 items-center text-ui-fg-subtle hover:text-ui-fg-base"
          data-testid="back-to-overview-button"
        >
          <XMark /> Back to overview
        </LocalizedClientLink>
      </div>
      <div
        className="flex flex-col gap-4 h-full bg-white w-full"
        data-testid="order-details-container"
      >
        <OrderDetails order={order} />
        <Items order={order.order} />
        <ShippingDetails order={order} />
        <OrderSummary summary={order.summary} />
        <PaymentDetails summary={order.summary} />
        <TaxDocuments orderId={order.summary.order_id} documents={order.documents} />
        {order.summary.can_cancel && (
          <CancelOrder
            orderId={order.summary.order_id}
            paid={order.summary.payment_method === "online"}
          />
        )}
        <Help />
      </div>
    </div>
  )
}

export default OrderDetailsTemplate
