/// <reference types="jest" />
/**
 * Independent review of Phase 6 (Prompt Book C.5, docs/reviews/phase-6-review.md). Each test shows a defect that is still in the code; its
 * name says what should be true. `it.failing` = "known to fail": the day the code is corrected, the test turns red until the word
 * `.failing` is taken away. Then it guards the correction.
 */
import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { closeUnpaidOrders, endHold, expireHolds } from "../../src/checkout/expire-holds"
import { savePayment } from "../../src/checkout/gateway-payments"
import { holdOfCart } from "../../src/checkout/holds"
import { finishUnfinished } from "../../src/checkout/unfinished"
import { sqlFrom } from "../../src/lib/db"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { razorpayNow, type FakePayment } from "../helpers/razorpay"
import { adminHeaders, createSale, endSale } from "../helpers/shop"
import { withSlowDiscounts } from "../helpers/slow-discounts"
import { MARKER, shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop } = shopVisitors(api, getContainer)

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

    it.failing(
      "BLOCKER 1, T33: nobody pays less by changing the quantity at the same moment as tapping Pay",
      async () => {
        await setStock(getContainer(), shop().variantId, 50)
        await coupon("TEN", 1000)
        const cart = await readyCart(1)
        await use(cart, "TEN")
        const honest = (await totalsOf(cart)).grand_total_paise as number
        const line = (await send(`GET /store/carts/${cart}`)).data.cart.items[0].id
        const setTo = (quantity: number) =>
          send(`POST /store/carts/${cart}/line-items/${line}`, {}, { quantity })
        /** From 10 pieces to 1. Medusa saves the quantity first and the new discount a moment later */
        async function whileChanging<T>(
          look: () => Promise<T | undefined>,
        ): Promise<T | undefined> {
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
        // Today: one necklace of ₹1,500 is sold for the delivery fee, ₹79
        const cheap = (await paidOrders()).filter(({ amount }) => amount < honest)
        expect({ honest, cheap }).toEqual({ honest, cheap: [] })
      },
    )

    it.failing(
      "BLOCKER 1, T35: the discount of one coupon is never paid under the name of another one",
      async () => {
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
      },
    )

    it.failing(
      "CRITICAL 2, T35: once per customer stays once, also when the coupon is taken off a cart whose payment is open",
      async () => {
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
      },
    )

    it.failing(
      "MAJOR 3, decision 9: a payment that is started two days after the order was closed makes no order at the old price",
      async () => {
        const container = getContainer()
        const prices = [{ variant_id: shop().variantId, amount: 500 }]
        const sale = await createSale(container, prices, {
          starts_at: new Date(Date.now() - 60_000),
        })
        const cart = await readyCart()
        const { order_id, amount_paise } = await tapPay(cart)
        await expireHolds(container, later(16))
        await sql(
          "update checkout_hold set expires_at = now() - interval '2 days', check_at = null",
        )
        expect(await closeUnpaidOrders(container)).toBe(1)
        await endSale(container, sale, new Date(Date.now() - 1000))
        expect((await totalsOf(cart)).grand_total_paise).toBeGreaterThan(amount_paise)
        // Razorpay's order has no end: whoever has kept its id opens the window again and pays
        await confirm(razorpayNow().pay(order_id).id)
        expect(await paidOrders()).toEqual([])
      },
    )

    for (const method of ["cod", "online"] as const) {
      it.failing(
        `MAJOR 4: late money arrived and the process stopped halfway: the customer isn't asked to pay again (${method})`,
        async () => {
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
          expect(await sql("select outcome from gateway_payment")).toEqual([
            { outcome: "accepted" },
          ])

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
        },
      )
    }

    it.failing(
      "MAJOR 5: one guest without any proof can't take all pieces with cash orders",
      async () => {
        await setStock(getContainer(), shop().variantId, 8)
        const phone = newPhone()
        const answers: number[] = []
        for (let i = 0; i < 8; i++) {
          answers.push((await startPaying(await readyCart(1, phone), {}, "cod")).status)
        }
        const { stocked, promised } = await stockOf(getContainer(), shop().variantId)
        expect(answers).toContain(429)
        expect(stocked - promised).toBeGreaterThan(0)
      },
    )

    it.failing(
      "MAJOR 6, N13: staff can't cancel a paid order or free its pieces past our own status",
      async () => {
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
      },
    )

    it.failing(
      "MAJOR 7, rule 10: the log has no name and no address when an order can't be saved",
      async () => {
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
      },
    )

    it.failing(
      "MINOR: the minute job never gives back the pieces of a payment that is accepted",
      async () => {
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
      },
    )
  },
})
