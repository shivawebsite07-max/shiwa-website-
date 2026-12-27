import { Badge, Table } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { rupeesOf } from "./money"
import { showTime } from "./api"

export type TaxDocumentRow = {
  id: string
  kind: "invoice" | "credit_note"
  number_text: string
  issued_at: string
  total_paise: number
  order_id?: string
  reason: string | null
  ready: boolean
}

/** Invoices and credit notes with their PDFs. The link leads to the file and ends after a few minutes. */
export const TaxDocuments = ({ rows }: { rows: readonly TaxDocumentRow[] }) => (
  <Table>
    <Table.Body>
      {rows.map((row) => (
        <Table.Row key={row.id}>
          <Table.Cell>{row.number_text}</Table.Cell>
          <Table.Cell>
            {row.kind === "invoice" ? (
              "Invoice"
            ) : (
              <Badge size="2xsmall">Credit note: {row.reason}</Badge>
            )}
          </Table.Cell>
          <Table.Cell>{showTime(row.issued_at)}</Table.Cell>
          <Table.Cell>{rupeesOf(row.total_paise)}</Table.Cell>
          {row.order_id && (
            <Table.Cell>
              <Link className="text-ui-fg-interactive" to={`/orders/${row.order_id}`}>
                Order
              </Link>
            </Table.Cell>
          )}
          <Table.Cell>
            {row.ready ? (
              <a
                className="text-ui-fg-interactive"
                href={`/admin/tax-documents/${row.id}/file`}
                target="_blank"
                rel="noreferrer"
              >
                Open PDF
              </a>
            ) : (
              "PDF is being made"
            )}
          </Table.Cell>
        </Table.Row>
      ))}
    </Table.Body>
  </Table>
)
