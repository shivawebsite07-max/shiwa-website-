import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Input, Text } from "@medusajs/ui"
import { useState } from "react"

import { useLoad } from "../../lib/api"
import { Field, Problem } from "../../lib/fields"
import { rupeesOf } from "../../lib/money"
import { TaxDocuments, type TaxDocumentRow } from "../../lib/tax-documents"

type Sums = { count: number; total_paise: number; tax_paise: number }
type Answer = {
  documents: TaxDocumentRow[]
  count: number
  sums: { invoices: Sums; credit_notes: Sums }
}
const PAGE = 50
const SHEETS = [
  ["invoices", "Invoices"],
  ["credit-notes", "Credit notes"],
  ["sales-by-state-and-rate", "Sales by state and rate"],
  ["large-sales-to-other-states", "Sales above ₹1 lakh to other states"],
  ["hsn-summary", "HSN summary"],
  ["documents-issued", "Document numbers"],
  ["refunds", "Refunds"],
] as const

/** "2026-12", in India */
const thisMonth = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)

/** Invoices and credit notes of a month, and the files for the accountant (Task 8.2; AD-05, AD-10). */
const GstPage = () => {
  const [month, setMonth] = useState(thisMonth)
  const [offset, setOffset] = useState(0)
  const { data, error } = useLoad<Answer>(
    `/tax-documents?month=${month}&limit=${PAGE}&offset=${offset}`,
  )
  const file = (sheet?: string) =>
    `/admin/tax-documents/export?month=${month}${sheet ? `&sheet=${sheet}` : ""}`
  const line = (name: string, { count, total_paise, tax_paise }: Sums) =>
    `${name}: ${count}, together ${rupeesOf(total_paise)}, of which GST ${rupeesOf(tax_paise)}`
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-4 px-6 py-4">
        <Heading>GST invoices</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Every order gets its invoice by itself, and every refund its credit note. The files are
          for your accountant. They hold numbers and amounts, but no names or addresses.
        </Text>
        <div className="max-w-xs">
          <Field label="Month">
            <Input
              type="month"
              value={month}
              max={thisMonth()}
              onChange={(event) => {
                if (!/^20\d\d-\d\d$/.test(event.target.value)) return
                setMonth(event.target.value)
                setOffset(0)
              }}
            />
          </Field>
        </div>
        <Problem text={error} />
        {data && (
          <Text size="small">
            {line("Invoices", data.sums.invoices)}
            <br />
            {line("Credit notes", data.sums.credit_notes)}
          </Text>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="small" asChild>
            <a href={file()}>All files as ZIP</a>
          </Button>
          {SHEETS.map(([name, label]) => (
            <Button key={name} size="small" variant="secondary" asChild>
              <a href={file(name)}>{label}</a>
            </Button>
          ))}
        </div>
      </div>
      {data?.count === 0 && (
        <Text size="small" className="px-6 py-4">
          Nothing in this month.
        </Text>
      )}
      {data && data.count > 0 && <TaxDocuments rows={data.documents} />}
      {data && data.count > PAGE && (
        <div className="flex gap-2 px-6 py-4">
          <Button
            size="small"
            variant="secondary"
            disabled={offset === 0}
            onClick={() => setOffset(offset - PAGE)}
          >
            Newer
          </Button>
          <Button
            size="small"
            variant="secondary"
            disabled={offset + PAGE >= data.count}
            onClick={() => setOffset(offset + PAGE)}
          >
            Older
          </Button>
        </div>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "GST invoices" })

export default GstPage
