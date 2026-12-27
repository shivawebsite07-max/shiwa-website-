/** Razorpay's client, signature, verdict and keys (Task 6.2; CO-06, T33; docs/adr/0025). No real network. */
import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import authorizedEvent from "../../../../tests/fixtures/razorpay/event-payment-authorized.docs.json"
import disputeEvent from "../../../../tests/fixtures/razorpay/event-payment-dispute-created.docs.json"
import capturedEvent from "../../../../tests/fixtures/razorpay/event-payment-captured.docs.json"
import failedEvent from "../../../../tests/fixtures/razorpay/event-payment-failed.docs.json"
import amountError from "../../../../tests/fixtures/razorpay/error-amount-zero.recorded.json"
import unknownPayment from "../../../../tests/fixtures/razorpay/error-unknown-payment.recorded.json"
import docsDisputes from "../../../../tests/fixtures/razorpay/disputes-list.docs.json"
import docsPayout from "../../../../tests/fixtures/razorpay/settlement-recon.docs.json"
import orderCreated from "../../../../tests/fixtures/razorpay/order-created.recorded.json"
import realPayments from "../../../../tests/fixtures/razorpay/payments-list.recorded.json"
import realRefunds from "../../../../tests/fixtures/razorpay/refunds-list.recorded.json"
import paymentsOfOrder from "../../../../tests/fixtures/razorpay/payments-of-order.docs.json"
import { mswServer } from "../../../../tests/helpers/msw"
import {
  assertPaymentSettings,
  decidingPayment,
  hasSignature,
  isCallbackSignature,
  judgePayment,
  RAZORPAY_API,
  razorpayConfig,
  RazorpayError,
  razorpayFrom,
  razorpayPaymentSchema,
} from "../index"

const KEY = "rzp_test_FakeFakeFake12"
const SECRET = "fakeFakeFakeFakeFake1234"
const env = { RAZORPAY_KEY_ID: KEY, RAZORPAY_KEY_SECRET: SECRET }
const client = razorpayFrom(env)!
const ORDER = orderCreated.id
const attempt = {
  attemptId: orderCreated.receipt,
  cartId: "cart_1",
  holdId: "hold_1",
  amountPaise: orderCreated.amount,
}

/** Answers one after the other; the last one stays */
function answers(method: "get" | "post", path: string, ...list: (() => Response | Error)[]) {
  const calls: { headers: Headers; body: unknown }[] = []
  mswServer.use(
    http[method](`${RAZORPAY_API}${path}`, async ({ request }) => {
      const body = method === "post" ? await request.json() : null
      calls.push({ headers: request.headers, body })
      const answer = (list[calls.length - 1] ?? list.at(-1))?.()
      return answer instanceof Error ? HttpResponse.error() : answer
    }),
  )
  return calls
}
const json =
  (body: unknown, status = 200) =>
  () =>
    HttpResponse.json(body as object, { status })
const problem = async (work: Promise<unknown>): Promise<RazorpayError> => {
  const error: unknown = await work.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(RazorpayError)
  return error as RazorpayError
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("making an order", () => {
  it("asks for exactly our amount, once per attempt, with our time limits", async () => {
    const calls = answers("post", "/orders", json(orderCreated))
    expect(await client.createOrder(attempt)).toEqual({
      id: ORDER,
      amount: 100000,
      amount_paid: 0,
      currency: "INR",
      receipt: attempt.attemptId,
      status: "created",
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body).toEqual({
      amount: 100000,
      currency: "INR",
      receipt: attempt.attemptId,
      unique_receipt: true,
      notes: { cart_id: "cart_1", hold_id: "hold_1", env: "development" },
      payment: {
        capture: "automatic",
        capture_options: {
          automatic_expiry_period: 45,
          manual_expiry_period: 45,
          refund_speed: "normal",
        },
      },
    })
    const pair = Buffer.from(`${KEY}:${SECRET}`).toString("base64")
    expect(calls[0]?.headers.get("authorization")).toBe(`Basic ${pair}`)
  })

  it.each([
    ["another amount (Razorpay's old order for this receipt)", { amount: 99900 }],
    ["another currency", { currency: "USD" }],
    ["another receipt", { receipt: "somebody-else" }],
    ["an order that is already paid", { status: "paid" }],
    ["an unknown status", { status: "new" }],
    ["no id", { id: undefined }],
  ])("refuses an answer with %s", async (_what, change) => {
    answers("post", "/orders", json({ ...orderCreated, ...change }))
    expect((await problem(client.createOrder(attempt))).kind).toBe("odd_answer")
  })

  it("never repeats by itself, whatever goes wrong", async () => {
    for (const [answer, kind] of [
      [json({}, 500), "busy"],
      [json({}, 429), "busy"],
      [json(amountError, 400), "refused"],
      [json({}, 401), "keys"],
      // Never followed to another address, because our keys would go along
      [
        () => new Response(null, { status: 302, headers: { location: "https://example.com" } }),
        "no_answer",
      ],
      [() => new Error("cut"), "no_answer"],
    ] as const) {
      const calls = answers("post", "/orders", answer)
      expect((await problem(client.createOrder(attempt))).kind).toBe(kind)
      expect(calls).toHaveLength(1)
    }
  })

  it("sends nothing for a wrong amount or a receipt that Razorpay's 40 characters can't hold", async () => {
    const calls = answers("post", "/orders", json(orderCreated))
    for (const change of [
      { amountPaise: 100.5 },
      { attemptId: "x".repeat(41) },
      { attemptId: "short" },
    ]) {
      await expect(client.createOrder({ ...attempt, ...change })).rejects.toThrow()
    }
    expect(calls).toHaveLength(0)
  })
})

describe("reading payments", () => {
  it("keeps only what we need: no email, phone, UPI id or card", async () => {
    answers("get", "/orders/:id/payments", json(paymentsOfOrder))
    const payments = await client.paymentsOf(paymentsOfOrder.items[0]!.order_id)
    expect(payments).toHaveLength(2)
    expect(payments[1]).toEqual({
      id: "pay_N8FVRD1DzYzBh1",
      order_id: "order_N8FRN5zTm5S3wx",
      amount: 100,
      currency: "INR",
      status: "captured",
      method: "upi",
      amount_refunded: 0,
      created_at: 1701688721,
    })
  })

  it("reads real answers of the test account: a card payment, and one that was sent back in full", async () => {
    answers("get", "/payments", json(realPayments))
    const found = await client.paymentsBetween(new Date(0), new Date(1_798_150_000_000))
    expect(found.map(({ status, amount }) => [status, amount])).toEqual([
      ["refunded", 1000],
      ["captured", 100],
    ])
    expect(JSON.stringify(found)).not.toMatch(/void@|99999|card_|auth_code/)
    const verdicts = found.map((payment) =>
      judgePayment(payment, {
        gatewayOrderId: payment.order_id as string,
        amountPaise: payment.amount,
      }),
    )
    expect(verdicts).toEqual(["refunded", "paid"])
  })

  it("tries again after a cut line or a busy Razorpay, three times at most", async () => {
    const captured = paymentsOfOrder.items[1]!
    const good = answers(
      "get",
      "/payments/:id",
      json({}, 502),
      () => new Error("cut"),
      json(captured),
    )
    expect((await client.payment(captured.id)).status).toBe("captured")
    expect(good).toHaveLength(3)
    const bad = answers("get", "/payments/:id", json({}, 503))
    expect((await problem(client.payment(captured.id))).kind).toBe("busy")
    expect(bad).toHaveLength(3)
  })

  it("doesn't repeat what won't get better, and stays within its time", async () => {
    const refused = answers("get", "/payments/:id", json(unknownPayment, 400))
    expect((await problem(client.payment("pay_AAAAAAAAAAAAAA"))).kind).toBe("refused")
    expect(refused).toHaveLength(1)
    answers("get", "/payments/:id", () => new Error("cut"))
    const start = Date.now()
    expect((await problem(client.payment("pay_AAAAAAAAAAAAAA", 150))).kind).toBe("no_answer")
    expect(Date.now() - start).toBeLessThan(1000)
  })

  it("gives up when Razorpay takes too long", async () => {
    mswServer.use(
      http.get(`${RAZORPAY_API}/payments/:id`, async () => {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        return HttpResponse.json({})
      }),
    )
    const start = Date.now()
    const error = await problem(client.payment("pay_AAAAAAAAAAAAAA", 200))
    expect(error).toMatchObject({ kind: "no_answer", message: expect.stringContaining("Timeout") })
    expect(Date.now() - start).toBeLessThan(1500)
  })

  it("refuses another payment than the one asked for, and ids that would change the address", async () => {
    const calls = answers("get", "/payments/:id", json(paymentsOfOrder.items[1]))
    expect((await problem(client.payment("pay_AAAAAAAAAAAAAA"))).kind).toBe("odd_answer")
    expect(calls).toHaveLength(1)
    for (const id of ["../orders", "pay_1/../../x", "pay_AAAAAAAA?x=1", ""]) {
      expect((await problem(client.payment(id))).kind).toBe("refused")
      expect((await problem(client.paymentsOf(id))).kind).toBe("refused")
    }
    expect(calls).toHaveLength(1)
  })

  it("never says a secret, a key or what was sent in an error", async () => {
    const leak = {
      error: { code: "X", description: `key ${KEY} for buyer@example.com, +91 98765 43210` },
    }
    answers("get", "/payments/:id", json(leak, 400))
    const refused = await problem(client.payment("pay_AAAAAAAAAAAAAA"))
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError(`failed for ${KEY}:${SECRET}`))
    const cut = await problem(client.createOrder(attempt))
    for (const error of [refused, cut]) {
      const all = `${error.message} ${error.stack} ${JSON.stringify(error)} ${String((error as { cause?: unknown }).cause)}`
      for (const secret of [KEY, SECRET, "buyer@example.com", "98765", attempt.attemptId]) {
        expect(all).not.toContain(secret)
      }
    }
  })
})

describe("sending money back (docs: api/refunds, 27 Dec 2026)", () => {
  const PAYMENT = "pay_Fake000001"
  const wanted = {
    key: "cancel-pay_Fake000001",
    requestId: "rreq_one",
    paymentId: PAYMENT,
    amountPaise: 100_00,
  }
  const made = {
    id: "rfnd_Fake000001",
    entity: "refund",
    amount: 100_00,
    currency: "INR",
    payment_id: PAYMENT,
    notes: { refund_request_id: "rreq_one", other: "x" },
    receipt: null,
    acquirer_data: { arn: null, rrn: "433912345678" },
    created_at: 1_766_800_000,
    batch_id: null,
    status: "processed",
    speed_processed: "normal",
  }

  it("sends amount, our id and the key; keeps only what we need of the answer", async () => {
    const calls = answers("post", `/payments/${PAYMENT}/refund`, json(made))
    expect(await client.refund(wanted)).toEqual({
      id: made.id,
      payment_id: PAYMENT,
      amount: 100_00,
      currency: "INR",
      status: "processed",
      created_at: made.created_at,
      request_id: "rreq_one",
      bank_reference: "433912345678",
    })
    expect(calls[0]?.headers.get("X-Refund-Idempotency")).toBe(wanted.key)
    expect(calls[0]?.body).toEqual({
      amount: 100_00,
      speed: "normal",
      notes: { refund_request_id: "rreq_one" },
    })
  })

  it.each([
    [409, "busy"],
    [429, "busy"],
    [500, "busy"],
    [401, "keys"],
    [400, "refused"],
  ])("a %i is %s, and it never repeats by itself", async (status, kind) => {
    const calls = answers("post", `/payments/${PAYMENT}/refund`, json({ error: {} }, status))
    expect((await problem(client.refund(wanted))).kind).toBe(kind)
    expect(calls).toHaveLength(1)
  })

  it("an answer about other money isn't taken, nor a key that Razorpay refuses", async () => {
    answers("post", `/payments/${PAYMENT}/refund`, json({ ...made, amount: 1 }))
    expect((await problem(client.refund(wanted))).kind).toBe("odd_answer")
    expect((await problem(client.refund({ ...wanted, key: "short" }))).kind).toBe("refused")
    expect((await problem(client.refund({ ...wanted, paymentId: "../x" }))).kind).toBe("refused")
  })

  it("reads a real answer of the test account", async () => {
    answers("get", `/payments/${PAYMENT}/refunds`, json(realRefunds))
    const [refund] = await client.refundsOf(PAYMENT)
    expect(refund).toMatchObject({
      id: expect.stringMatching(/^rfnd_/),
      status: "processed",
      request_id: null,
    })
  })

  it("reads all refunds of a payment, page by page, also those without notes", async () => {
    const page = (from: number, length: number) => ({
      items: Array.from({ length }, (_, i) => ({
        ...made,
        id: `rfnd_Fake${String(from + i).padStart(6, "0")}`,
        notes: [],
        acquirer_data: [],
      })),
    })
    answers("get", `/payments/${PAYMENT}/refunds`, json(page(1, 100)), json(page(101, 2)))
    const all = await client.refundsOf(PAYMENT)
    expect(all).toHaveLength(102)
    expect(all[0]).toMatchObject({ request_id: null, bank_reference: null })
  })
})

describe("disputes and payouts (Task 7.5)", () => {
  const dispute = disputeEvent.payload.dispute.entity
  it("reads the documentation's disputes; what was taken is 0 when Razorpay leaves it out", async () => {
    answers("get", "/disputes", json(docsDisputes))
    const found = await client.disputes()
    expect(
      found.map(({ status, phase, amount_deducted }) => [status, phase, amount_deducted]),
    ).toEqual([
      ["open", "chargeback", 0],
      ["open", "chargeback", 100],
      ["won", "arbitration", 0],
      ["won", "pre_arbitration", 0],
      ["won", "chargeback", 0],
    ])
    expect(Object.keys(found[0]!)).not.toContain("lifecycle")
  })
  it("asks for one dispute, and refuses another one, an unknown status or an id that would change the address", async () => {
    answers(
      "get",
      `/disputes/${dispute.id}`,
      json(dispute),
      json({ ...dispute, id: "disp_Other01" }),
    )
    expect(await client.dispute(dispute.id)).toMatchObject({ amount: 39000, status: "open" })
    expect((await problem(client.dispute(dispute.id))).kind).toBe("odd_answer")
    answers("get", `/disputes/${dispute.id}`, json({ ...dispute, status: "settled" }))
    expect((await problem(client.dispute(dispute.id))).message).toContain("unexpected status")
    expect((await problem(client.dispute("../payments"))).kind).toBe("refused")
  })
  it("reads the documentation's payout of a day, page by page", async () => {
    const asked: string[] = []
    const [first] = docsPayout.items
    const many = Array.from({ length: 500 }, (_, i) => ({
      ...first,
      entity_id: `pay_Fake${i + 10_000}`,
    }))
    mswServer.use(
      http.get(`${RAZORPAY_API}/settlements/recon/combined`, ({ request }) => {
        asked.push(new URL(request.url).search)
        return HttpResponse.json(asked.length === 1 ? { items: many } : docsPayout)
      }),
    )
    const lines = await client.settledOn("2027-01-05")
    expect(asked).toEqual([
      "?year=2027&month=01&day=05&count=500&skip=0",
      "?year=2027&month=01&day=05&count=500&skip=500",
    ])
    expect(lines).toHaveLength(504)
    expect(lines.slice(500)).toMatchObject([
      { type: "payment", credit: 97100, fee: 2900, payment_id: null },
      { type: "refund", debit: 242500, payment_id: "pay_DEXq1pACSqFxtS" },
      { type: "transfer", fee: 296, tax: 46 },
      { type: "adjustment", credit: 1012, dispute_id: null },
    ])
    expect(Object.keys(lines[0]!)).not.toContain("notes")
  })
})

describe("what a payment means", () => {
  const captured = razorpayPaymentSchema.parse(capturedEvent.payload.payment.entity)
  const expected = { gatewayOrderId: captured.order_id as string, amountPaise: captured.amount }
  const from = (event: typeof failedEvent | typeof authorizedEvent) =>
    razorpayPaymentSchema.parse(event.payload.payment.entity)

  it("only a captured payment of our order and amount is paid", () => {
    expect(judgePayment(captured, expected)).toBe("paid")
    expect(judgePayment(from(authorizedEvent), expected)).toBe("not_yet")
    expect(judgePayment({ ...captured, status: "created" }, expected)).toBe("not_yet")
    expect(judgePayment(from(failedEvent), expected)).toBe("failed")
    expect(judgePayment({ ...captured, status: "refunded" }, expected)).toBe("refunded")
  })

  it.each([
    ["one paisa less", { amount: captured.amount - 1 }],
    ["one paisa more", { amount: captured.amount + 1 }],
    ["another currency", { currency: "USD" }],
    ["another order", { order_id: "order_AAAAAAAAAAAAAA" }],
    ["no order at all", { order_id: null }],
    ["a part of it already sent back", { amount_refunded: 1 }],
  ])("captured with %s is a mismatch", (_what, change) => {
    expect(judgePayment({ ...captured, ...change }, expected)).toBe("mismatch")
  })

  it("the money that arrived decides, whatever was tried before or after", () => {
    const failed = { ...captured, id: "pay_failed1", status: "failed" as const, created_at: 9e9 }
    const waiting = { ...captured, id: "pay_waiting1", status: "authorized" as const }
    expect(decidingPayment([failed, captured, waiting], expected)).toEqual({
      payment: captured,
      verdict: "paid",
    })
    expect(decidingPayment([failed, waiting], expected)?.verdict).toBe("not_yet")
    expect(decidingPayment([], expected)).toBeUndefined()
  })

  it("a status we don't know is an error, not a guess", () => {
    const odd = { ...capturedEvent.payload.payment.entity, status: "pending" }
    expect(razorpayPaymentSchema.safeParse(odd).success).toBe(false)
  })
})

describe("the signature of the browser's callback", () => {
  const ids = { orderId: ORDER, paymentId: "pay_N8FVRD1DzYzBh1" }
  // printf '<order>|<payment>' | openssl dgst -sha256 -hmac '<the fake secret>'
  const signature = "5711ffb34d29a270699cb6a48cb7a7b9aa8a0f2454d5fd9b2b939f04f276f0ef"

  it("agrees with openssl", () => {
    expect(isCallbackSignature({ ...ids, signature }, SECRET)).toBe(true)
  })

  it("refuses everything else", () => {
    const swapped = { orderId: ids.paymentId, paymentId: ids.orderId, signature }
    expect(isCallbackSignature(swapped, SECRET)).toBe(false)
    expect(isCallbackSignature({ ...ids, paymentId: "pay_other1", signature }, SECRET)).toBe(false)
    expect(isCallbackSignature({ ...ids, signature }, "another secret")).toBe(false)
    for (const wrong of [
      "",
      signature.slice(1),
      `${signature}00`,
      signature.toUpperCase(),
      "0".repeat(64),
      "z".repeat(64),
    ]) {
      expect(isCallbackSignature({ ...ids, signature: wrong }, SECRET)).toBe(false)
    }
    expect(hasSignature("text", signature, "")).toBe(false)
  })
})

describe("the keys", () => {
  const live = {
    RAZORPAY_KEY_ID: "rzp_live_FakeFakeFake12",
    RAZORPAY_KEY_SECRET: "abcABC123abcABC123abcABC",
  }

  it("both or none", () => {
    expect(razorpayConfig({})).toBeNull()
    expect(razorpayFrom({ RAZORPAY_KEY_ID: " ", RAZORPAY_KEY_SECRET: "" })).toBeNull()
    expect(razorpayConfig(env)).toEqual({
      keyId: KEY,
      keySecret: SECRET,
      environment: "development",
    })
    expect(() => razorpayConfig({ RAZORPAY_KEY_ID: KEY })).toThrow("both")
    expect(() => razorpayConfig({ RAZORPAY_KEY_SECRET: SECRET })).toThrow("both")
  })

  it("says what is wrong without showing the value", () => {
    expect(() => razorpayConfig({ ...env, RAZORPAY_KEY_ID: "wrong_value" })).toThrow(/rzp_test_/)
    expect(() => razorpayConfig({ ...env, RAZORPAY_KEY_SECRET: KEY })).toThrow(/key id pasted/)
    try {
      razorpayConfig({ ...env, RAZORPAY_KEY_ID: "wrong_value" })
    } catch (error) {
      expect(String(error)).not.toContain("wrong_value")
    }
  })

  it("the live shop starts only with live keys, the others also without any", () => {
    expect(() => assertPaymentSettings({})).not.toThrow()
    expect(() => assertPaymentSettings({ ...env, APP_ENV: "staging" })).not.toThrow()
    const webhook = { RAZORPAY_WEBHOOK_SECRET: "aSecretOfTheWebhook001" }
    expect(() =>
      assertPaymentSettings({ ...live, ...webhook, APP_ENV: "production" }),
    ).not.toThrow()
    for (const wrong of [{}, env, { ...live, RAZORPAY_KEY_SECRET: SECRET }]) {
      expect(() => assertPaymentSettings({ ...wrong, APP_ENV: "production" })).toThrow("live keys")
    }
  })
})
