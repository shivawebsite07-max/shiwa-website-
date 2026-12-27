import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Alert } from "@medusajs/ui"

import { useLoad } from "../lib/api"

/** At the top of the order page, so nobody packs past it (PRD §20: "Admin flags orders above ₹50,000"). */
const OrderEwayBill = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const { data } = useLoad<{ needs_eway_bill: boolean }>(`/orders/${order.id}/tax-documents`)
  if (!data?.needs_eway_bill) return null
  return (
    <Alert variant="warning">
      This parcel needs an e-way bill. Make it on ewaybillgst.gov.in before the parcel leaves the
      shop, and give its number to the courier.
    </Alert>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.before" })

export default OrderEwayBill
