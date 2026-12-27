import type { TaxDocument } from "@lib/data/orders"
import { showPaise } from "@lib/util/money"
import { Heading } from "@modules/common/components/ui"

import Divider from "@modules/common/components/divider"

/** The GST invoice and credit notes of an order (OP-03, AC-05). A plain link: Next would open it before anybody taps it. */
const TaxDocuments = ({
  orderId,
  documents,
}: {
  orderId: string
  documents: readonly TaxDocument[]
}) => {
  if (documents.length === 0) return null
  return (
    <div data-testid="tax-documents">
      <Heading level="h2" className="flex flex-row text-3xl-regular my-6">
        Invoice
      </Heading>
      <ul className="flex flex-col gap-y-2 txt-medium text-ui-fg-subtle">
        {documents.map(({ id, kind, number, total_paise, ready }) => (
          <li key={id} className="flex flex-wrap gap-x-3">
            <span>
              {kind === "invoice" ? "GST invoice" : "Credit note"} {number},{" "}
              {showPaise(total_paise)}
            </span>
            {ready ? (
              <a
                href={`/order/${orderId}/documents/${id}`}
                target="_blank"
                rel="noreferrer"
                className="text-ui-fg-interactive underline"
              >
                Open PDF<span className="sr-only"> of {number}</span>
              </a>
            ) : (
              <span>The PDF is being made. Please look again in a few minutes.</span>
            )}
          </li>
        ))}
      </ul>
      <Divider className="mt-8" />
    </div>
  )
}

export default TaxDocuments
