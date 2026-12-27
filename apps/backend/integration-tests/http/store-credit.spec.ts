/// <reference types="jest" />
/** Paying with store credit (Task 7.3; RX-05; PRD §11, §12; rules 2, 3, 5; docs/adr/0036). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { expireHolds } from "../../src/checkout/expire-holds"
import { endOldCredit } from "../../src/checkout/store-credit"
import { inTransaction } from "../../src/lib/db"
import { TEMPLATES } from "../../src/messaging/templates"
import { cancelOrder, confirmCashOrder, finishCancellations } from "../../src/orders/cancel"
import { requestErasure } from "../../src/privacy/delete-request"
import { workOnRefunds } from "../../src/refunds/due"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { giveCredit } from "../helpers/credit"
import { payableCart, stockOf } from "../helpers/holds"
import { deliver } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { eventually, refusal } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, pay, sql, address, shop, logIn } = shopVisitors(api, getContainer)
    type Person = Awaited<ReturnType<typeof logIn>>

    const cartOf = ({ id, email }: { id?: string; email: string }, quantity = 1) =>
      payableCart(getContainer(), shop(), [[shop().variantId, quantity]], address(), {
        email,
        ...(id ? { customer_id: id } : {}),
      })
    const choose = (cart: string, headers: Headers, use = true) =>
      send(`POST /store/carts/${cart}/store-credit`, headers, { use })
    /** A logged-in customer with credit, and a cart that wants to use it */
    async function withCredit(paise: number, quantity = 1) {
      const person = await logIn()
      if (paise > 0) await giveCredit(getContainer(), person.id, paise)
      const cart = await cartOf(person, quantity)
      expect((await choose(cart, person.headers)).status).toBe(200)
      return { person, cart }
    }
    const totals = async (cart: string, headers: Headers, method = "online") =>
      (await send(`GET /store/carts/${cart}/totals?payment=${method}`, headers)).data.totals
    const credit = async ({ headers }: Person) =>
      (await send("GET /store/customers/me/store-credit", headers)).data.store_credit
    const account = async (id: string) =>
      (
        await sql(
          "select issued_paise::int as issued, used_paise::int as used from store_credit_account where customer_id = ?",
          [id],
        )
      )[0]
    const ledger = () =>
      sql<{ type: string; paise: number }>(
        `select type, amount_paise::int as paise from money_ledger where reference not like 'gift%' order by created_at, type`,
      )
    const orders = async () => (await sql(`select id from "order"`)).length

    it("pays a part: the server works it out, Razorpay gets the rest, and it is used once", async () => {
      const { person, cart } = await withCredit(200_00)
      const seen = await totals(cart, person.headers)
      const total = seen.grand_total_paise
      expect(seen).toMatchObject({
        store_credit: { available_paise: 200_00, chosen: true, used_paise: 200_00 },
        to_pay_paise: total - 200_00,
      })
      // Amounts in the request are refused, as everywhere
      const forged = { use: true, amount_paise: 1 }
      const refused = await send(`POST /store/carts/${cart}/store-credit`, person.headers, forged)
      expect(refused.status).toBe(400)

      const done = await pay(cart, person.headers)
      expect([done.status, done.data.message]).toEqual([200, undefined])
      const payment = razorpayNow().payments[0]!
      expect(payment.amount).toBe(total - 200_00)
      await runConcurrently(3, () => confirmOrderFromPayment(getContainer(), payment.id, "webhook"))
      expect(await ledger()).toEqual([
        { type: "payment_captured", paise: total - 200_00 },
        { type: "store_credit_used", paise: 200_00 },
      ])
      expect(await account(person.id)).toEqual({ issued: 200_00, used: 200_00 })
      const [order] = await sql<{ id: string }>(`select id from "order"`)
      const { summary } = (await send(`GET /store/orders/${order?.id}/summary`, person.headers))
        .data
      expect(summary).toMatchObject({
        grand_total_paise: total,
        store_credit_paise: 200_00,
        to_pay_paise: total - 200_00,
      })
      const mine = await credit(person)
      expect(mine).toMatchObject({ balance_paise: 0, held_paise: 0 })
      expect(mine.lines).toMatchObject([
        { amount_paise: -200_00, number: summary.number },
        { amount_paise: 200_00, number: null },
      ])
      expect(await sql("select 1 from cart_store_credit")).toHaveLength(0)
    })

    it("pays everything: no Razorpay, one order however often Pay is tapped", async () => {
      const { person, cart } = await withCredit(5000_00)
      const { grand_total_paise: total, to_pay_paise } = await totals(cart, person.headers)
      expect(to_pay_paise).toBe(0)
      const { fulfilled } = await runConcurrently(3, () => startPaying(cart, person.headers))
      const made = fulfilled.filter(({ status }) => status === 200)
      expect(made.length).toBeGreaterThan(0)
      const again = await startPaying(cart, person.headers)
      const numbers = [...made, again].flatMap(({ data }) => data.payment?.order?.number ?? [])
      expect(new Set(numbers).size).toBe(1)
      expect([await orders(), razorpayNow().calls.length]).toEqual([1, 0])
      expect(await ledger()).toEqual([{ type: "store_credit_used", paise: total }])
      expect(await sql("select status from order_ops")).toEqual([{ status: "paid" }])
      expect((await credit(person)).balance_paise).toBe(5000_00 - total)
      expect((await stockOf(getContainer(), shop().variantId)).promised).toBe(1)
    })

    it("two carts at the same moment never use the same rupee; the database refuses too", async () => {
      const { person, cart } = await withCredit(5000_00)
      const { grand_total_paise: total } = await totals(cart, person.headers)
      const other = await logIn()
      await giveCredit(getContainer(), other.id, total)
      const carts = [await cartOf(other), await cartOf(other)]
      for (const one of carts) await choose(one, other.headers)
      const both = await Promise.all(carts.map((one) => startPaying(one, other.headers)))
      const free = both.filter(({ data }) => data.payment?.order)
      expect(free).toHaveLength(1)
      expect(await account(other.id)).toEqual({ issued: total, used: total })
      const past = sql("update store_credit_account set used_paise = issued_paise + 1")
      expect(await refusal(past)).toContain("store_credit_account_not_more")
      const less = sql("update store_credit_account set issued_paise = 0, used_paise = 0")
      expect(await refusal(less)).toBeTruthy()
      expect(await account(person.id)).toEqual({ issued: 5000_00, used: 0 })
    })

    it("kept while a payment runs; free again when nobody pays", async () => {
      const { person, cart } = await withCredit(200_00)
      expect((await startPaying(cart, person.headers)).status).toBe(200)
      expect(await credit(person)).toMatchObject({ balance_paise: 200_00, held_paise: 200_00 })
      const second = await cartOf(person)
      await choose(second, person.headers)
      const { store_credit } = await totals(second, person.headers)
      expect(store_credit).toEqual({ available_paise: 0, chosen: true, used_paise: 0 })
      await sql("update checkout_hold set expires_at = now() - interval '1 hour'")
      await expireHolds(getContainer())
      expect(await credit(person)).toMatchObject({ balance_paise: 200_00, held_paise: 0 })
      expect((await totals(second, person.headers)).store_credit.used_paise).toBe(200_00)
    })

    it("a payment that comes late claims its credit again; is it gone, the money goes back", async () => {
      const { person, cart } = await withCredit(200_00)
      const started = await startPaying(cart, person.headers)
      await sql("update checkout_hold set expires_at = now() - interval '1 minute'")
      // Before it lets go, the shop asks Razorpay: nothing has been paid yet
      await expireHolds(getContainer())
      const late = razorpayNow().pay(started.data.payment.razorpay.order_id)
      const second = await cartOf(person)
      await choose(second, person.headers)
      expect((await pay(second, person.headers)).status).toBe(200)

      expect(await confirmOrderFromPayment(getContainer(), late.id, "webhook")).toBe("credit_used")
      expect(await orders()).toBe(1)
      await workOnRefunds(getContainer())
      expect(razorpayNow().refunds).toMatchObject([{ payment_id: late.id, amount: late.amount }])
      expect(await sql("select reason, status, way from refund_request")).toEqual([
        { reason: "paid_credit_used", status: "completed", way: "original" },
      ])
      expect(await account(person.id)).toEqual({ issued: 200_00, used: 200_00 })
    })

    it("a payment that comes late with its credit still there becomes the order", async () => {
      const { person, cart } = await withCredit(200_00)
      const started = await startPaying(cart, person.headers)
      await sql("update checkout_hold set expires_at = now() - interval '1 minute'")
      // Before it lets go, the shop asks Razorpay: nothing has been paid yet
      await expireHolds(getContainer())
      const late = razorpayNow().pay(started.data.payment.razorpay.order_id)
      expect(await confirmOrderFromPayment(getContainer(), late.id, "webhook")).toBe("confirmed")
      expect(await account(person.id)).toEqual({ issued: 200_00, used: 200_00 })
    })

    it("cancelled: the credit is there again at once, the money goes back the way it came", async () => {
      const said = jest.spyOn(TEMPLATES.order_cancelled.params, "safeParse")
      const { person, cart } = await withCredit(200_00)
      await pay(cart, person.headers)
      const [order] = await sql<{ id: string }>(`select id from "order"`)
      const { amount } = razorpayNow().payments[0]!
      await cancelOrder(getContainer(), order?.id as string, {
        actor: { type: "customer" },
        code: "by_customer",
      })
      expect((await credit(person)).balance_paise).toBe(200_00)
      await finishCancellations(getContainer())
      await workOnRefunds(getContainer())
      await workOnRefunds(getContainer())
      expect(razorpayNow().refunds).toMatchObject([{ amount }])
      expect(await account(person.id)).toEqual({ issued: 400_00, used: 200_00 })
      expect(said.mock.calls.map(([params]) => params)).toContainEqual(
        expect.objectContaining({ refund_paise: amount, credit_paise: 200_00 }),
      )
    })

    it("cash on delivery: the courier collects only what is left", async () => {
      const { person, cart } = await withCredit(200_00)
      const { to_pay_paise } = await totals(cart, person.headers, "cod")
      const { data } = await startPaying(cart, person.headers, "cod")
      const { id } = data.payment.order
      expect(await account(person.id)).toEqual({ issued: 200_00, used: 200_00 })
      const customer = { actor: { type: "customer" as const }, reason: "Button" }
      expect(await confirmCashOrder(getContainer(), id, customer)).toBe(true)
      await deliver(getContainer(), id)
      expect(await ledger()).toEqual([
        { type: "store_credit_used", paise: 200_00 },
        { type: "cod_receivable", paise: to_pay_paise },
      ])
    })

    it("guests have none, and nobody touches somebody else's", async () => {
      const { person, cart } = await withCredit(200_00)
      const guest = await cartOf({ email: "guest@example.com" })
      expect((await choose(guest, {})).status).toBe(401)
      expect((await totals(guest, {})).store_credit).toBeNull()
      const stranger = await logIn()
      expect((await choose(cart, stranger.headers, false)).status).toBe(404)
      expect((await send("GET /store/customers/me/store-credit")).status).toBe(401)
      expect((await credit(stranger)).lines).toEqual([])
      expect((await choose(cart, person.headers, false)).status).toBe(200)
      expect((await totals(cart, person.headers)).store_credit).toMatchObject({ used_paise: 0 })
    })

    it("ends when it is time, and with the account", async () => {
      const day = 86_400_000
      const person = await logIn()
      await giveCredit(getContainer(), person.id, 100_00, new Date(Date.now() - day))
      await giveCredit(getContainer(), person.id, 50_00, new Date(Date.now() + day))
      const night = () =>
        endOldCredit(
          (work) => inTransaction(getContainer(), work),
          (text, values) => sql(text, values as string[]),
        )
      expect([await night(), await night()]).toEqual([1, 0])
      expect((await credit(person)).balance_paise).toBe(50_00)

      const asked = await send("GET /store/customers/me/delete-request", person.headers)
      expect(asked.data.store_credit_paise).toBe(50_00)
      const receiver = { channel: "email", to: person.email } as const
      await requestErasure(getContainer(), person.id, receiver)
      await eventually(async () => {
        const [row] = await sql<{ used: number }>(
          "select used_paise::int as used from store_credit_account where customer_id = ?",
          [person.id],
        )
        if (row?.used !== 150_00) throw new Error("Not erased yet")
        return row
      })
      expect(await account(person.id)).toEqual({ issued: 150_00, used: 150_00 })
    })
  },
})
