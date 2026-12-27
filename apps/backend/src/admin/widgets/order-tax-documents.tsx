import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Container, Heading, Text } from "@medusajs/ui"

import { useLoad } from "../lib/api"
import { NotLoaded } from "../lib/fields"
import { TaxDocuments, type TaxDocumentRow } from "../lib/tax-documents"

/** The invoice of an order and its credit notes (Task 8.2, OP-03). */
const OrderTaxDocuments = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const { data, error } = useLoad<{ documents: TaxDocumentRow[] }>(
    `/orders/${order.id}/tax-documents`,
  )
  if (error) return <NotLoaded title="GST invoice" error={error} />
  if (!data) return null
  return (
    <Container className="divide-y p-0">
      <Heading level="h2" className="px-6 py-4">
        GST invoice
      </Heading>
      {data.documents.length === 0 ? (
        <Text size="small" className="px-6 py-4">
          No invoice yet. A cash order gets it when it is packed.
        </Text>
      ) : (
        <TaxDocuments rows={data.documents} />
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.after" })

export default OrderTaxDocuments
