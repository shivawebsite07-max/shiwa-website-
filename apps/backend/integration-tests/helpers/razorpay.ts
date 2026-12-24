import { RAZORPAY_API } from "../../src/lib/razorpay"

export type FakePayment = {
  id: string
  order_id: string
  amount: number
  currency: string
  status: string
  method: string
  created_at: number
}

/** A small Razorpay for one test: remembers orders and answers with the payments the test gives it. Call it in `beforeEach`. */
export function fakeRazorpay() {
  const outside = { id: process.env.RAZORPAY_KEY_ID, secret: process.env.RAZORPAY_KEY_SECRET }
  process.env.RAZORPAY_KEY_ID = "rzp_test_FakeFakeFake12"
  process.env.RAZORPAY_KEY_SECRET = "fakeFakeFakeFakeFake1234"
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
      const payment = {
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
    stop() {
      if (outside.id === undefined) delete process.env.RAZORPAY_KEY_ID
      else process.env.RAZORPAY_KEY_ID = outside.id
      if (outside.secret === undefined) delete process.env.RAZORPAY_KEY_SECRET
      else process.env.RAZORPAY_KEY_SECRET = outside.secret
    },
  }
  const real = globalThis.fetch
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
    if (kind === "orders") {
      return Response.json({ items: payments.filter(({ order_id }) => order_id === id) })
    }
    const payment = payments.find((one) => one.id === id)
    return payment ? Response.json(payment) : Response.json({ error: {} }, { status: 400 })
  })
  return fake
}
