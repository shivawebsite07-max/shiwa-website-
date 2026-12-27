/**
 * What the accountant gets every month (Task 8.2; AD-05, AD-10; PRD §17, §20; ADR 0041): only what is written on invoices and credit notes, in the
 * month of their date in India. No names, phones or addresses: every sheet can be sent by email, and each row has its number.
 *
 * All sales are to buyers without a GSTIN: the shop doesn't ask for one yet.
 */
import { csvFile, csvText } from "../lib/csv"
import type { Sql } from "../lib/db"
import { stateName } from "../lib/gst-states"
import { fromPaise, type Paise } from "../lib/money"
import { formatIstDate } from "../lib/time"
import { orderNumber } from "../orders/find-for-tracking"

export const MONTH = /^20\d\d-(0[1-9]|1[0-2])$/

/** Sales to another state above this amount are reported one by one (GSTR-1, table 5; ₹1 lakh since August 2024) */
export const LARGE_INTER_STATE = 100_000_00

const inMonth = (column: string) =>
  `${column} >= ?::date::timestamp at time zone 'Asia/Kolkata' and ${column} < (?::date + interval '1 month')::timestamp at time zone 'Asia/Kolkata'`
const daysOf = (month: string): [string, string] => [`${month}-01`, `${month}-01`]

const NAMES = ["taxable", "cgst", "sgst", "igst", "total"] as const
type Tax = Record<`${(typeof NAMES)[number]}_paise`, Paise>
const taxOf = (alias: string) =>
  NAMES.map((name) => `${alias}.${name}_paise::float8 as ${name}_paise`).join(", ")
const taxCells = (row: Tax) => NAMES.map((name) => fromPaise(row[`${name}_paise`]))
const TAX_HEAD = ["Taxable value", "CGST", "SGST", "IGST", "Total"]
const sumOf = <Row>(rows: readonly Row[], amount: (row: Row) => number) =>
  rows.reduce((sum, row) => sum + amount(row), 0)
const taxSums = (rows: readonly Tax[]) =>
  NAMES.map((name) => fromPaise(sumOf(rows, (row) => row[`${name}_paise`])))

const place = (code: string) => csvText(`${code}-${stateName(code) ?? ""}`)
const date = (at: Date) => csvText(formatIstDate(at))
const rate = (bp: number) => String(bp / 100)

/** `label` in the first column, sums from column `from` on */
const sheet = (
  head: readonly string[],
  rows: readonly (readonly string[])[],
  sums?: readonly string[],
): string => {
  const empty = Array.from({ length: head.length - 1 - (sums?.length ?? 0) }, () => "")
  return csvFile([
    head.map(csvText).join(","),
    ...rows.map((row) => row.join(",")),
    ...(sums ? [["Sum", ...empty, ...sums].join(",")] : []),
  ])
}

type InvoiceRow = Tax & {
  number_text: string
  issued_at: Date
  order_number: string
  place_of_supply: string
  payment_method: "online" | "cod"
  buyer_gstin: string | null
  needs_eway_bill: boolean
}
const invoicesOf = (sql: Sql, month: string) =>
  sql<InvoiceRow>(
    `select i.number_text, i.issued_at, i.order_number, i.place_of_supply, i.payment_method, i.buyer_gstin, i.needs_eway_bill, ${taxOf("i")}
     from invoice i where ${inMonth("i.issued_at")} order by i.series, i.number`,
    daysOf(month),
  )
async function invoices(sql: Sql, month: string): Promise<string> {
  const rows = await invoicesOf(sql, month)
  return sheet(
    [
      "Invoice number",
      "Invoice date",
      "Order",
      "Place of supply",
      "Buyer GSTIN",
      "Payment",
      "E-way bill needed",
      ...TAX_HEAD,
    ],
    rows.map((row) => [
      csvText(row.number_text),
      date(row.issued_at),
      csvText(row.order_number),
      place(row.place_of_supply),
      csvText(row.buyer_gstin),
      row.payment_method === "cod" ? "Cash on delivery" : "Online",
      row.needs_eway_bill ? "Yes" : "No",
      ...taxCells(row),
    ]),
    taxSums(rows),
  )
}

type NoteRow = Tax & {
  number_text: string
  issued_at: Date
  invoice_number: string
  invoice_date: Date
  order_number: string
  place_of_supply: string
  reason: string
  reduces_gst: boolean
  goodwill_before_paise: Paise
}
async function creditNotes(sql: Sql, month: string): Promise<string> {
  const rows = await sql<NoteRow>(
    `select c.number_text, c.issued_at, i.number_text as invoice_number, i.issued_at as invoice_date, i.order_number, i.place_of_supply, c.reason,
       c.reduces_gst, c.goodwill_before_paise::float8 as goodwill_before_paise, ${taxOf("c")}
     from credit_note c join invoice i on i.id = c.invoice_id where ${inMonth("c.issued_at")} order by c.series, c.number`,
    daysOf(month),
  )
  return sheet(
    [
      "Credit note number",
      "Credit note date",
      "For invoice",
      "Invoice date",
      "Order",
      "Place of supply",
      "Reason",
      "Lowers the GST",
      "Goodwill before, in the total",
      ...TAX_HEAD,
    ],
    rows.map((row) => [
      csvText(row.number_text),
      date(row.issued_at),
      csvText(row.invoice_number),
      date(row.invoice_date),
      csvText(row.order_number),
      place(row.place_of_supply),
      row.reason,
      row.reduces_gst ? "Yes" : "No",
      fromPaise(row.goodwill_before_paise),
      ...taxCells(row),
    ]),
    taxSums(rows),
  )
}

/** Lines of invoices with "+", and of credit notes that lower the GST with "−", in the month of their own date */
const MOVES = `select l.hsn_sac, l.gst_rate_bp, l.quantity, i.supply, i.place_of_supply, i.total_paise as invoice_paise, 1 as sign, ${NAMES.map((name) => `l.${name}_paise`).join(", ")}
    from invoice_line l join invoice i on i.id = l.invoice_id where ${inMonth("i.issued_at")}
  union all
  select l.hsn_sac, l.gst_rate_bp, l.quantity, i.supply, i.place_of_supply, i.total_paise, -1, ${NAMES.map((name) => `l.${name}_paise`).join(", ")}
    from credit_note_line l join credit_note c on c.id = l.credit_note_id join invoice i on i.id = c.invoice_id
    where c.reduces_gst and ${inMonth("c.issued_at")}`
const NET = NAMES.map((name) => `sum(m.sign * m.${name}_paise)::float8 as ${name}_paise`).join(", ")
const PARTS = `sum(m.taxable_paise) filter (where m.sign = 1)::float8 as sold_paise, sum(m.taxable_paise) filter (where m.sign = -1)::float8 as credited_paise`
type Net = Tax & { sold_paise: Paise | null; credited_paise: Paise | null; gst_rate_bp: number }
const NET_HEAD = ["Sold (taxable)", "Credited (taxable)", ...TAX_HEAD]
const netCells = (row: Net) => [
  fromPaise(row.sold_paise ?? 0),
  fromPaise(row.credited_paise ?? 0),
  ...taxCells(row),
]
const netSums = (rows: readonly Net[]) => [
  fromPaise(sumOf(rows, (row) => row.sold_paise ?? 0)),
  fromPaise(sumOf(rows, (row) => row.credited_paise ?? 0)),
  ...taxSums(rows),
]
const twice = (month: string) => [...daysOf(month), ...daysOf(month)]

async function salesByState(sql: Sql, month: string): Promise<string> {
  const rows = await sql<Net & { supply: string; place_of_supply: string; is_large: boolean }>(
    `select m.supply, m.place_of_supply, m.gst_rate_bp, (m.supply = 'inter_state' and m.invoice_paise > ?) as is_large, ${PARTS}, ${NET}
     from (${MOVES}) m group by 1, 2, 3, 4 order by 4, 2, 3`,
    [LARGE_INTER_STATE, ...twice(month)],
  )
  return sheet(
    ["Kind", "Place of supply", "Rate %", ...NET_HEAD],
    rows.map((row) => [
      row.is_large
        ? "Another state above 1 lakh"
        : row.supply === "inter_state"
          ? "Another state"
          : "Same state",
      place(row.place_of_supply),
      rate(row.gst_rate_bp),
      ...netCells(row),
    ]),
    netSums(rows),
  )
}

async function largeInterState(sql: Sql, month: string): Promise<string> {
  type Row = Tax &
    Pick<InvoiceRow, "number_text" | "issued_at" | "place_of_supply"> & {
      gst_rate_bp: number
      invoice_paise: Paise
    }
  const rows = await sql<Row>(
    `select i.number_text, i.issued_at, i.place_of_supply, i.total_paise::float8 as invoice_paise, l.gst_rate_bp,
       ${NAMES.map((name) => `sum(l.${name}_paise)::float8 as ${name}_paise`).join(", ")}
     from invoice i join invoice_line l on l.invoice_id = i.id
     where i.supply = 'inter_state' and i.total_paise > ? and ${inMonth("i.issued_at")}
     group by i.id, l.gst_rate_bp order by i.series, i.number, l.gst_rate_bp`,
    [LARGE_INTER_STATE, ...daysOf(month)],
  )
  return sheet(
    ["Invoice number", "Invoice date", "Place of supply", "Invoice value", "Rate %", ...TAX_HEAD],
    rows.map((row) => [
      csvText(row.number_text),
      date(row.issued_at),
      place(row.place_of_supply),
      fromPaise(row.invoice_paise),
      rate(row.gst_rate_bp),
      ...taxCells(row),
    ]),
    taxSums(rows),
  )
}

async function hsnSummary(sql: Sql, month: string): Promise<string> {
  const rows = await sql<Net & { hsn_sac: string; sold: number; credited: number }>(
    `select m.hsn_sac, m.gst_rate_bp, coalesce(sum(m.quantity) filter (where m.sign = 1), 0)::int as sold,
       coalesce(sum(m.quantity) filter (where m.sign = -1), 0)::int as credited, ${PARTS}, ${NET}
     from (${MOVES}) m group by 1, 2 order by 1, 2`,
    twice(month),
  )
  return sheet(
    ["HSN / SAC", "Rate %", "Unit", "Pieces sold", "Pieces credited", ...NET_HEAD],
    rows.map((row) => [
      csvText(row.hsn_sac),
      rate(row.gst_rate_bp),
      // Services have codes that begin with 99, and no unit
      row.hsn_sac.startsWith("99") ? "NA" : "PCS",
      String(row.sold),
      String(row.credited),
      ...netCells(row),
    ]),
    netSums(rows),
  )
}

/** Numbers are given without gaps, so from the first to the last nothing is missing. Only after a backup was brought back can it be more than 0 */
async function documentsIssued(sql: Sql, month: string): Promise<string> {
  const rows = await sql<{
    kind: string
    first: string
    last: string
    count: number
    missing: number
  }>(
    ["invoice", "credit_note"]
      .map(
        (table) =>
          `select '${table}' as kind, series, (array_agg(number_text order by number))[1] as first, (array_agg(number_text order by number desc))[1] as last,
             count(*)::int as count, (max(number) - min(number) + 1 - count(*))::int as missing from ${table} d where ${inMonth("d.issued_at")} group by series`,
      )
      .join(" union all ") + " order by kind desc, series",
    twice(month),
  )
  return sheet(
    ["Document", "From", "To", "Count", "Cancelled", "Missing"],
    rows.map((row) => [
      row.kind === "invoice" ? "Invoice" : "Credit note",
      csvText(row.first),
      csvText(row.last),
      String(row.count),
      // An invoice is never cancelled, it gets a credit note
      "0",
      String(row.missing),
    ]),
  )
}

const WAYS: Record<string, string> = {
  original: "The way it was paid (Razorpay)",
  store_credit: "Store credit",
  upi: "UPI",
  bank: "Bank transfer",
}
async function refunds(sql: Sql, month: string): Promise<string> {
  type Row = {
    done_at: Date
    number: number | null
    reason: string
    way: string | null
    paise: Paise
    note: string | null
    reference: string | null
  }
  const rows = await sql<Row>(
    `select d.done_at, o.display_id as number, d.reason, d.way, d.paise::float8 as paise, c.number_text as note, d.reference
     from (
       select id, done_at, order_id, reason, way, amount_paise as paise, coalesce(gateway_refund_id, utr) as reference from refund_request where status = 'completed'
       union all
       -- Made by hand in Razorpay's dashboard: only the ledger knows it
       select l.id, l.occurred_at, l.order_id, 'made_in_dashboard', 'original', l.amount_paise, l.reference from money_ledger l
       where l.type = 'refund' and l.refund_id is null and l.reverses is null and not exists (select 1 from money_ledger x where x.reverses = l.id)
     ) d left join "order" o on o.id = d.order_id left join credit_note c on c.source = 'refund:' || d.id
     where ${inMonth("d.done_at")} order by d.done_at, d.id`,
    daysOf(month),
  )
  return sheet(
    ["Refund date", "Order", "Reason", "Way", "Credit note", "Refund or bank number", "Amount"],
    rows.map((row) => [
      date(row.done_at),
      csvText(row.number === null ? null : orderNumber(row.number)),
      row.reason,
      csvText(row.way && (WAYS[row.way] ?? row.way)),
      csvText(row.note),
      csvText(row.reference),
      fromPaise(row.paise),
    ]),
    [fromPaise(sumOf(rows, ({ paise }) => paise))],
  )
}

export const SHEETS = {
  invoices,
  "credit-notes": creditNotes,
  "sales-by-state-and-rate": salesByState,
  "large-sales-to-other-states": largeInterState,
  "hsn-summary": hsnSummary,
  "documents-issued": documentsIssued,
  refunds,
} as const
export type SheetName = keyof typeof SHEETS
export const SHEET_NAMES = Object.keys(SHEETS) as SheetName[]
export const sheetFileName = (name: SheetName, month: string): string =>
  `shiva-jewel-${name}-${month}.csv`

/** The month before `now`, in India: "2026-11" in December */
export function monthBefore(now: Date): string {
  const day = new Date(now.getTime() + 330 * 60_000)
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() - 1, 1))
    .toISOString()
    .slice(0, 7)
}

/** For the admin page: the documents of a month, newest first, and what they come to */
export async function documentsOfMonth(
  sql: Sql,
  month: string,
  { limit, offset }: { limit: number; offset: number },
) {
  // As money goodwill counts once, also when a later note has taken it in
  const all = `(select 'invoice' as kind, id, order_id, number_text, issued_at, total_paise, tax_paise, total_paise as back_paise, null as reason from invoice
    union all select 'credit_note', id, order_id, number_text, issued_at, total_paise, tax_paise, total_paise - goodwill_before_paise, reason from credit_note)`
  const [documents, sums] = await Promise.all([
    sql(
      `select d.kind, d.id, d.order_id, d.number_text, d.issued_at, d.total_paise::float8 as total_paise, d.reason, f.made_at is not null as ready
       from ${all} d left join tax_document_file f on f.document_id = d.id where ${inMonth("d.issued_at")}
       order by d.issued_at desc, d.number_text desc limit ? offset ?`,
      [...daysOf(month), limit, offset],
    ),
    sql<{ kind: "invoice" | "credit_note"; count: number; total_paise: Paise; tax_paise: Paise }>(
      `select d.kind, count(*)::int as count, sum(d.back_paise)::float8 as total_paise, sum(d.tax_paise)::float8 as tax_paise
       from ${all} d where ${inMonth("d.issued_at")} group by d.kind`,
      daysOf(month),
    ),
  ])
  const none = { count: 0, total_paise: 0, tax_paise: 0 }
  const of = (wanted: string) => {
    const { kind: _kind, ...found } = sums.find(({ kind }) => kind === wanted) ?? {
      kind: wanted,
      ...none,
    }
    return found
  }
  const [invoices, credit_notes] = [of("invoice"), of("credit_note")]
  return {
    documents,
    count: invoices.count + credit_notes.count,
    limit,
    offset,
    sums: { invoices, credit_notes },
  }
}
