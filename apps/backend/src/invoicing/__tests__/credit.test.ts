import fc from "fast-check"
import { expect, it } from "vitest"

import {
  creditOf,
  piecesValue,
  shareAmount,
  totalsOf,
  withoutGst,
  type CreditableLine,
} from "../credit"
import { creditable, invoiceFor } from "./sample"

/** What the next note finds after this one */
function credit(lines: CreditableLine[], shares: ReadonlyMap<string, number>, pieces = 0) {
  const note = lines.flatMap((line) => {
    const total = shares.get(line.id) ?? 0
    return total === 0 ? [] : [creditOf(line, total, line.kind === "product" ? pieces : 0)]
  })
  const next = lines.map((line) => {
    const mine = note.find(({ invoice_line_id }) => invoice_line_id === line.id)
    if (!mine) return line
    const { credited } = line
    return {
      ...line,
      credited: {
        quantity: credited.quantity + mine.quantity,
        taxable_paise: credited.taxable_paise + mine.taxable_paise,
        cgst_paise: credited.cgst_paise + mine.cgst_paise,
        sgst_paise: credited.sgst_paise + mine.sgst_paise,
        igst_paise: credited.igst_paise + mine.igst_paise,
        tax_paise: credited.tax_paise + mine.tax_paise,
        total_paise: credited.total_paise + mine.total_paise,
      },
    }
  })
  return { note, next }
}

it("AD-05: a full credit note has exactly the amounts of the invoice", () => {
  for (const state of ["07", "29"]) {
    const invoice = invoiceFor(
      [{ unit_price_paise: 1_333_33, quantity: 3 }, { unit_price_paise: 99_99 }],
      { state, wrap: 49_00 },
    )
    const { note } = credit(
      creditable(invoice),
      shareAmount(creditable(invoice), invoice.total_paise, []),
    )
    const { taxable_paise, cgst_paise, sgst_paise, igst_paise, tax_paise, total_paise } = invoice
    expect(totalsOf(note)).toEqual({
      taxable_paise,
      cgst_paise,
      sgst_paise,
      igst_paise,
      tax_paise,
      total_paise,
    })
  }
})

it("RX-03: pieces first, then delivery and the other charges, then the rest", () => {
  const invoice = invoiceFor(
    [{ unit_price_paise: 1_000_00, quantity: 2 }, { unit_price_paise: 500_00 }],
    { method: "cod" },
  )
  const lines = creditable(invoice)
  const [first, second, delivery, fee] = lines
  if (!first || !second || !delivery || !fee) throw new Error("four lines")
  const piece = new Map([[first.id, piecesValue(first, 1)]])
  const charges = new Map([delivery, fee].map((line) => [line.id, line.total_paise]))
  const share = (amount: number) => Object.fromEntries(shareAmount(lines, amount, [piece, charges]))
  expect(share(1_000_00)).toMatchObject({ [first.id]: 1_000_00 })
  // The pickup fee was taken off
  expect(share(901_00)[first.id]).toBe(901_00)
  expect(share(1_128_00)).toMatchObject({
    [first.id]: 1_000_00,
    [delivery.id]: 79_00,
    [fee.id]: 49_00,
  })
  expect(share(1_128_00)[second.id] ?? 0).toBe(0)
  expect(() => shareAmount(lines, invoice.total_paise + 1, [])).toThrow("no room")
})

it("Every split of a refund adds up to the invoice, never above a line, and never below zero", () => {
  const paise = fc.integer({ min: 1, max: 5_00_000 })
  fc.assert(
    fc.property(
      fc.array(fc.record({ price: paise, quantity: fc.integer({ min: 1, max: 4 }) }), {
        minLength: 1,
        maxLength: 4,
      }),
      fc.constantFrom("07", "33"),
      fc.constantFrom(0, 300, 1800),
      fc.array(fc.integer({ min: 1, max: 100 }), { minLength: 1, maxLength: 6 }),
      (pieces, state, gst_rate_bp, cuts) => {
        const invoice = invoiceFor(
          pieces.map(({ price, quantity }) => ({
            unit_price_paise: price,
            quantity,
            gst_rate_bp,
          })),
          { state, method: "cod" },
        )
        let lines = creditable(invoice)
        let left = invoice.total_paise
        const notes = []
        for (const [at, cut] of cuts.entries()) {
          const amount = at === cuts.length - 1 ? left : Math.floor((left * cut) / 100)
          if (amount === 0) continue
          const { note, next } = credit(lines, shareAmount(lines, amount, []))
          expect(totalsOf(note).total_paise).toBe(amount)
          for (const line of note) {
            expect(line.taxable_paise + line.tax_paise).toBe(line.total_paise)
            expect(line.cgst_paise + line.sgst_paise + line.igst_paise).toBe(line.tax_paise)
            expect(
              Math.min(line.taxable_paise, line.cgst_paise, line.sgst_paise, line.igst_paise),
            ).toBeGreaterThanOrEqual(0)
          }
          notes.push(...note)
          lines = next
          left -= amount
        }
        const { taxable_paise, cgst_paise, sgst_paise, igst_paise } = invoice
        expect(totalsOf(notes)).toMatchObject({ taxable_paise, cgst_paise, sgst_paise, igst_paise })
      },
    ),
    { numRuns: 300 },
  )
})

it("The pieces of a line together cost exactly the line, whichever comes back first", () => {
  const [line] = creditable(invoiceFor([{ unit_price_paise: 33_33, quantity: 3 }]))
  if (!line) throw new Error("one line")
  const value = (credited: number) =>
    piecesValue({ ...line, credited: { ...line.credited, quantity: credited } }, 1)
  expect(value(0) + value(1) + value(2)).toBe(line.total_paise)
})

it("Goodwill that leaves the GST alone is money only", () => {
  expect(totalsOf([withoutGst("Goodwill", 100_00)])).toEqual({
    taxable_paise: 0,
    cgst_paise: 0,
    sgst_paise: 0,
    igst_paise: 0,
    tax_paise: 0,
    total_paise: 100_00,
  })
})
