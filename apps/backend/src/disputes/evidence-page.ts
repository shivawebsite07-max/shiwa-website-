/** The page of the evidence pack (Task 7.5; ADR 0038): readable for a bank, without any script, and with the photos of the parcel on it. */
import { formatINR } from "../lib/money"
import { formatIstDateTime } from "../lib/time"
import type { FileKind } from "../returns/file-types"
import type { Purpose } from "../returns/files"
import type { Evidence } from "./evidence"

export type EvidenceFile = { name: string; kind: FileKind; purpose: Purpose; sentAt: Date }

const escape = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`)
/** "return_requested" → "Return requested" */
const words = (name: string): string => {
  if (name === "whatsapp") return "WhatsApp"
  const text = name.replaceAll(/[_.]/g, " ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}
const time = (date: Date | null): string => (date ? formatIstDateTime(new Date(date)) : "")

type Cell = string | number | null
const table = (heads: string[], rows: Cell[][], none: string): string =>
  rows.length === 0
    ? `<p>${escape(none)}</p>`
    : `<table><thead><tr>${heads.map((head) => `<th>${escape(head)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`
const part = (title: string, body: string): string => `<h2>${escape(title)}</h2>${body}`

const STYLE = `body{font:14px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}
table{border-collapse:collapse;width:100%;margin:.5rem 0}th,td{border:1px solid #bbb;padding:.3rem .5rem;text-align:left;vertical-align:top}
th{background:#eee}h2{margin-top:2rem;break-after:avoid}figure{display:inline-block;margin:.5rem;break-inside:avoid}img{max-width:18rem;max-height:18rem}
figcaption{font-size:12px}`

export function evidencePage(found: Evidence, now: Date): string {
  const { order, buyer, history, payments, packed, messages, refunds, returns, disputes, files } =
    found
  const titles = new Map(order.lines.map((line) => [line.order_line_id, line.title]))
  const photos = files.filter(({ kind }) => kind === "photo")
  const videos = files.filter(({ kind }) => kind === "video")
  const body = [
    `<h1>Shiva Jewel: order ${escape(order.number)}</h1>`,
    `<p>Made on ${escape(time(now))} from the records of the shop. All times are Indian Standard Time.</p>`,
    ...(disputes.length > 0
      ? [
          part(
            "Dispute",
            table(
              ["Dispute", "Payment", "Amount", "Reason", "Kind", "Status", "Answer before"],
              disputes.map((one) => [
                one.dispute_id,
                one.payment_id,
                formatINR(one.amount_paise),
                one.reason ?? one.reason_code,
                words(one.phase),
                words(one.status),
                time(one.respond_by),
              ]),
              "",
            ),
          ),
        ]
      : []),
    part(
      "Order and customer",
      table(
        ["Order", "Placed", "Customer", "Phone", "Email", "Delivery address"],
        [
          [
            order.number,
            time(order.placed_at),
            buyer?.name || "deleted at the customer's request",
            buyer?.phone ?? null,
            buyer?.email ?? null,
            buyer?.address || "deleted at the customer's request",
          ],
        ],
        "",
      ),
    ),
    part(
      "What was bought",
      table(
        ["Piece", "Quantity", "Price"],
        [
          ...order.lines.map((line): Cell[] => [
            [line.title, line.variant_title].filter(Boolean).join(", "),
            line.quantity,
            formatINR(line.line_total_paise),
          ]),
          [
            "Discounts",
            null,
            formatINR(0 - order.discount_total_paise - order.prepaid_saving_paise),
          ],
          [
            "Delivery, gift wrap and cash fee",
            null,
            formatINR(order.shipping_paise + order.gift_wrap_paise + order.cod_fee_paise),
          ],
          ["Total, with GST", null, formatINR(order.grand_total_paise)],
        ],
        "",
      ),
    ),
    part(
      "GST invoice and credit notes",
      table(
        ["Document", "Number", "Date", "Amount"],
        found.documents.map((one) => [
          one.kind === "invoice" ? "Invoice" : `Credit note (${words(one.reason ?? "")})`,
          one.number_text,
          time(one.issued_at),
          formatINR(one.total_paise),
        ]),
        "No invoice yet.",
      ),
    ),
    part(
      "Payment",
      table(
        ["Payment", "Method", "Amount", "Time"],
        payments.map((one) => [
          one.payment_id,
          one.method,
          formatINR(one.amount_paise),
          time(one.created_at),
        ]),
        "No online payment.",
      ),
    ),
    part(
      "Packing",
      `${found.packedAt ? `<p>Packed on ${escape(time(found.packedAt))}. Each piece got a tag with its own number and was weighed.</p>` : ""}${table(
        ["Piece", "Number of the tag", "Weight"],
        packed.map((one) => [
          titles.get(one.order_line_id) ?? null,
          one.tag_number,
          `${(one.weight_dg / 10).toFixed(1)} g`,
        ]),
        "Not packed yet.",
      )}`,
    ),
    part(
      "What happened to the order",
      table(
        ["Time", "Status", "Note"],
        history.map((one) => [time(one.created_at), words(one.to_status), one.reason]),
        "Nothing yet.",
      ),
    ),
    // TODO(Task 9.3): the courier's number, tracking history and proof of delivery
    part(
      "Messages to the customer",
      table(
        ["Sent", "About", "By", "To", "Result"],
        messages.map((one) => [
          time(one.sent_at),
          words(one.event),
          words(one.channel),
          one.to_masked,
          words(one.status),
        ]),
        "No messages.",
      ),
    ),
    part(
      "Returns",
      table(
        ["Return", "Asked for", "Status", "Pieces", "Reason if refused"],
        returns.map((one) => [
          one.number,
          time(one.created_at),
          words(one.status),
          one.pieces,
          one.refuse_reason,
        ]),
        "The customer hasn't asked for a return.",
      ),
    ),
    part(
      "Refunds",
      table(
        ["Amount", "Status", "Way", "Razorpay's number", "Bank's number", "Done"],
        refunds.map((one) => [
          formatINR(one.amount_paise),
          words(one.status),
          one.way && words(one.way),
          one.gateway_refund_id,
          one.utr,
          time(one.done_at),
        ]),
        "No refunds.",
      ),
    ),
    part(
      "Photos and videos",
      photos.length + videos.length === 0
        ? "<p>None.</p>"
        : `${photos
            .map(
              ({ name, purpose, sentAt }) =>
                `<figure><img src="${escape(name)}" alt=""><figcaption>${escape(`${WHOSE[purpose]}, ${time(sentAt)}`)}</figcaption></figure>`,
            )
            .join("")}${table(
            ["Video", "What it shows", "Time"],
            videos.map(({ name, purpose, sentAt }) => [name, WHOSE[purpose], time(sentAt)]),
            "No videos.",
          )}`,
    ),
  ]
  return `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><title>Order ${escape(order.number)}</title><style>${STYLE}</style></head><body>${body.join("\n")}</body></html>\n`
}

const WHOSE: Record<Purpose, string> = {
  packing: "The parcel before it was sent",
  return: "Sent by the customer with the return",
  qc: "Our check of the returned piece",
}
