/// <reference types="jest" />
/**
 * Independent review of Phase 6 (Prompt Book C.5, docs/reviews/phase-6-review.md; ADR 0032). Each test showed a defect; its name says what
 * should be true. All are corrected, and the tests guard the corrections.
 */
import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { findByCode, sellAtCounter } from "../../src/checkout/counter-sale"
import { closeUnpaidOrders, endHold, expireHolds } from "../../src/checkout/expire-holds"
import { savePayment } from "../../src/checkout/gateway-payments"
import { holdOfCart, MAX_CASH_PER_NETWORK } from "../../src/checkout/holds"
import { networkHash, phoneHash } from "../../src/checkout/signals"
import { finishUnfinished } from "../../src/checkout/unfinished"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { cancelOrder, confirmCashOrder } from "../../src/orders/cancel"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { IP_HEADER, newEmail, newIp, newPhone } from "../helpers/login"
import { razorpayNow, type FakePayment } from "../helpers/razorpay"
import { adminHeaders, createSale, endSale } from "../helpers/shop"
import { withSlowDiscounts } from "../helpers/slow-discounts"
import { MARKER, shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, logIn } = shopVisitors(api, getContainer)

    async function readyCart(quantity = 1, phone = newPhone()) {
      const items: [string, number][] = [[shop().variantId, quantity]]
      return payableCart(getContainer(), shop(), items, address(phone), { email: newEmail() })
    }
    async function tapPay(cart: string): Promise<{ order_id: string; amount_paise: number }> {
      const { status, data } = await startPaying(cart)
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.razorpay
    }
    const totalsOf = async (cart: string) =>
      (await send(`GET /store/carts/${cart}/totals?payment=online`)).data.totals
    const payWith = (cart: string, version: string) =>
      send(
        `POST /store/carts/${cart}/pay`,
        { [TOTAL_VERSION_HEADER]: version },
        { method: "online" },
      )
    const confirm = (id: string) => confirmOrderFromPayment(getContainer(), id, "webhook")
    const later = (minutes: number) => ({ now: new Date(Date.now() + minutes * 60_000) })
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    const coupon = (code: string, value_bp: number, terms: object = {}) =>
      createCoupon(
        getContainer(),
        newCouponSchema.parse({
          code,
          title: `Offer ${code}`,
          offer: { kind: "percent", value_bp },
          ...terms,
        }),
        "test",
      )
    const use = (cart: string, code: string) =>
      send(`POST /store/carts/${cart}/coupon`, {}, { code })
    /** Orders that count, with what was paid and the discount they got */
    const paidOrders = () =>
      sql<{ amount: number; discount: number; pieces: number }>(
        `select a.amount_paise::int as amount, (a.snapshot->>'discount_total_paise')::int as discount,
           (a.snapshot->'lines'->0->>'quantity')::int as pieces
         from order_ops s join checkout_attempt a on a.id = s.attempt_id
         where s.status in ('paid', 'on_hold') order by s.created_at`,
      )

    it("BLOCKER 1, T33: nobody pays less by changing the quantity at the same moment as tapping Pay", async () => {
      await setStock(getContainer(), shop().variantId, 50)
      await coupon("TEN", 1000)
      const cart = await readyCart(1)
      await use(cart, "TEN")
      const honest = (await totalsOf(cart)).grand_total_paise as number
      const line = (await send(`GET /store/carts/${cart}`)).data.cart.items[0].id
      const setTo = (quantity: number) =>
        send(`POST /store/carts/${cart}/line-items/${line}`, {}, { quantity })
      /** From 10 pieces to 1. Medusa saves the quantity first and the new discount a moment later */
      async function whileChanging<T>(look: () => Promise<T | undefined>): Promise<T | undefined> {
        for (let round = 0; round < 8; round++) {
          await setTo(10)
          let done = false
          const change = setTo(1).finally(() => (done = true))
          let found: T | undefined
          while (!done && !found) found = await look()
          await change
          if (found) return found
        }
        return undefined
      }
      const order = await withSlowDiscounts(sql, async () => {
        const version = await whileChanging(async () => {
          const totals = await totalsOf(cart)
          const odd = totals?.lines?.[0]?.quantity === 1 && totals.grand_total_paise < honest
          return odd ? (totals.version as string) : undefined
        })
        return whileChanging(async () => {
          const { status, data } = await payWith(cart, version ?? "none")
          return status === 200 ? (data.payment.razorpay.order_id as string) : undefined
        })
      })
      if (order) await confirm(razorpayNow().pay(order).id)
      // Before the correction, one necklace of ₹1,500 was sold for the delivery fee, ₹79
      const cheap = (await paidOrders()).filter(({ amount }) => amount < honest)
      expect({ honest, cheap }).toEqual({ honest, cheap: [] })
    })

    it("BLOCKER 1, T35: the discount of one coupon is never paid under the name of another one", async () => {
      await coupon("ONCE50", 5000, { per_customer_limit: 1 })
      await coupon("FIVE", 500)
      const phone = newPhone()
      for (let round = 0; round < 3; round++) {
        const cart = await readyCart(1, phone)
        await use(cart, "ONCE50")
        const { version } = await totalsOf(cart)
        const chosen = async () => {
          const [row] = await sql<{ id: string }>(
            "select promotion_id as id from cart_coupon where cart_id = ?",
            [cart],
          )
          return row?.id
        }
        const before = await chosen()
        const payOnceChosen = async () => {
          for (let i = 0; i < 200 && (await chosen()) === before; i++) await wait(5)
          return payWith(cart, version)
        }
        const [, { status, data }] = await withSlowDiscounts(sql, () =>
          Promise.all([use(cart, "FIVE"), payOnceChosen()]),
        )
        if (status === 200) await confirm(razorpayNow().pay(data.payment.razorpay.order_id).id)
      }
      const half = (await paidOrders()).filter(({ discount }) => discount === 75_000)
      expect(half.length).toBeLessThanOrEqual(1)
    })

    it("CRITICAL 2, T35: once per customer stays once, also when the coupon is taken off a cart whose payment is open", async () => {
      await coupon("ONCE50", 5000, { per_customer_limit: 1 })
      const phone = newPhone()
      const first = await readyCart(1, phone)
      await use(first, "ONCE50")
      const one = await tapPay(first)
      // Razorpay's window of the first cart stays open. In another tab the coupon is taken off again
      await send(`DELETE /store/carts/${first}/coupon`)
      const second = await readyCart(1, phone)
      const two = (await use(second, "ONCE50")).status === 200 ? await tapPay(second) : null
      await confirm(razorpayNow().pay(one.order_id).id)
      if (two) await confirm(razorpayNow().pay(two.order_id).id)
      expect((await paidOrders()).filter(({ discount }) => discount > 0)).toHaveLength(1)
    })

    it("MAJOR 3, decision 9: a payment that is started two days after the order was closed makes no order at the old price", async () => {
      const container = getContainer()
      const prices = [{ variant_id: shop().variantId, amount: 500 }]
      const sale = await createSale(container, prices, {
        starts_at: new Date(Date.now() - 60_000),
      })
      const cart = await readyCart()
      const { order_id, amount_paise } = await tapPay(cart)
      await expireHolds(container, later(16))
      await sql("update checkout_hold set expires_at = now() - interval '2 days', check_at = null")
      expect(await closeUnpaidOrders(container)).toBe(1)
      await endSale(container, sale, new Date(Date.now() - 1000))
      expect((await totalsOf(cart)).grand_total_paise).toBeGreaterThan(amount_paise)
      // Razorpay's order has no end: whoever has kept its id opens the window again and pays
      await confirm(razorpayNow().pay(order_id).id)
      expect(await paidOrders()).toEqual([])
    })

    for (const method of ["cod", "online"] as const) {
      it(`MAJOR 4: late money arrived and the process stopped halfway: the customer isn't asked to pay again (${method})`, async () => {
        const container = getContainer()
        const cart = await readyCart()
        const { order_id } = await tapPay(cart)
        await expireHolds(container, later(16))
        await closeUnpaidOrders(container, later(61))
        const payment = razorpayNow().pay(order_id)
        await sql(
          `create function stop_it() returns trigger language plpgsql as $$ begin raise exception 'test: crash'; end $$`,
        )
        await sql(
          `create trigger stop_it before insert on reservation_item for each row execute function stop_it()`,
        )
        await expect(confirm(payment.id)).rejects.toThrow()
        await sql("drop trigger stop_it on reservation_item")
        await sql("drop function stop_it()")
        expect(await sql("select outcome from gateway_payment")).toEqual([{ outcome: "accepted" }])

        const { status, data } = await startPaying(cart, {}, method)
        await sql(
          "update checkout_hold set updated_at = now() - interval '2 minutes', check_at = null",
        )
        await finishUnfinished(container)
        const orders = await sql(
          `select s.status, s.payment_method, a.amount_paise::int as amount from order_ops s
           join checkout_attempt a on a.id = s.attempt_id where s.status <> 'closed'`,
        )
        const asked = data.payment?.razorpay?.amount_paise ?? null
        expect({ status, type: data.type, asked, orders }).toEqual({
          status: 409,
          type: "already_paid",
          asked: null,
          orders: [{ status: "paid", payment_method: "online", amount: payment.amount }],
        })
      })
    }

    it("MAJOR 5: one guest without any proof can't take all pieces with cash orders", async () => {
      await setStock(getContainer(), shop().variantId, 8)
      const phone = newPhone()
      const answers: number[] = []
      for (let i = 0; i < 8; i++) {
        answers.push((await startPaying(await readyCart(1, phone), {}, "cod")).status)
      }
      const { stocked, promised } = await stockOf(getContainer(), shop().variantId)
      expect(answers).toContain(429)
      expect(stocked - promised).toBeGreaterThan(0)
    })

    it("MAJOR 6, N13: staff can't cancel a paid order or free its pieces past our own status", async () => {
      const cart = await readyCart()
      await confirm(razorpayNow().pay((await tapPay(cart)).order_id).id)
      const [order] = await sql<{ id: string }>("select order_id as id from order_ops")
      const { headers } = await adminHeaders(getContainer())
      const input = { order_id: order?.id, no_notification: true }
      const ran = await send("POST /admin/workflows-executions/cancel-order/run", headers, {
        input,
      })
      await wait(1500)
      const [now] = await sql(
        `select o.status as medusa, s.status as ours from "order" o join order_ops s on s.order_id = o.id`,
      )
      const { promised } = await stockOf(getContainer(), shop().variantId)
      expect({ status: ran.status, ...(now as object), promised }).toEqual({
        status: 404,
        medusa: "pending",
        ours: "paid",
        promised: 1,
      })
    })

    it("MAJOR 7, rule 10: the log has no name and no address when an order can't be saved", async () => {
      const logger = getContainer().resolve<Logger>(ContainerRegistrationKeys.LOGGER)
      const written = jest.spyOn(logger, "error")
      const cart = await readyCart()
      await sql(
        `create function stop_it() returns trigger language plpgsql as $$ begin raise exception 'test: crash'; end $$`,
      )
      await sql(
        `create trigger stop_it before insert on order_address for each row execute function stop_it()`,
      )
      expect((await startPaying(cart, {}, "cod")).status).toBe(200)
      const log = written.mock.calls.map((line) => String(line[0])).join("\n")
      expect(log).toContain("could not be finished")
      expect(log).not.toContain(MARKER)
      expect(log).not.toContain("Test Road")
    })

    it("MINOR: the minute job never gives back the pieces of a payment that is accepted", async () => {
      const container = getContainer()
      const cart = await readyCart()
      const { order_id } = await tapPay(cart)
      await sql("update checkout_hold set expires_at = now() - interval '1 second'")
      const hold = await holdOfCart(sqlFrom(container), cart)
      const [attempt] = await sql<{ id: string }>("select id from checkout_attempt")
      // Razorpay has just told the job "nobody has paid". Before the job goes on, the webhook saves the payment (step C2)
      const razorpay = razorpayNow()
      razorpay.before = async (call) => {
        if (!call.startsWith("GET /orders/")) return
        razorpay.before = async () => {}
        const payment: FakePayment = {
          id: "pay_FakeRace01",
          order_id,
          amount: 145_000,
          currency: "INR",
          status: "captured",
          method: "upi",
          created_at: Math.floor(Date.now() / 1000),
        }
        await savePayment(sqlFrom(container), payment, {
          attemptId: attempt?.id ?? null,
          holdId: hold?.id ?? null,
          orderId: hold?.orderId ?? null,
          outcome: "accepted",
          source: "webhook",
        })
      }
      await endHold(container, hold as NonNullable<typeof hold>)
      expect((await stockOf(container, shop().variantId)).promised).toBe(1)
    })

    describe("MAJOR 3: when a payment was started, not when we hear of it", () => {
      const daysAgo = (days: number) => Math.floor(Date.now() / 1000) - days * 86_400
      /** Pay was tapped so many days ago. The job of every minute has closed the order, or it hasn't run */
      async function oldPay(days: number, closed: boolean) {
        const cart = await readyCart()
        const { order_id } = await tapPay(cart)
        await sql(
          `update checkout_hold set expires_at = now() - interval '${days} days' + interval '15 minutes', check_at = null`,
        )
        if (closed) {
          await expireHolds(getContainer())
          await closeUnpaidOrders(getContainer())
        }
        return { cart, order_id }
      }
      const statusOf = async (cart: string) =>
        (await send(`GET /store/carts/${cart}/payment-status`)).data.payment.state

      it("on time, but it reaches us two days later: the customer gets the order", async () => {
        const { cart, order_id } = await oldPay(2, true)
        const payment = razorpayNow().pay(order_id, { created_at: daysAgo(2) + 600 })
        expect(await confirm(payment.id)).toBe("confirmed")
        expect(await statusOf(cart)).toBe("confirmed")
      })

      for (const closed of [true, false]) {
        it(`started too late (${closed ? "the order is closed" : "the job that closes orders is behind"}): money back, told once, pieces free`, async () => {
          const container = getContainer()
          const { cart, order_id } = await oldPay(2, closed)
          const payment = razorpayNow().pay(order_id)
          expect(await confirm(payment.id)).toBe("too_late")
          expect(await confirm(payment.id)).toBe("too_late")
          await expireHolds(container)
          await closeUnpaidOrders(container)
          await finishUnfinished(container)
          expect(await statusOf(cart)).toBe("money_back")
          expect(
            await sql(
              "select reason, payment_id, amount_paise::int as amount, status from refund_request",
            ),
          ).toEqual([
            {
              reason: "paid_too_late",
              payment_id: payment.id,
              amount: payment.amount,
              status: "requested",
            },
          ])
          expect(await sql("select type from checkout_exception")).toEqual([
            { type: "paid_too_late" },
          ])
          expect(await sql("select status from checkout_hold")).toEqual([{ status: "closed" }])
          expect(await sql("select status from order_ops")).toEqual([{ status: "closed" }])
          expect((await stockOf(container, shop().variantId)).promised).toBe(0)
          expect(
            await sql("select channel from message_log where template = 'payment_returned'"),
          ).toHaveLength(2)
          // The customer can buy the pieces with the same cart, at today's price
          expect((await startPaying(cart)).status).toBe(200)
        })
      }
    })

    it("MAJOR 5: cash orders of one phone wait for their confirmation, 3 at most; confirmed or cancelled ones don't count", async () => {
      await setStock(getContainer(), shop().variantId, 20)
      const phone = newPhone()
      const cash = async (cart: string) => {
        const { status, data } = await startPaying(cart, {}, "cod")
        return status === 200 ? (data.payment.order.id as string) : `${status} ${data.type}`
      }
      const first: string[] = []
      for (let i = 0; i < 3; i++) first.push(await cash(await readyCart(1, phone)))
      expect(first.every((id) => id.startsWith("order_"))).toBe(true)
      const next = await readyCart(1, phone)
      expect(await cash(next)).toBe("429 too_many_cash_orders")
      // Not around the limit either: first online, then cash with the same pieces
      expect((await startPaying(next)).status).toBe(200)
      expect(await cash(next)).toBe("429 too_many_cash_orders")
      // Somebody else isn't concerned
      expect(await cash(await readyCart())).toMatch(/^order_/)
      const by = { type: "customer" } as const
      await confirmCashOrder(getContainer(), first[0] as string, { actor: by, reason: "Button" })
      expect(await cash(next)).toMatch(/^order_/)
      expect(await cash(await readyCart(1, phone))).toBe("429 too_many_cash_orders")
      await cancelOrder(getContainer(), first[1] as string, { actor: by, code: "by_customer" })
      expect(await cash(await readyCart(1, phone))).toMatch(/^order_/)
    })

    it("MAJOR 5: eight cash orders of one phone in the same second: still 3", async () => {
      await setStock(getContainer(), shop().variantId, 8)
      const phone = newPhone()
      const carts: string[] = []
      for (let i = 0; i < 8; i++) carts.push(await readyCart(1, phone))
      const { fulfilled } = await runConcurrently(8, ({ index }) =>
        startPaying(carts[index] as string, {}, "cod"),
      )
      expect(fulfilled.filter(({ status }) => status === 200)).toHaveLength(3)
      expect((await stockOf(getContainer(), shop().variantId)).promised).toBe(3)
    })

    it("MAJOR 5: new phone numbers don't help for long: 20 waiting cash orders of one connection at most", async () => {
      await setStock(getContainer(), shop().variantId, 50)
      const home = { [IP_HEADER]: newIp() }
      const carts: string[] = []
      for (let i = 0; i <= MAX_CASH_PER_NETWORK; i++) carts.push(await readyCart())
      const last = carts.pop() as string
      const { fulfilled } = await runConcurrently(
        carts.length,
        ({ index }) => startPaying(carts[index] as string, {}, "cod"),
        { timeoutMs: 60_000 },
      )
      expect(fulfilled.map(({ status }) => status)).toEqual(carts.map(() => 200))
      // All from one connection, over some hours: more than 20 in a minute are stopped before anyway
      await sql("update checkout_hold set network_hash = ?", [networkHash(home[IP_HEADER])])
      expect((await startPaying(last, home, "cod")).data.type).toBe("too_many_cash_orders")
      // From somewhere else, or paid online, it works
      expect((await startPaying(last, home)).status).toBe(200)
    })

    it("MINOR 11: only whole pieces, on every way into the cart; a line of 0 pieces from before does no harm", async () => {
      const cart = await readyCart(2)
      const line = (await send(`GET /store/carts/${cart}`)).data.cart.items[0].id
      const variant_id = shop().variantId
      for (const quantity of [0.01, 1.5, -1, 10_001, 1e15]) {
        const answers = [
          await send(`POST /store/carts/${cart}/line-items`, {}, { variant_id, quantity }),
          await send(`POST /store/carts/${cart}/line-items/${line}`, {}, { quantity }),
          await send("POST /store/carts", {}, { items: [{ variant_id, quantity }] }),
        ]
        expect(answers.map(({ status }) => status)).toEqual([400, 400, 400])
      }
      expect((await totalsOf(cart)).lines[0].quantity).toBe(2)
      await sql("update cart_line_item set quantity = 0")
      const { status, data } = await send(`GET /store/carts/${cart}/totals?payment=online`)
      expect([status, data.totals?.lines, data.totals?.can_pay]).toEqual([200, [], false])
    })

    it("MINOR 12: a phone number that is corrected before the second tap is the one that the order checks count", async () => {
      const cart = await readyCart()
      await tapPay(cart)
      const right = newPhone()
      const changed = { shipping_address: address(right) }
      expect((await send(`POST /store/carts/${cart}`, {}, changed)).status).toBe(200)
      await tapPay(cart)
      expect(await sql("select phone_hash from order_signal")).toEqual([
        { phone_hash: phoneHash(right) },
      ])
    })

    it("MINOR 13: three open payments with somebody else's phone and email don't keep that person from paying", async () => {
      await setStock(getContainer(), shop().variantId, 20)
      const phone = newPhone()
      const email = newEmail()
      const items: [string, number][] = [[shop().variantId, 1]]
      const cartOf = (who: { email?: string; customer_id?: string }) =>
        payableCart(getContainer(), shop(), items, address(phone), who)
      const stranger = { [IP_HEADER]: newIp() }
      const seen: number[] = []
      for (let i = 0; i < 4; i++) {
        seen.push((await startPaying(await cartOf({ email }), stranger)).status)
      }
      expect(seen).toEqual([200, 200, 200, 429])
      expect((await startPaying(await cartOf({ email }))).status).toBe(200)
      // An account is one person on every connection: nobody else can pay with its cart
      const { id, headers } = await logIn()
      const own: number[] = []
      for (let i = 0; i < 4; i++) {
        const cart = await cartOf({ customer_id: id })
        own.push((await startPaying(cart, { ...headers, [IP_HEADER]: newIp() })).status)
      }
      expect(own).toEqual([200, 200, 200, 429])
    })

    it("MINOR 14, T42: the counter never sells a promised piece, also when the lock in Redis is lost", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 1)
      const { item, location } = await stockOf(container, shop().variantId)
      const [piece] = await findByCode(sqlFrom(container), "SJ-NS-0901")
      jest
        .spyOn(container.resolve(Modules.LOCKING), "execute")
        .mockImplementation(((_keys: unknown, job: () => Promise<unknown>) => job()) as never)
      let sale: Promise<unknown> = Promise.resolve()
      // The website has just reserved the piece, but its transaction isn't finished when the counter looks
      await inTransaction(container, async (tx) => {
        await tx(
          `insert into reservation_item (id, line_item_id, inventory_item_id, location_id, quantity, raw_quantity)
           values ('resitem_test', 'ordli_test', ?, ?, 1, '{"value": "1", "precision": 20}')`,
          [item, location],
        )
        sale = sellAtCounter(container, {
          piece: piece as NonNullable<typeof piece>,
          quantity: 1,
          key: "test-key-1",
          by: "user_test",
        })
        await wait(400)
      })
      const answer = await sale
      expect((await stockOf(container, shop().variantId)).stocked).toBe(1)
      expect(await sql("select 1 from counter_sale")).toEqual([])
      expect(answer).toMatchObject({ sold: false, left: 0 })
    })
  },
})
