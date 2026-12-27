/// <reference types="jest" />
/** Attempts to pay and the Razorpay provider inside Medusa (Task 6.2; CO-06, T33; docs/adr/0025). Razorpay is faked. */
import { createHmac } from "node:crypto"

import type { PaymentDTO } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { openAttempt, saveGatewayOrder, type Attempt } from "../../src/checkout/attempts"
import { checkCallback } from "../../src/checkout/razorpay-callback"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { toMedusaAmount } from "../../src/lib/money"
import { RAZORPAY_API, razorpayFrom } from "../../src/lib/razorpay"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { NO_BUYER, NO_SNAPSHOT, plainHold } from "../helpers/holds"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const PROVIDER = "pp_razorpay_india"
const SECRET = "fakeFakeFakeFakeFake1234"
const wanted = {
  holdId: "hold_1",
  cartId: "cart_1",
  method: "online" as const,
  amountPaise: 124_950,
  version: "v1",
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { sql, send, shop, alerts } = shopVisitors(api, getContainer)
    const open = async (change: Partial<typeof wanted> = {}) => {
      const { holdId, cartId } = { ...wanted, ...change }
      await plainHold(getContainer(), holdId, cartId)
      return inTransaction(getContainer(), (tx) =>
        openAttempt(tx, {
          ...wanted,
          ...change,
          snapshot: NO_SNAPSHOT,
          buyer: NO_BUYER,
          replacedUntil: null,
        }),
      )
    }
    const payments = () => getContainer().resolve(Modules.PAYMENT)

    /** A small Razorpay: remembers orders, and answers with the payments that the test gives it */
    let made: { amount: number; receipt: string; notes: object }[]
    let calls: string[]
    let paid: object[]
    /** Changes the next answers to "create order" */
    let answer: (order: object) => object | Promise<object>
    beforeEach(() => {
      process.env.RAZORPAY_KEY_ID = "rzp_test_FakeFakeFake12"
      process.env.RAZORPAY_KEY_SECRET = SECRET
      made = []
      calls = []
      paid = []
      answer = (order) => order
      const real = globalThis.fetch
      jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = String(input)
        if (!url.startsWith(RAZORPAY_API)) return real(input, init)
        const path = url.slice(RAZORPAY_API.length)
        calls.push(`${init?.method} ${path.split("/")[1]}`)
        if (init?.method === "POST") {
          const order = JSON.parse(String(init.body))
          made.push(order)
          const id = `order_Fake${String(made.length).padStart(6, "0")}`
          const fresh = { id, status: "created", amount_paid: 0, currency: "INR" }
          return Response.json(
            await answer({ ...fresh, amount: order.amount, receipt: order.receipt }),
          )
        }
        return Response.json(path.startsWith("/orders") ? { items: paid } : paid[0])
      })
    })
    afterEach(() => {
      delete process.env.RAZORPAY_KEY_ID
      delete process.env.RAZORPAY_KEY_SECRET
    })

    const payment = (attempt: Attempt, change: object = {}) => ({
      id: "pay_Fake000001",
      order_id: attempt.gatewayOrderId,
      amount: attempt.amountPaise,
      currency: "INR",
      status: "captured",
      method: "upi",
      created_at: 1_798_128_952,
      ...change,
    })

    /** What startPayment (Task 6.4) will do in Medusa: our amount, not linked to the cart */
    async function session(attempt: Attempt, rupees = toMedusaAmount(attempt.amountPaise)) {
      const [collection] = await payments().createPaymentCollections([
        { currency_code: "inr", amount: rupees },
      ] as never)
      return payments().createPaymentSession(
        collection?.id as string,
        {
          provider_id: PROVIDER,
          currency_code: "inr",
          amount: rupees,
          data: { attempt_id: attempt.id },
        } as never,
      )
    }
    const saved = async (id: string) =>
      (
        await sql<{ gateway: string | null; status: string }>(
          "select gateway_order_id as gateway, status from checkout_attempt where id = ?",
          [id],
        )
      )[0]

    it("CO-06: one attempt per hold while the total stays the same, a new one when it changes", async () => {
      const first = await open()
      expect(first).toMatchObject({ ...wanted, status: "open", provider: "razorpay" })
      expect(await open()).toEqual(first)
      const other = await open({ amountPaise: 120_000 })
      expect(other.id).not.toBe(first.id)
      expect((await saved(first.id))?.status).toBe("superseded")
      // The same amount for something else, then cash
      const swapped = await open({ amountPaise: 120_000, version: "v2" })
      expect(swapped.id).not.toBe(other.id)
      const cash = await open({ method: "cod" as never })
      expect(cash.provider).toBeNull()
      const rows = await sql("select 1 from checkout_attempt where status = 'open'")
      expect(rows).toHaveLength(1)
      await expect(open({ cartId: "cart_2" })).rejects.toThrow("another cart")
      await sql("update checkout_attempt set status = 'accepted' where id = ?", [cash.id])
      await expect(open()).rejects.toThrow("already paid")
    })

    it("CO-06: twenty taps at the same moment make one attempt; with other totals, one stays open", async () => {
      const same = await runConcurrently(20, () => open())
      expect(same.rejected).toEqual([])
      expect(new Set(same.fulfilled.map(({ id }) => id)).size).toBe(1)
      const mixed = await runConcurrently(20, ({ index }) => open({ version: `v${index % 4}` }))
      expect(mixed.rejected).toEqual([])
      expect(await sql("select 1 from checkout_attempt where status = 'open'")).toHaveLength(1)
    })

    it("the database itself refuses to change what an attempt is for (rule 5)", async () => {
      const first = await open()
      await saveGatewayOrder(sqlFrom(getContainer()), first.id, "order_Fake000001")
      const second = await open({ version: "v2" })
      const change = (what: string, id = first.id) =>
        sql(`update checkout_attempt set ${what} where id = ?`, [id])
      await expect(change("amount_paise = 1")).rejects.toThrow("can not be changed")
      await expect(change("cart_id = 'cart_2'")).rejects.toThrow("can not be changed")
      await expect(change("gateway_order_id = 'order_x'")).rejects.toThrow("can not be changed")
      await expect(change("gateway_order_id = null")).rejects.toThrow("can not be changed")
      await expect(change("status = 'open'")).rejects.toThrow("from superseded to open")
      await expect(change("gateway_order_id = 'order_Fake000001'", second.id)).rejects.toThrow(
        "gateway_order",
      )
      await expect(sql("delete from checkout_attempt")).rejects.toThrow("can not be deleted")
      // The first payment wins, also in the window that was replaced (T30). Then no other can
      await change("status = 'accepted'")
      await expect(change("status = 'accepted'", second.id)).rejects.toThrow("one_accepted")
      await expect(change("status = 'superseded'")).rejects.toThrow("from accepted")
      for (const [column, value] of [
        ["amount_paise", "0"],
        ["currency", "'USD'"],
        ["provider", "null"],
        ["id", `'${"x".repeat(41)}'`],
      ] as const) {
        const row: Record<string, string> = {
          id: "'att_new'",
          hold_id: "'hold_2'",
          cart_id: "'cart_2'",
          method: "'online'",
          provider: "'razorpay'",
          amount_paise: "100",
          currency: "'INR'",
          version: "'v1'",
          snapshot: "'{}'",
          [column]: value,
        }
        await expect(
          sql(
            `insert into checkout_attempt (${Object.keys(row)}) values (${Object.values(row).join()})`,
          ),
        ).rejects.toThrow("checkout_attempt_")
      }
    })

    it("CO-06: Medusa's session makes one Razorpay order for exactly our paise, and uses it again", async () => {
      const attempt = await open()
      const first = await session(attempt)
      expect(made).toEqual([
        expect.objectContaining({
          amount: 124_950,
          receipt: attempt.id,
          notes: { cart_id: "cart_1", hold_id: "hold_1", env: "development" },
        }),
      ])
      expect(first).toMatchObject({
        status: "pending",
        data: { attempt_id: attempt.id, razorpay_order_id: "order_Fake000001" },
      })
      expect(JSON.stringify(first.data)).not.toMatch(/amount|secret|rzp_/)
      expect((await session(await open())).data).toMatchObject({
        razorpay_order_id: "order_Fake000001",
      })
      expect(made).toHaveLength(1)
      // Another total: a new order. The old one stays known, because it can still be paid
      const next = await session(await open({ amountPaise: 100_000 }))
      expect(next.data).toMatchObject({ razorpay_order_id: "order_Fake000002" })
      expect(await saved(attempt.id)).toEqual({
        gateway: "order_Fake000001",
        status: "superseded",
      })
    })

    it("taps at the same moment show everybody the same order, also if Razorpay makes several", async () => {
      const attempt = await open()
      const { fulfilled, rejected } = await runConcurrently(5, () => session(attempt))
      expect(rejected).toEqual([])
      const orders = new Set(fulfilled.map(({ data }) => data?.razorpay_order_id))
      expect([...orders]).toEqual([(await saved(attempt.id))?.gateway])
    })

    it("T33: refuses another amount, a replaced attempt, or none at all, without asking Razorpay", async () => {
      const attempt = await open()
      await expect(session(attempt, "1249.49")).rejects.toThrow("isn't the total")
      await expect(session(attempt, "1")).rejects.toThrow("isn't the total")
      await expect(session({ ...attempt, id: "att_unknown" })).rejects.toThrow("only start at")
      const cash = await open({ method: "cod" as never })
      await expect(session(cash)).rejects.toThrow("only start at checkout")
      await expect(session(attempt)).rejects.toThrow("replaced by a newer one")
      expect(calls).toEqual([])
      expect(await sql("select 1 from payment_session where deleted_at is null")).toEqual([])
    })

    it("T33: Medusa's own payment routes are closed, so nobody can pay past our checkout", async () => {
      await updateRegionsWorkflow(getContainer()).run({
        input: { selector: { id: shop().regionId }, update: { payment_providers: [PROVIDER] } },
      })
      const { data } = await send(
        "POST /store/carts",
        {},
        {
          region_id: shop().regionId,
          email: "buyer@example.com",
          items: [{ variant_id: shop().variantId, quantity: 1 }],
        },
      )
      const cart = data.cart.id
      const [collection] = await payments().createPaymentCollections([
        { currency_code: "inr", amount: 1_500 },
      ])
      const sessions = `/store/payment-collections/${collection?.id}/payment-sessions`
      for (const [route, body] of [
        ["/store/payment-collections", { cart_id: cart }],
        [sessions, { provider_id: PROVIDER, data: { attempt_id: (await open()).id } }],
        [`/store/carts/${cart}/complete`, {}],
      ] as const) {
        expect((await send(`POST ${route}`, {}, body)).status).toBe(404)
      }
      expect(calls).toEqual([])
      expect(await sql("select 1 from payment_session")).toEqual([])
    })

    it("an odd answer stops the payment, tells the owner, and saves nothing", async () => {
      const attempt = await open()
      answer = (order) => ({ ...order, amount: 100 })
      await expect(session(attempt)).rejects.toThrow("isn't the one we asked for")
      expect((await saved(attempt.id))?.gateway).toBeNull()
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ severity: "critical", key: "razorpay:odd_answer" }),
      )
      // Replaced while Razorpay was answering: nobody gets that order, but we still know it
      answer = async (order) => {
        await open({ version: "v2" })
        return order
      }
      await expect(session(attempt)).rejects.toThrow("replaced by a newer one")
      expect(await saved(attempt.id)).toEqual({ gateway: "order_Fake000002", status: "superseded" })
    })

    it("rule 3: Medusa records a payment only when Razorpay has captured our amount", async () => {
      let attempt = await open()
      const { id } = await session(attempt)
      attempt = { ...attempt, gatewayOrderId: (await saved(attempt.id))?.gateway ?? null }
      const status = async () =>
        (await sql<{ status: string }>("select status from payment_session where id = ?", [id]))[0]
          ?.status
      for (const [list, expected] of [
        [[], "pending"],
        [[payment(attempt, { status: "authorized" })], "pending"],
        [[payment(attempt, { status: "failed" })], "pending"],
        [[payment(attempt, { status: "refunded" })], "canceled"],
        [[payment(attempt, { amount: 100 })], "error"],
        [[payment(attempt, { currency: "USD" })], "error"],
      ] as const) {
        paid = [...list]
        await expect(payments().authorizePaymentSession(id, {})).rejects.toThrow("not authorized")
        expect(await status()).toBe(expected)
      }
      expect(await sql("select 1 from payment")).toEqual([])

      paid = [payment(attempt, { id: "pay_Fake000000", status: "failed" }), payment(attempt)]
      const done = (await payments().authorizePaymentSession(id, {})) as PaymentDTO
      expect(done).toMatchObject({ data: { razorpay_payment_id: "pay_Fake000001", method: "upi" } })
      const again = await payments().authorizePaymentSession(id, {})
      expect(again?.id).toBe(done.id)
      expect(await sql("select amount::text from capture")).toEqual([{ amount: "1249.5" }])

      // Neither a refund nor a cancellation in Medusa touches the money (Task 7.2)
      const before = calls.length
      await expect(
        payments().refundPayment({ payment_id: done.id, amount: 1 } as never),
      ).rejects.toThrow("own list of refunds")
      await payments().cancelPayment(done.id)
      expect(calls).toHaveLength(before)
    })

    it("the browser's callback: own order, right signature, then Razorpay's word", async () => {
      const db = sqlFrom(getContainer())
      const first = await open()
      const attempt = await saveGatewayOrder(db, first.id, "order_Fake000009")
      await open({ version: "v2" }) // replaced in another tab, but this window is still open
      const deps = { sql: db, client: razorpayFrom(process.env)!, keySecret: SECRET }
      const sign = (order: string, id: string) =>
        createHmac("sha256", SECRET).update(`${order}|${id}`).digest("hex")
      const body = {
        razorpay_payment_id: "pay_Fake000001",
        razorpay_order_id: "order_Fake000009",
        razorpay_signature: sign("order_Fake000009", "pay_Fake000001"),
      }
      const refused = [
        ["cart_2", body, "unknown_order"],
        ["cart_1", { ...body, razorpay_order_id: "order_Fake000010" }, "unknown_order"],
        ["cart_1", { ...body, razorpay_payment_id: "pay_Fake000002" }, "wrong_signature"],
        ["cart_1", { ...body, razorpay_signature: "0".repeat(64) }, "wrong_signature"],
      ] as const
      for (const [cart, sent, result] of refused) {
        expect(await checkCallback(deps, cart, sent)).toEqual({ result })
      }
      expect(calls).toEqual([])
      for (const [change, verdict] of [
        [{}, "paid"],
        [{ status: "authorized" }, "not_yet"],
        [{ amount: 1 }, "mismatch"],
        [{ order_id: "order_Fake000001" }, "mismatch"],
      ] as const) {
        paid = [payment(attempt, change)]
        expect(await checkCallback(deps, "cart_1", body)).toMatchObject({
          result: "checked",
          verdict,
          attempt: { id: first.id, status: "superseded" },
        })
      }
    })

    it("without keys nobody can pay, and the shop still runs", async () => {
      delete process.env.RAZORPAY_KEY_ID
      delete process.env.RAZORPAY_KEY_SECRET
      await expect(session(await open())).rejects.toThrow("isn't set up yet")
      expect((await send("GET /store/regions")).status).toBe(200)
    })
  },
})
