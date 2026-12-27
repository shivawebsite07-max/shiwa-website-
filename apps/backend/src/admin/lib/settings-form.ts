/** What the shop settings page shows and how typed text becomes the API's values. No React, so it is tested. */
import { fromPaise, toPaise } from "../../lib/money"

type Kind =
  "rupees" | "percent" | "number" | "grams" | "text" | "long" | "yesno" | "pincodes" | "holidays"
export type SettingField = { name: string; label: string; kind: Kind; hint?: string }
export type Group = { name: string; title: string; note?: string; fields: SettingField[] }

/** Emergency switches and the prepaid saving have their own controls on the page. */
export const GROUPS: Group[] = [
  {
    name: "storefront",
    title: "Announcement bar",
    fields: [
      {
        name: "announcement_bar",
        label: "Text at the top of every page",
        kind: "text",
        hint: "Change it too when you change the free-shipping amount or switch COD off. Empty: no bar.",
      },
    ],
  },
  {
    name: "shipping",
    title: "Shipping",
    fields: [
      {
        name: "free_shipping_threshold_paise",
        label: "Free shipping from (₹)",
        kind: "rupees",
        hint: "Checked after coupons. Normally 999",
      },
      {
        name: "standard_shipping_fee_paise",
        label: "Shipping fee below that (₹)",
        kind: "rupees",
        hint: "Normally 79",
      },
      {
        name: "same_day_fee_paise",
        label: "Same-day delivery fee (₹)",
        kind: "rupees",
        hint: "Normally 149",
      },
      {
        name: "same_day_cutoff_ist",
        label: "Same-day orders until (Indian time)",
        kind: "text",
        hint: "Normally 13:00",
      },
      {
        name: "same_day_pincodes",
        label: "Pincodes with same-day delivery",
        kind: "pincodes",
        hint: "One per line, or a range such as 122001-122018. Empty: same-day delivery isn't offered.",
      },
      {
        name: "undeliverable_pincodes",
        label: "Pincodes we can't deliver to",
        kind: "pincodes",
        hint: "One per line, or a range. Only same-day delivery stays possible there.",
      },
      {
        name: "dispatch_days_min",
        label: "Ready pieces leave the shop after at least (working days)",
        kind: "number",
        hint: "Normally 1",
      },
      {
        name: "dispatch_days_max",
        label: "Ready pieces leave the shop after at most (working days)",
        kind: "number",
        hint: "Normally 2",
      },
      {
        name: "transit_days_min",
        label: "The courier needs at least (working days)",
        kind: "number",
        hint: "Normally 2",
      },
      {
        name: "transit_days_max",
        label: "The courier needs at most (working days)",
        kind: "number",
        hint: "Normally 5. Customers see the latest day",
      },
      {
        name: "holidays",
        label: "Holidays without deliveries, besides Sundays",
        kind: "holidays",
        hint: "One per line: 26 Jan (every year) or 29 Oct 2027 (that day only)",
      },
    ],
  },
  {
    name: "cod",
    title: "Cash on delivery",
    note: "To stop COD at once, use the switch at the top.",
    fields: [
      {
        name: "cod_max_order_paise",
        label: "Highest order value (₹)",
        kind: "rupees",
        hint: "Normally 5000. By law always below ₹2,00,000",
      },
      { name: "cod_fee_paise", label: "COD fee (₹)", kind: "rupees", hint: "Normally 49" },
      {
        name: "cod_blocked_pincodes",
        label: "Pincodes without COD",
        kind: "pincodes",
        hint: "One per line, or a range",
      },
      {
        name: "cod_max_refusals",
        label: "Refused parcels until COD is blocked",
        kind: "number",
        hint: "Normally 2",
      },
      {
        name: "cod_confirm_call_after_hours",
        label: "Call the customer after (hours)",
        kind: "number",
        hint: "If nobody confirmed. Normally 12",
      },
      {
        name: "cod_auto_cancel_hours",
        label: "Cancel without confirmation after (hours)",
        kind: "number",
        hint: "Normally 24",
      },
      {
        name: "cod_remittance_days",
        label: "Tell me when the courier hasn't paid out after (days)",
        kind: "number",
        hint: "Counted from the delivery. Normally 10",
      },
    ],
  },
  {
    name: "payment",
    title: "Online payment",
    fields: [
      {
        name: "reservation_minutes",
        label: "Stock is held during payment (minutes)",
        kind: "number",
        hint: "Normally 15",
      },
      {
        name: "pay_now_reminder_minutes",
        label: "Reminder to pay after (minutes)",
        kind: "number",
        hint: "Normally 15",
      },
      {
        name: "unpaid_order_close_minutes",
        label: "Unpaid orders close after (minutes)",
        kind: "number",
        hint: "Normally 60",
      },
      {
        name: "apology_coupon_paise",
        label: "Apology coupon (₹)",
        kind: "rupees",
        hint: "For a customer whose late payment is sent back because the piece is sold. Normally 100. 0: no coupon.",
      },
    ],
  },
  {
    name: "returns",
    title: "Returns and refunds",
    note: "The policy pages name these numbers too. Change both together.",
    fields: [
      {
        name: "return_window_days",
        label: "Returns possible for (days after delivery)",
        kind: "number",
        hint: "Normally 7",
      },
      {
        name: "damage_report_hours",
        label: "Report damage within (hours)",
        kind: "number",
        hint: "Normally 48",
      },
      {
        name: "reverse_pickup_fee_paise",
        label: "Pickup fee for a change of mind (₹)",
        kind: "rupees",
        hint: "Normally 99",
      },
      {
        name: "refund_single_approver_limit_paise",
        label: "One person may approve refunds up to (₹)",
        kind: "rupees",
        hint: "Normally 2500. Above it, two people",
      },
      {
        name: "store_credit_valid_days",
        label: "Store credit ends after (days)",
        kind: "number",
        hint: "0: never. A change counts only for credit that is given afterwards",
      },
      {
        name: "packing_video_above_paise",
        label: "Packing video for orders above (₹)",
        kind: "rupees",
        hint: "Normally 2000. Never more than the refund limit above",
      },
    ],
  },
  {
    name: "order_checks",
    title: "Order checks",
    fields: [
      {
        name: "high_value_review_paise",
        label: "Check orders by hand from (₹)",
        kind: "rupees",
        hint: "Normally 10000",
      },
      {
        name: "first_cod_review_paise",
        label: "Check a customer's first COD order above (₹)",
        kind: "rupees",
        hint: "Normally 3000",
      },
      {
        name: "velocity_orders_24h",
        label: "Check when one phone, address or network orders this often in 24 hours",
        kind: "number",
        hint: "Normally 3",
      },
      {
        name: "shipment_protection_from_paise",
        label: "Insure parcels from (₹)",
        kind: "rupees",
        hint: "Normally 2500",
      },
      {
        name: "eway_bill_threshold_paise",
        label: "E-way bill reminder above (₹)",
        kind: "rupees",
        hint: "50000 is the highest allowed",
      },
      {
        name: "qc_weight_tolerance_dg",
        label: "Weight may differ by (grams)",
        kind: "grams",
        hint: "Normally 0.5",
      },
    ],
  },
  {
    name: "gift_wrap",
    title: "Gift wrap",
    fields: [
      {
        name: "gift_wrap_price_paise",
        label: "Gift wrap with message card, per order (₹)",
        kind: "rupees",
        hint: "0: gift wrap isn't offered. Customers add it themselves, it is never ticked for them.",
      },
    ],
  },
  {
    name: "tax",
    title: "GST on extra charges",
    note: "Your CA must confirm these. Prices include GST, so customers pay the same; only the share of tax changes. The rate of a piece is in its Jewellery details.",
    fields: [
      ...(
        [
          ["shipping", "Shipping"],
          ["cod_fee", "COD fee"],
          ["gift_wrap", "Gift wrap"],
        ] as const
      ).flatMap(([name, label]): SettingField[] => [
        {
          name: `${name}_gst_rate_bp`,
          label: `${label}: GST rate (%)`,
          kind: "percent",
          hint: "3 until the CA confirms",
        },
        {
          name: `${name}_hsn_sac`,
          label: `${label}: HSN or SAC code`,
          kind: "text",
          hint: "7117, like the jewellery, until the CA confirms",
        },
      ]),
    ],
  },
  {
    name: "invoice",
    title: "GST invoices",
    note: "Printed on every new invoice. Invoices that exist never change.",
    fields: [
      {
        name: "legal_name",
        label: "Legal name, as on the GST certificate",
        kind: "text",
      },
      { name: "address", label: "Address, as on the GST certificate", kind: "text" },
      { name: "gstin", label: "GSTIN", kind: "text" },
      {
        name: "goodwill_reduces_gst",
        label: "Goodwill money also lowers the GST",
        kind: "yesno",
        hint: "Yes or No. Normally No, until a CA has answered",
      },
      {
        name: "send_monthly_files",
        label: "Send the GST files to the accountant every month",
        kind: "yesno",
        hint: "Yes or No. On the 2nd, for the month before. They hold amounts, no names",
      },
      {
        name: "accountant_email",
        label: "The accountant's email",
        kind: "text",
      },
    ],
  },
  {
    name: "catalogue",
    title: "Catalogue",
    note: "The shop needs a moment to update all products after a change.",
    fields: [
      {
        name: "bestseller_buffer_default",
        label: "Units of a bestseller kept for the shop counter",
        kind: "number",
        hint: "Normally 1. Only when there is more than one",
      },
      {
        name: "low_stock_threshold",
        label: "Show “Only N left” from this many units",
        kind: "number",
        hint: "Normally 2",
      },
      { name: "new_for_days", label: "“New” for (days)", kind: "number", hint: "Normally 30" },
      {
        name: "bestselling_days",
        label: "“Bestselling” counts the last (days)",
        kind: "number",
        hint: "Normally 90",
      },
      {
        name: "popular_search_days",
        label: "Popular searches of the last (days)",
        kind: "number",
        hint: "Normally 30",
      },
      {
        name: "popular_search_min_visitors",
        label: "Popular when searched by (visitors)",
        kind: "number",
        hint: "Normally 3",
      },
    ],
  },
]

export type Values = Record<string, unknown>
export type Texts = Record<string, string>

/** "₹1,499.50" and "1499.5" are the same to a person. */
export function readRupees(text: string, label: string): number {
  const clean = text.replace(/[₹,\s]/g, "")
  try {
    return toPaise(clean)
  } catch {
    throw new Error(`${label}: please type an amount such as 999 or 49.50.`)
  }
}

/** Hundredths of a percent have the same shape as paise: 5.5% is 550. */
export function readPercent(text: string, label: string): number {
  try {
    return toPaise(text.replace(/[%\s]/g, ""))
  } catch {
    throw new Error(`${label}: please type a percentage such as 3 or 5.5.`)
  }
}

export const showRupees = (paise: unknown): string => fromPaise(Number(paise)).replace(/\.00$/, "")

function readWhole(text: string, label: string): number {
  if (!/^\d{1,9}$/.test(text.trim())) throw new Error(`${label}: please type a whole number.`)
  return Number(text)
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")

/** "01-26" is 26 Jan, "2027-10-29" is 29 Oct 2027 */
function showHoliday(entry: string): string {
  const [day = "", month = "", year] = entry.split("-").reverse()
  return [Number(day), MONTHS[Number(month) - 1], year].filter(Boolean).join(" ")
}

function readHoliday(text: string, label: string): string {
  const [, day = "", name = "", year] =
    /^(\d{1,2})\s+([a-z]{3,9})\.?(?:\s+(\d{4}))?$/i.exec(text) ?? []
  const month = MONTHS.findIndex((m) => m.toLowerCase() === name.slice(0, 3).toLowerCase()) + 1
  if (!month) throw new Error(`${label}: please type days such as 26 Jan or 29 Oct 2027.`)
  const two = (n: string | number) => String(n).padStart(2, "0")
  return [...(year ? [year] : []), two(month), two(day)].join("-")
}

function show(kind: Kind, value: unknown): string {
  if (kind === "holidays") return (value as string[]).map(showHoliday).join("\n")
  if (kind === "yesno") return value === true ? "Yes" : "No"
  if (kind === "rupees" || kind === "percent") return showRupees(value)
  if (kind === "grams") return `${Math.floor(Number(value) / 10)}.${Number(value) % 10}`
  if (kind === "pincodes") return (value as string[]).join("\n")
  return String(value)
}

function read({ kind, label }: SettingField, text: string): unknown {
  if (kind === "rupees") return readRupees(text, label)
  if (kind === "percent") return readPercent(text, label)
  if (kind === "number") return readWhole(text, label)
  if (kind === "yesno") {
    const answer = text.trim().toLowerCase()
    if (answer !== "yes" && answer !== "no") throw new Error(`${label}: please type Yes or No.`)
    return answer === "yes"
  }
  if (kind === "grams") {
    const [, whole = "", tenth = "0"] = /^(\d{1,3})(?:\.(\d))?$/.exec(text.trim()) ?? []
    if (!whole) throw new Error(`${label}: please type grams such as 0.5.`)
    return Number(whole) * 10 + Number(tenth)
  }
  if (kind === "holidays") {
    const days = text
      .split(/[\n,;]+/)
      .map((day) => day.trim())
      .filter(Boolean)
    return [...new Set(days.map((day) => readHoliday(day, label)))]
  }
  if (kind === "pincodes") {
    const entries = text
      .replace(/(\d)\s*[-–]\s*(\d)/g, "$1-$2")
      .split(/[\s,;]+/)
      .filter(Boolean)
    return [...new Set(entries)]
  }
  return text.trim()
}

export const toTexts = (group: Group, value: Values): Texts =>
  Object.fromEntries(group.fields.map(({ name, kind }) => [name, show(kind, value[name])]))

/** Starts from the loaded values, so what this page doesn't show is sent back unchanged. */
export const toValues = (group: Group, loaded: Values, texts: Texts): Values => ({
  ...loaded,
  ...Object.fromEntries(group.fields.map((f) => [f.name, read(f, texts[f.name] ?? "")])),
})

export type Saving =
  { type: "flat"; value_paise: number } | { type: "percent"; value_bp: number; cap_paise: number }
export type SavingTexts = { type: "flat" | "percent"; amount: string; percent: string; cap: string }

export const toSavingTexts = (saving: Saving): SavingTexts =>
  saving.type === "flat"
    ? { type: "flat", amount: showRupees(saving.value_paise), percent: "", cap: "" }
    : {
        type: "percent",
        amount: "",
        percent: showRupees(saving.value_bp),
        cap: showRupees(saving.cap_paise),
      }

export const toSaving = (texts: SavingTexts): Saving =>
  texts.type === "flat"
    ? { type: "flat", value_paise: readRupees(texts.amount, "Saving") }
    : {
        type: "percent",
        value_bp: readPercent(texts.percent, "Saving in percent"),
        cap_paise: readRupees(texts.cap, "Highest saving"),
      }

const LABELS = new Map<string, string>([
  ...GROUPS.flatMap((g) => g.fields.map((f) => [f.name, f.label] as const)),
  ["checkout_paused", "Checkout closed"],
  ["checkout_paused_message", "Message while checkout is closed"],
  ["online_payment_enabled", "Online payment"],
  ["cod_enabled", "Cash on delivery"],
  ["payment_methods_hidden", "Hidden ways to pay"],
  ["prepaid_saving", "Saving for paying online"],
])
const labelOf = (name: string): string => LABELS.get(name) ?? name.replace(/_/g, " ")

/** The server names a value the way it is stored; people know it by its label on the page. */
export const withLabels = (message: string): string =>
  message.replace(
    /\bvalue\.([a-z0-9_]+)(?:\.[a-z0-9_]+)*:/g,
    (_, name: string) => `${labelOf(name)}:`,
  )

/** One line per changed value, for the list of changes. */
export function describeChange(previous: Values | null, value: Values): string[] {
  const text = (v: unknown): string =>
    v === undefined || v === null || v === ""
      ? "empty"
      : Array.isArray(v)
        ? v.length > 5
          ? `${v.length} entries`
          : v.join(", ") || "empty"
        : typeof v === "boolean"
          ? v
            ? "on"
            : "off"
          : typeof v === "object"
            ? Object.entries(v)
                .map(([k, part]) => amount(k, part))
                .join(" ")
            : String(v)
  const amount = (name: string, v: unknown): string =>
    name.endsWith("_paise") && typeof v === "number"
      ? `₹${showRupees(v)}`
      : name.endsWith("_bp") && typeof v === "number"
        ? `${showRupees(v)}%`
        : text(v)
  const shown = (name: string, v: unknown): string =>
    amount(name, name === "holidays" && Array.isArray(v) ? v.map(showHoliday) : v)
  return Object.keys(value)
    .filter((name) => JSON.stringify(previous?.[name]) !== JSON.stringify(value[name]))
    .map((name) => {
      const label = labelOf(name)
      const now = shown(name, value[name])
      return previous ? `${label}: ${shown(name, previous[name])} → ${now}` : `${label}: ${now}`
    })
}
