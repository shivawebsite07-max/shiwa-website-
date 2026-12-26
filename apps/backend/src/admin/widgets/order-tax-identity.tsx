import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Container, Heading, Text } from "@medusajs/ui"

import { showTime, useLoad } from "../lib/api"
import { NotLoaded } from "../lib/fields"

type Answer = {
  tax_identity: { kind: "pan" | "form97"; masked: string | null; given_at: string } | null
}

/** Only shows for orders above ₹2 lakh, where the law asks for the buyer's PAN (Task 5.4, CO-16). */
const OrderTaxIdentity = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const { data, error } = useLoad<Answer>(`/orders/${order.id}/tax-identity`)
  const given = data?.tax_identity
  if (error) return <NotLoaded title="Buyer's PAN" error={error} />
  if (!given) return null
  return (
    <Container className="flex flex-col gap-y-2 px-6 py-4">
      <Heading level="h2">Buyer's PAN</Heading>
      {given.kind === "pan" ? (
        <Text>{given.masked}</Text>
      ) : (
        <Text>
          The customer has no PAN. Complete Form 97 with them before you pack this order. Ask your
          accountant how.
        </Text>
      )}
      <Text size="small" className="text-ui-fg-subtle">
        Given on {showTime(given.given_at)}
      </Text>
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.after" })

export default OrderTaxIdentity
