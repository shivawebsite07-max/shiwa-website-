import { createHmac } from "node:crypto"

import { RAZORPAY_API, type RazorpayPayment } from "../../src/lib/razorpay"
import { fetchBefore } from "./login"

export type FakePayment = {
  id: string
  order_id: string
  amount: number
  currency: string
  status: RazorpayPayment["status"]
  method: string
  amount_refunded?: number
  created_at: number
}

const outside = { id: process.env.RAZORPAY_KEY_ID, secret: process.env.RAZORPAY_KEY_SECRET }
const KEY_SECRET = "fakeFakeFakeFakeFake1234"
let current: ReturnType<typeof fakeRazorpay> | undefined

/** The fake that answers in this test. `shopVisitors` starts one before each test. */
export const razorpayNow = () =>
  current && jest.isMockFunction(globalThis.fetch) ? current : fakeRazorpay()

/** A small Razorpay for one test: remembers orders and answers with the payments the test gives it. The newest one counts. */
export function fakeRazorpay() {
  process.env.RAZORPAY_KEY_ID = "rzp_test_FakeFakeFake12"
  process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
  const orders = new Map<string, { id: string; amount: number; receipt: string }>()
  const payments: FakePayment[] = []
  const fake = {
    orders,
    payments,
    calls: [] as string[],
    /** Runs before each answer: wait, or throw to be unreachable */
    before: async (_call: string): Promise<void> => {},
    pay(orderId: string, change: Partial<FakePayment> = {}): FakePayment {
      const order = [...orders.values()].find(({ id }) => id === orderId)
      const payment: FakePayment = {
        id: `pay_Fake${String(payments.length + 1).padStart(6, "0")}`,
        order_id: orderId,
        amount: order?.amount ?? 0,
        currency: "INR",
        status: "captured",
        method: "upi",
        created_at: Math.floor(Date.now() / 1000),
        ...change,
      }
      payments.push(payment)
      return payment
    },
    /** What Razorpay's window gives the browser after a payment */
    callback: ({ id, order_id }: FakePayment) => ({
      razorpay_payment_id: id,
      razorpay_order_id: order_id,
      razorpay_signature: createHmac("sha256", KEY_SECRET)
        .update(`${order_id}|${id}`)
        .digest("hex"),
    }),
    stop() {
      if (outside.id === undefined) delete process.env.RAZORPAY_KEY_ID
      else process.env.RAZORPAY_KEY_ID = outside.id
      if (outside.secret === undefined) delete process.env.RAZORPAY_KEY_SECRET
      else process.env.RAZORPAY_KEY_SECRET = outside.secret
    },
  }
  const real = fetchBefore()
  jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input)
    if (!url.startsWith(RAZORPAY_API)) return real(input, init)
    const path = url.slice(RAZORPAY_API.length).split("?")[0] ?? ""
    const call = `${init?.method ?? "GET"} ${path}`
    fake.calls.push(call)
    await fake.before(call)
    if (init?.method === "POST" && path === "/orders") {
      const { amount, receipt } = JSON.parse(String(init.body))
      const order = orders.get(receipt) ?? {
        id: `order_Fake${String(orders.size + 1).padStart(6, "0")}`,
        amount,
        receipt,
      }
      orders.set(receipt, order)
      return Response.json({ ...order, status: "created", amount_paid: 0, currency: "INR" })
    }
    const [, kind, id] = path.split("/")
    if (path === "/payments") {
      // As the real one does: newest first, by the start of the payment
      const asked = new URL(url).searchParams
      const [from, to, count, skip] = ["from", "to", "count", "skip"].map((name) =>
        Number(asked.get(name)),
      ) as [number, number, number, number]
      if (count > 100) return Response.json({ error: {} }, { status: 400 })
      const items = payments
        .filter(({ created_at }) => created_at >= from && created_at <= to)
        .sort((a, b) => b.created_at - a.created_at)
        .slice(skip, skip + count)
      return Response.json({ entity: "collection", count: items.length, items })
    }
    if (kind === "orders") {
      return Response.json({ items: payments.filter(({ order_id }) => order_id === id) })
    }
    const payment = payments.find((one) => one.id === id)
    return payment ? Response.json(payment) : Response.json({ error: {} }, { status: 400 })
  })
  current = fake
  return fake
}
