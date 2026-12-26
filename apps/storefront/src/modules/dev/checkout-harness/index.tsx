"use client"

import type { CheckoutTotals } from "@lib/data/cart"
import {
  finishPayment,
  getPaymentState,
  reportPayment,
  startPayment,
  type PayMethod,
  type PaymentState,
} from "@lib/data/payment"
import CancelOrder from "@modules/order/components/cancel-order"
import { showPaise } from "@lib/util/money"
import { DISPLAY_TIME_ZONE, STORE_COUNTRY } from "@shiva/shared"
import { useRouter } from "next/navigation"
import Script from "next/script"
import { useActionState, useCallback, useEffect, useRef, useState } from "react"

import { newTestCart, testRecords, type Row } from "./actions"
import { CHECKOUT_JS, openRazorpay } from "./razorpay-window"

/**
 * A bare page to pay with test cards from start to end (Task 6.9; docs/adr/0031). Never in production. How to use it:
 * docs/payment-test-script.md. The real checkout page is Task 13.3.
 */
export type TestCart = {
  lines: string[]
  delivery: string
  buyer: { name: string; email: string; phone: string }
}
type Props = {
  variants: { id: string; label: string }[]
  cart: TestCart | null
  totals: Record<PayMethod, CheckoutTotals | null>
}

const clock = (at: string | Date) =>
  new Date(at).toLocaleTimeString("en-IN", { timeZone: DISPLAY_TIME_ZONE })
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const box = "border border-black p-4 flex flex-col gap-2"
const button = "border border-black px-4 py-3 disabled:opacity-40"
const field = "border border-black p-2 w-full"

/** Fake: nobody's address. The number must look Indian, so on staging use your own once WhatsApp is on */
const TEST_BUYER = [
  ["first_name", "First name", "Test"],
  ["last_name", "Last name", "Buyer"],
  ["email", "Email", "test.buyer@example.com"],
  ["phone", "Mobile", "9000000001"],
  ["address_1", "House, building", "1 Test House"],
  ["address_2", "Street, area", "Test Street"],
  ["landmark", "Landmark", "Near the test gate"],
  ["postal_code", "Pincode", "110043"],
  ["city", "City", "New Delhi"],
] as const

export default function CheckoutHarness({ variants, cart, totals }: Props) {
  const router = useRouter()
  const [made, makeCart, making] = useActionState(newTestCart, { error: null })
  const [method, setMethod] = useState<PayMethod>("online")
  const [noTimeLimit, setNoTimeLimit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const [orderId, setOrderId] = useState<string | null>(null)
  const [shop, setShop] = useState<Awaited<ReturnType<typeof testRecords>>>(null)
  const watching = useRef(false)

  const note = (text: string) => setLog((lines) => [...lines, `${clock(new Date())}  ${text}`])
  const refresh = useCallback(async () => setShop(await testRecords()), [])
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), 4000)
    return () => clearInterval(timer)
  }, [refresh])

  /** Asks until there is an order, or the money goes back */
  async function watch(first: PaymentState | null) {
    if (watching.current) return
    watching.current = true
    let last = ""
    let now = first
    for (let turn = 0; turn < 90; turn++) {
      if (now && now.state !== last) note(`Payment status: ${now.state}`)
      last = now?.state ?? last
      if (now?.state === "confirmed" && now.order) {
        const done = await finishPayment()
        note(`Order ${now.order.number}${done.problem ? `: ${done.problem.message}` : ""}`)
        if (!done.problem) setOrderId(done.order_id)
        break
      }
      if (now?.state === "money_back") break
      await wait(2000)
      const answer = await getPaymentState()
      now = answer.problem ? null : answer.payment
      if (answer.problem) note(`Payment status: ${answer.problem.message}`)
    }
    watching.current = false
    await refresh()
  }

  async function pay() {
    const seen = totals[method]
    if (!cart || !seen) return
    setBusy(true)
    note(`Tapped Pay: ${method}, ${showPaise(seen.grand_total_paise)}`)
    const answer = await startPayment(method, seen.version)
    setBusy(false)
    if (answer.problem) {
      note(`Refused (${answer.problem.type}): ${answer.problem.message}`)
      router.refresh()
      return
    }
    const { razorpay, held_until, order } = answer.payment
    note(`The pieces are kept until ${clock(held_until)}`)
    void refresh()
    if (!razorpay) {
      void watch(order ? { state: "confirmed", order } : null)
      return
    }
    const opened = openRazorpay(
      razorpay,
      cart.buyer,
      {
        paid: async (fields) => {
          note(`Razorpay's window says: paid, ${fields.razorpay_payment_id}`)
          const told = await reportPayment(fields)
          if (told.problem) note(`The shop answers (${told.problem.type}): ${told.problem.message}`)
          await watch(told.problem ? null : told.payment)
        },
        failed: (text) => note(`Razorpay's window says: failed, ${text}`),
        closed: () => note("Razorpay's window was closed"),
      },
      { noTimeLimit },
    )
    note(
      opened ? "Razorpay's window opens" : "Razorpay's script isn't loaded. Is the internet there?",
    )
  }

  const now = totals[method]
  return (
    <div className="content-container py-8 flex flex-col gap-6 text-base">
      <Script src={CHECKOUT_JS} />
      <h1 className="text-2xl">Test page for payments</h1>
      <p>Test money only. This page doesn&apos;t exist in the real shop.</p>

      <form action={makeCart} className={box} data-testid="harness-cart">
        <h2 className="text-xl">1. Test cart</h2>
        <label>
          Piece
          <select name="variant" className={field} required>
            {variants.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quantity
          <input name="quantity" type="number" min={1} defaultValue={1} className={field} />
        </label>
        <details>
          <summary>Test address and phone</summary>
          {TEST_BUYER.map(([name, label, value]) => (
            <label key={name} className="block">
              {label}
              <input name={name} defaultValue={value} className={field} />
            </label>
          ))}
        </details>
        <button className={button} disabled={making || variants.length === 0}>
          Make a new test cart
        </button>
        {variants.length === 0 && <p>There are no products. Import the dummy catalogue first.</p>}
        {made.error && <p role="alert">{made.error}</p>}
      </form>

      <section className={box}>
        <h2 className="text-xl">2. Total from the server</h2>
        {!cart && <p>No cart yet.</p>}
        {cart && <p data-testid="harness-lines">{[...cart.lines, cart.delivery].join(" · ")}</p>}
        <div className="flex gap-6">
          {(["online", "cod"] as const).map((way) => (
            <label key={way} className="flex gap-2">
              <input
                type="radio"
                name="method"
                checked={method === way}
                onChange={() => setMethod(way)}
              />
              {way === "online" ? "Online" : "Cash on delivery"}
            </label>
          ))}
        </div>
        {cart && now && (
          <>
            <p data-testid="harness-total">
              Pieces {showPaise(now.subtotal_paise)} · delivery {showPaise(now.shipping_paise)} ·
              COD fee {showPaise(now.cod_fee_paise)} · to pay {showPaise(now.grand_total_paise)}
            </p>
            {now.warnings.map(({ text }) => (
              <p key={text}>{text}</p>
            ))}
          </>
        )}
      </section>

      <section className={box}>
        <h2 className="text-xl">3. Pay</h2>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={noTimeLimit}
            onChange={(event) => setNoTimeLimit(event.target.checked)}
          />
          Leave the window open after the time is over (to pay too late)
        </label>
        <button className={button} onClick={() => void pay()} disabled={busy || !cart || !now}>
          Pay
        </button>
        <ol data-testid="harness-log">
          {log.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ol>
        {orderId && (
          <a
            className="underline"
            href={`/${STORE_COUNTRY}/order/${orderId}/confirmed`}
            target="_blank"
          >
            Open the customer&apos;s order page
          </a>
        )}
        {orderId && <CancelOrder key={orderId} orderId={orderId} paid={method === "online"} />}
      </section>

      <section className={box} data-testid="harness-records">
        <h2 className="text-xl">4. What the shop has written down</h2>
        {!shop && <p>Nothing yet.</p>}
        {shop && !shop.razorpay_keys && (
          <p data-testid="no-razorpay-keys">
            This shop has no Razorpay test keys, so only cash can be tried.
          </p>
        )}
        {shop &&
          Object.entries(shop.records).map(([name, rows]) => (
            <Records key={name} name={name} rows={rows} />
          ))}
      </section>
    </div>
  )
}

const TITLES: Record<string, string> = {
  holds: "Hold (pieces set aside)",
  pieces: "Pieces of the hold, and the stock now",
  attempts: "Ways to pay that were started",
  payments: "Payments at Razorpay",
  events: "Messages from Razorpay (webhooks)",
  order: "Order",
  history: "Order status, step by step",
  ledger: "Money book",
  refunds: "Money to send back",
  open_points: "Points for the owner",
}

function show(name: string, value: unknown): string {
  if (value === null || value === undefined) return "–"
  if (name.endsWith("_paise")) return showPaise(Number(value))
  if (name.endsWith("_at")) return clock(String(value))
  return typeof value === "object" ? JSON.stringify(value) : String(value)
}

function Records({ name, rows }: { name: string; rows: Row[] }) {
  const columns = Object.keys(rows[0] ?? {})
  return (
    <div className="overflow-x-auto" data-testid={`records-${name}`}>
      <h3 className="font-bold">{TITLES[name] ?? name}</h3>
      {rows.length === 0 ? (
        <p>None</p>
      ) : (
        <table className="text-sm">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} className="border border-black px-2 text-left">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {columns.map((column) => (
                  <td key={column} className="border border-black px-2">
                    {show(column, row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
