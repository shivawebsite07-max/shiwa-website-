/**
 * Draws invoices and credit notes as A4 pages (Task 8.2; OP-03, AD-05; PRD §20; ADR 0041). Only from what was saved with the document, so the same
 * document always gives the same file. No browser runs for this: pdfkit writes the PDF, with Noto Sans because of ₹ and names in Hindi.
 */
import { existsSync } from "node:fs"
import path from "node:path"

import { stateName } from "../lib/gst-states"
import { formatINR, type Paise } from "../lib/money"
import { formatIstDate } from "../lib/time"
import type { Party, Seller, TaxAmounts } from "./build"
import type { CreditNote, Invoice } from "./read"

/** In the project, or next to the built server (Task 2B.1 copies the folder `data`) */
const fontFile = (name: string): string => {
  const places = [
    path.resolve("data", "fonts", name),
    path.resolve("..", "..", "data", "fonts", name),
  ]
  const found = places.find((place) => existsSync(place))
  if (!found) throw new Error(`The font ${name} is missing (apps/backend/data/fonts)`)
  return found
}

const money = (paise: Paise): string => formatINR(paise, { alwaysShowPaise: true })
const rate = (bp: number): string => `${bp / 100}%`
const NOT_IN_FONT =
  /[^\n\p{Script=Latin}\p{Script=Devanagari}\u0020-\u007e\u00a0-\u00ff\u0300-\u036f\u0964\u0965\u200c\u200d\u2010-\u2026\u20b9]/gu
/** Letters that the font doesn't have would be empty boxes */
export const printable = (text: string): string => text.replace(NOT_IN_FONT, "?")

const LEFT = 40
const RIGHT = 555
const BOTTOM = 780
const WIDTH = RIGHT - LEFT
const GREY = "#666666"
const LINE = "#bbbbbb"

type Column = { title: string; width: number; align?: "left" | "right" }
type Fact = readonly [name: string, value: string]
type Doc = PDFKit.PDFDocument

async function start(title: string, number: string, seller: Seller, date: Date): Promise<Doc> {
  // Only here: a part of it is an ES module, which Jest can't load with "require" (ADR 0041)
  const { default: PDFDocument } = await import("pdfkit")
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 40, bottom: 40, left: LEFT, right: 40 },
    bufferPages: true,
    lang: "en-IN",
    info: { Title: `${title} ${number}`, Author: seller.name, CreationDate: date, ModDate: date },
  })
  doc.registerFont("regular", fontFile("NotoSans-Regular.ttf"))
  doc.registerFont("bold", fontFile("NotoSans-Bold.ttf"))
  // The place of the logo. The owner's logo comes with the design (docs/later.md)
  doc.roundedRect(LEFT, 40, 44, 44, 6).lineWidth(1).strokeColor("#8a6d3b").stroke()
  doc.font("bold").fontSize(16).fillColor("#8a6d3b").text("SJ", LEFT, 50, {
    width: 44,
    align: "center",
  })
  doc
    .fillColor("black")
    .fontSize(11)
    .text(printable(seller.name), LEFT + 54, 38, { width: 250 })
  doc
    .font("regular")
    .fontSize(8)
    .text(printable(seller.address), { width: 250 })
    .text(`GSTIN: ${seller.gstin}`)
    .text(`State: ${seller.state} (${seller.state_code})`)
  doc.font("bold").fontSize(15).text(title.toUpperCase(), 355, 38, { width: 200, align: "right" })
  doc
    .font("regular")
    .fontSize(8)
    .fillColor(GREY)
    .text("Original for recipient", { width: 200, align: "right" })
    .fillColor("black")
  doc.y = Math.max(doc.y, 96)
  return rule(doc)
}
const rule = (doc: Doc): Doc => {
  doc
    .moveTo(LEFT, doc.y + 4)
    .lineTo(RIGHT, doc.y + 4)
    .lineWidth(0.5)
    .strokeColor(LINE)
    .stroke()
  doc.y += 12
  return doc
}

/** Blocks next to each other. The next thing begins under the longest */
function columns(doc: Doc, blocks: readonly ((x: number, width: number) => void)[]): void {
  const top = doc.y
  const width = (WIDTH - 12 * (blocks.length - 1)) / blocks.length
  let lowest = top
  blocks.forEach((draw, at) => {
    doc.y = top
    draw(LEFT + at * (width + 12), width)
    lowest = Math.max(lowest, doc.y)
  })
  doc.y = lowest + 8
}
const heading = (doc: Doc, text: string, x: number, width: number) =>
  doc.font("bold").fontSize(8).fillColor(GREY).text(text, x, doc.y, { width }).fillColor("black")
const facts = (doc: Doc, all: readonly Fact[]) => (x: number, width: number) => {
  for (const [name, value] of all) {
    doc.font("regular").fontSize(8.5).fillColor(GREY)
    doc.text(`${name}: `, x, doc.y, { width, continued: true })
    doc.fillColor("black").text(printable(value))
  }
}
const party =
  (doc: Doc, title: string, who: Party, gstin: string | null) => (x: number, width: number) => {
    heading(doc, title, x, width)
    doc.font("bold").fontSize(9).text(printable(who.name), { width })
    doc
      .font("regular")
      .fontSize(8.5)
      .text(printable(who.address), { width })
      .text(printable(`${who.city} ${who.postal_code}`), { width })
      .text(printable(who.state), { width })
    if (gstin) doc.text(`GSTIN: ${gstin}`, { width })
  }

const CELL = 7.5
const SMALLEST = 5
/** An amount stays on one line: a long one, as ₹1,03,495.15 of CGST, is printed smaller */
function sizeOf(doc: Doc, text: string, { width, align }: Column): number {
  let size = CELL
  while (
    align === "right" &&
    size > SMALLEST &&
    doc.fontSize(size).widthOfString(text) > width - 6
  ) {
    size -= 0.25
  }
  return size
}

/** A table that goes on over the pages, with its head on each of them */
function table(doc: Doc, heads: readonly Column[], rows: readonly (readonly string[])[]): void {
  const row = (cells: readonly string[], isHead: boolean) => {
    doc.font(isHead ? "bold" : "regular")
    const sizes = heads.map((head, at) => (isHead ? 7 : sizeOf(doc, cells[at] ?? "", head)))
    const height =
      Math.max(
        ...heads.map(({ width }, at) =>
          doc.fontSize(sizes[at] ?? CELL).heightOfString(cells[at] ?? "", { width: width - 6 }),
        ),
      ) + 6
    if (doc.y + height > BOTTOM && !isHead) {
      doc.addPage()
      row(
        heads.map(({ title }) => title),
        true,
      )
      doc.font("regular")
    }
    const top = doc.y
    if (isHead) doc.rect(LEFT, top, WIDTH, height).fill("#f1ece2").fillColor("black")
    let x = LEFT
    cells.forEach((cell, at) => {
      const { width = 0, align = "left" } = heads[at] ?? {}
      doc.fontSize(sizes[at] ?? CELL).text(cell, x + 3, top + 3, { width: width - 6, align })
      x += width
    })
    doc
      .moveTo(LEFT, top + height)
      .lineTo(RIGHT, top + height)
      .lineWidth(0.5)
      .strokeColor(LINE)
      .stroke()
    doc.y = top + height
  }
  row(
    heads.map(({ title }) => title),
    true,
  )
  rows.forEach((cells) => row(cells.map(printable), false))
  doc.y += 8
}

/** What must stay together moves to the next page when there is no room for it */
const keep = (doc: Doc, height: number): void => {
  if (doc.y + height > BOTTOM) doc.addPage()
}

function sums(doc: Doc, all: readonly Fact[]): void {
  keep(doc, all.length * 14)
  all.forEach(([name, value], at) => {
    const isLast = at === all.length - 1
    const top = doc.y
    doc.font(isLast ? "bold" : "regular").fontSize(isLast ? 10 : 8.5)
    doc.text(name, 330, top, { width: 130 })
    doc.text(value, 460, top, { width: RIGHT - 460, align: "right" })
    doc.y = top + (isLast ? 16 : 13)
  })
}
const notes = (doc: Doc, all: readonly string[]): void => {
  keep(doc, 14 * all.length + 10)
  doc.y += 4
  for (const note of all) {
    doc
      .font("regular")
      .fontSize(8)
      .fillColor("black")
      .text(printable(note), LEFT, doc.y, { width: WIDTH })
    doc.y += 2
  }
}

const isDelhi = (supply: Invoice["supply"]): boolean => supply === "intra_state"
const taxFacts = (amounts: TaxAmounts, supply: Invoice["supply"]): Fact[] => [
  ["Taxable value", money(amounts.taxable_paise)],
  ...(isDelhi(supply)
    ? [["CGST", money(amounts.cgst_paise)] as const, ["SGST", money(amounts.sgst_paise)] as const]
    : [["IGST", money(amounts.igst_paise)] as const]),
]
const right = (title: string, width: number): Column => ({ title, width, align: "right" })

/** The numbers of the pages are written at the end, when their count is known */
async function finish(doc: Doc, number: string): Promise<Buffer> {
  const { start: first, count } = doc.bufferedPageRange()
  for (let page = first; page < first + count; page += 1) {
    doc.switchToPage(page)
    // Below the margin pdfkit would begin a new page
    doc.page.margins.bottom = 0
    doc
      .font("regular")
      .fontSize(7.5)
      .fillColor(GREY)
      .text(`${number} · Page ${page - first + 1} of ${count}`, LEFT, 805, {
        width: WIDTH,
        align: "center",
        lineBreak: false,
      })
  }
  const parts: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (part: Buffer) => parts.push(part))
    doc.on("end", () => resolve(Buffer.concat(parts)))
    doc.on("error", reject)
  })
  doc.end()
  return done
}

const PAID = { online: "Paid online", cod: "Cash on delivery" } as const
const IDENTITY = { pan: "PAN on record", form97: "Form 97 on record" } as const
const stateText = (code: string): string => `${stateName(code) ?? ""} (${code})`

export async function invoicePdf(invoice: Invoice): Promise<Buffer> {
  const { seller, buyer, ship_to, supply } = invoice
  const doc = await start("Tax invoice", invoice.number_text, seller, invoice.issued_at)
  columns(doc, [
    facts(doc, [
      ["Invoice number", invoice.number_text],
      ["Invoice date", formatIstDate(invoice.issued_at)],
      ["Place of supply", stateText(invoice.place_of_supply)],
      ["Reverse charge", "No"],
    ]),
    facts(doc, [
      ["Order", invoice.order_number],
      ["Order date", formatIstDate(invoice.ordered_at)],
      ["Payment", PAID[invoice.payment_method]],
      ...(invoice.tax_identity ? [["Tax identity", IDENTITY[invoice.tax_identity]] as const] : []),
      ...(invoice.needs_eway_bill ? [["E-way bill", "Needed for this parcel"] as const] : []),
    ]),
  ])
  columns(doc, [
    party(doc, "BILL TO", buyer, invoice.buyer_gstin),
    party(doc, "SHIP TO", ship_to ?? buyer, null),
  ])
  table(
    doc,
    [
      { title: "Description", width: isDelhi(supply) ? 108 : 140 },
      { title: "HSN / SAC", width: 40 },
      right("Qty", 22),
      right("Price incl. GST", 60),
      right("Discount", 50),
      right("Taxable value", 60),
      right("GST", 26),
      ...(isDelhi(supply) ? [right("CGST", 44), right("SGST", 44)] : [right("IGST", 56)]),
      right("Total", 61),
    ],
    invoice.lines.map((line) => [
      line.description + (line.product_code ? `\n${line.product_code}` : ""),
      line.hsn_sac,
      String(line.quantity),
      money(line.unit_price_paise),
      line.discount_paise > 0 ? money(line.discount_paise) : "–",
      money(line.taxable_paise),
      rate(line.gst_rate_bp),
      ...(isDelhi(supply)
        ? [money(line.cgst_paise), money(line.sgst_paise)]
        : [money(line.igst_paise)]),
      money(line.total_paise),
    ]),
  )
  const credit = invoice.store_credit_paise
  sums(doc, [
    ...(invoice.discount_paise > 0
      ? [
          ["Price incl. GST", money(invoice.gross_paise)] as const,
          ["Discount", money(-invoice.discount_paise)] as const,
        ]
      : []),
    ...taxFacts(invoice, supply),
    ["Invoice total", money(invoice.total_paise)],
  ])
  notes(doc, [
    `Amount in words: ${invoice.total_in_words}`,
    ...(credit > 0
      ? [
          `Paid with store credit: ${money(credit)}. ${invoice.payment_method === "cod" ? "To be paid in cash" : "Paid online"}: ${money(invoice.total_paise - credit)}.`,
        ]
      : []),
    "All pieces are imitation (fashion) jewellery.",
    "This invoice was made by computer.",
  ])
  return finish(doc, invoice.number_text)
}

const REASONS: Record<CreditNote["reason"], string> = {
  cancelled: "Order cancelled",
  returned: "Goods returned",
  undelivered: "Parcel not delivered",
  refund: "Refund for goods",
  goodwill: "Goodwill",
}

export async function creditNotePdf(note: CreditNote): Promise<Buffer> {
  const { invoice } = note
  const doc = await start("Credit note", note.number_text, invoice.seller, note.issued_at)
  columns(doc, [
    facts(doc, [
      ["Credit note number", note.number_text],
      ["Credit note date", formatIstDate(note.issued_at)],
      ["Reason", REASONS[note.reason]],
    ]),
    facts(doc, [
      ["For invoice", invoice.number_text],
      ["Invoice date", formatIstDate(invoice.issued_at)],
      ["Order", invoice.order_number],
      ["Place of supply", stateText(invoice.place_of_supply)],
    ]),
  ])
  columns(doc, [party(doc, "CUSTOMER", invoice.buyer, invoice.buyer_gstin)])
  table(
    doc,
    [
      { title: "Description", width: 157 },
      { title: "HSN / SAC", width: 48 },
      right("Qty", 28),
      right("Taxable value", 66),
      right("GST", 32),
      ...(isDelhi(invoice.supply) ? [right("CGST", 58), right("SGST", 58)] : [right("IGST", 116)]),
      right("Total", 68),
    ],
    note.lines.map((line) => [
      line.description,
      line.hsn_sac ?? "–",
      line.quantity > 0 ? String(line.quantity) : "–",
      note.reduces_gst ? money(line.taxable_paise) : "–",
      note.reduces_gst ? rate(line.gst_rate_bp) : "–",
      ...(isDelhi(invoice.supply) ? [line.cgst_paise, line.sgst_paise] : [line.igst_paise]).map(
        (paise) => (note.reduces_gst ? money(paise) : "–"),
      ),
      money(line.total_paise),
    ]),
  )
  sums(doc, [
    ...(note.reduces_gst ? taxFacts(note, invoice.supply) : []),
    ["Credit total", money(note.total_paise)],
    ...(note.goodwill_before_paise > 0
      ? [
          ["Goodwill paid before", money(-note.goodwill_before_paise)] as const,
          ["Paid back now", money(note.total_paise - note.goodwill_before_paise)] as const,
        ]
      : []),
  ])
  notes(doc, [
    // With goodwill, "Paid back now" stands right above
    `${note.goodwill_before_paise > 0 ? "Credit total" : "Amount"} in words: ${note.total_in_words}`,
    ...(note.reduces_gst ? [] : ["The GST of the invoice stays as it was."]),
    "This credit note was made by computer.",
  ])
  return finish(doc, note.number_text)
}
