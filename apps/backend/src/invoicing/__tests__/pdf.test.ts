import { mkdirSync, writeFileSync } from "node:fs"
import { extractText, getDocumentProxy } from "unpdf"
import { expect, it } from "vitest"

import { creditNotePdf, invoicePdf, printable } from "../pdf"
import type { CreditNote, Invoice } from "../read"
import { creditOf, piecesValue, totalsOf, withoutGst } from "../credit"
import { formatINR } from "../../lib/money"
import { amountInWords } from "../words"
import { ADDRESS, creditable, facts, snapshotOf } from "./sample"
import { buildInvoice } from "../build"

const AT = new Date("2026-12-28T10:00:00Z")
const invoiceOf = (
  change: Partial<Invoice> = {},
  order: Parameters<typeof snapshotOf> = [[{ unit_price_paise: 1_499_00, quantity: 2 }]],
): Invoice => ({
  ...buildInvoice(facts({ snapshot: snapshotOf(...order) })),
  id: "inv_1",
  order_id: "order_1",
  number_text: "SJ/26-27/000042",
  issued_at: AT,
  order_number: "SJ1042",
  ordered_at: AT,
  buyer_gstin: null,
  payment_method: "online",
  tax_identity: null,
  ...change,
})
/** The text of each page. With KEEP_PDFS=<folder> the files stay, to look at them */
async function read(pdf: Buffer, name: string): Promise<string[]> {
  if (process.env.KEEP_PDFS) {
    mkdirSync(process.env.KEEP_PDFS, { recursive: true })
    writeFileSync(`${process.env.KEEP_PDFS}/${name}.pdf`, pdf)
  }
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)))
  return text.map((page) => page.replace(/\s+/g, " ").trim())
}

it("OP-03: an invoice for Delhi has everything that the law asks for", async () => {
  const invoice = invoiceOf()
  const [page = "", ...more] = await read(await invoicePdf(invoice), "delhi")
  expect(more).toEqual([])
  expect(page).toMatchSnapshot()
  for (const text of [
    "TAX INVOICE",
    "GSTIN: 07AHFPM2872A1ZM",
    "SJ/26-27/000042",
    "28 Dec 2026",
    "Place of supply: Delhi (07)",
    "7117",
    "CGST",
    "SGST",
    "Paid online",
    invoice.total_in_words,
  ]) {
    expect(page).toContain(text)
  }
  expect(page).not.toContain("IGST")
  expect(page).not.toContain("98123")
  expect(page).not.toContain("?")
})

it("another state, cash, store credit, PAN and e-way bill; a name in Hindi, and one that the font doesn't have", async () => {
  const order: Parameters<typeof snapshotOf> = [
    [{ unit_price_paise: 60_000_00 }],
    { state: "08", method: "cod", credit: 500_00 },
  ]
  const [page = ""] = await read(
    await invoicePdf(
      invoiceOf(
        {
          payment_method: "cod",
          tax_identity: "pan",
          ship_to: {
            name: "आशा कुमारी",
            address: "12, குறள் Street",
            city: "Jaipur",
            state: "Rajasthan",
            postal_code: "302001",
          },
        },
        order,
      ),
    ),
    "jaipur",
  )
  expect(page).toMatchSnapshot()
  expect(page).toContain("IGST")
  expect(page).not.toContain("CGST")
  expect(page).toContain("PAN on record")
  expect(page).toContain("E-way bill: Needed")
  expect(page).toContain("Paid with store credit: ₹500.00")
  expect(page).toContain("?")
  expect(page).not.toMatch(/[A-Z]{5}\d{4}[A-Z] /)
  expect(printable("Ravi ₹ – “é” 🙂 আশা आशा")).toBe("Ravi ₹ – “é” ? ??? आशा")
})

it("sixty lines go on over the pages, each with the heads of the table and its number", async () => {
  const pieces = Array.from({ length: 60 }, (_, at) => ({ unit_price_paise: 100_00 + at }))
  const pages = await read(await invoicePdf(invoiceOf({}, [pieces])), "long")
  expect(pages.length).toBeGreaterThan(1)
  pages.forEach((page, at) => {
    expect(page).toContain(`Page ${at + 1} of ${pages.length}`)
    if (page.includes("Fake piece")) expect(page).toContain("Taxable value")
  })
  const all = pages.join(" ")
  for (let at = 1; at <= 60; at += 1) expect(all).toContain(`SJ-NS-000${at}`)
  expect(all).toContain("Amount in words")
})

it("AD-05: a credit note names its invoice; goodwill says that the GST stays", async () => {
  const invoice = invoiceOf()
  const [line] = creditable(invoice)
  if (!line) throw new Error("no line")
  const noteOf = (lines: CreditNote["lines"], more: Partial<CreditNote> = {}): CreditNote => ({
    id: "crn_1",
    order_id: "order_1",
    number_text: "CN/26-27/000007",
    issued_at: new Date("2026-12-31T20:00:00Z"),
    reason: "returned",
    reduces_gst: true,
    ...totalsOf(lines),
    goodwill_before_paise: 0,
    total_in_words: amountInWords(totalsOf(lines).total_paise),
    invoice,
    lines,
    ...more,
  })
  const returned = noteOf([creditOf(line, piecesValue(line, 1), 1)])
  const [page = ""] = await read(await creditNotePdf(returned), "credit-note")
  expect(page).toMatchSnapshot()
  for (const text of [
    "CREDIT NOTE",
    "CN/26-27/000007",
    // After midnight in India
    "1 Jan 2027",
    "For invoice: SJ/26-27/000042",
    "Goods returned",
    returned.total_in_words,
  ]) {
    expect(page).toContain(text)
  }
  const goodwill = noteOf([withoutGst("Goodwill for order SJ1042", 50_00)], {
    reason: "goodwill",
    reduces_gst: false,
  })
  const [other = ""] = await read(await creditNotePdf(goodwill), "goodwill")
  expect(other).toContain("The GST of the invoice stays as it was.")
  expect(other).toContain("₹50.00")
  expect(page).not.toContain("Goodwill")
  // Everything is back now, and the ₹50 went back before
  const last = noteOf([creditOf(line, line.total_paise, line.quantity)], {
    goodwill_before_paise: 50_00,
  })
  const [all = ""] = await read(await creditNotePdf(last), "all-back")
  expect(all).toContain("Goodwill paid before -₹50.00")
  expect(all).toContain("Credit total in words: Rupees Two Thousand Nine Hundred Forty-Eight Only")
  expect(all).toMatch(/Credit total ₹2,948\.00 .*Paid back now ₹2,898\.00/)
})

it("long amounts stay on one line: ₹99,99,999 for one piece, with a large discount", async () => {
  const order: Parameters<typeof snapshotOf> = [[{ unit_price_paise: 99_99_999_00, quantity: 1 }]]
  const invoice = invoiceOf({}, order)
  const [line] = invoice.lines
  const long = [line?.taxable_paise, line?.cgst_paise, line?.sgst_paise, line?.total_paise]
  const discounted = invoiceOf({
    lines: [
      {
        ...(line as Invoice["lines"][number]),
        gross_paise: 99_99_999_00 + 12_34_567_89,
        discount_paise: 12_34_567_89,
      },
    ],
  })
  const [page = "", ...more] = await read(await invoicePdf(discounted), "long-amounts")
  expect(more).toEqual([])
  for (const paise of [...long, 12_34_567_89]) {
    // Broken into two lines there would be a space in it
    expect(page).toContain(formatINR(paise ?? 0, { alwaysShowPaise: true }))
  }
})

it("the same document gives the same file, whenever it is made", async () => {
  const [one, two] = [await invoicePdf(invoiceOf()), await invoicePdf(invoiceOf())]
  expect(one.equals(two)).toBe(true)
  expect(one.length).toBeLessThan(150_000)
  // An address that the storage gives out must not be guessable from the file, and nobody is named in its title
  expect(one.toString("latin1")).not.toContain(ADDRESS.first_name)
})
