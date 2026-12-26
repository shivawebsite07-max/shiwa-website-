import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Container, Heading, Text } from "@medusajs/ui"

import { useLoad } from "../lib/api"
import { NotLoaded } from "../lib/fields"

/** Only shows for orders with gift wrap (Task 5.6, CT-08). */
const OrderGiftWrap = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const { data, error } = useLoad<{ gift_wrap: { message: string | null } | null }>(
    `/orders/${order.id}/gift-wrap`,
  )
  const wrap = data?.gift_wrap
  if (error) return <NotLoaded title="Gift wrap" error={error} />
  if (!wrap) return null
  return (
    <Container className="flex flex-col gap-y-2 px-6 py-4">
      <Heading level="h2">Gift wrap</Heading>
      <Text>Wrap this order as a gift.</Text>
      <Text className="whitespace-pre-line">
        {wrap.message ? `Text for the card: ${wrap.message}` : "The customer left the card empty."}
      </Text>
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.after" })

export default OrderGiftWrap
