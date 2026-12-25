/// <reference types="jest" />
/** Cash on delivery, and cancelling before an order is packed (Task 6.8; Flow C, OP-04, OP-05, CO-07, T14, T20, T41, N15; docs/adr/0030). */
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { expireHolds } from "../../src/checkout/expire-holds"
import { finishUnfinished } from "../../src/checkout/unfinished"
import { inTransaction } from "../../src/lib/db"
import { cancelOrder, confirmCashOrder, finishCancellations } from "../../src/orders/cancel"
import { chaseCashOrders } from "../../src/orders/cod-calls"
import { MoveRefused, OrderOpsService } from "../../src/orders/order-ops"
import { TEMPLATES } from "../../src/messaging/templates"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { saveSetting, SETTINGS } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { moveTo, payFor } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { adminHeaders } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, alerts, logIn } = shopVisitors(api, getContainer)

    async function readyCart(
      quantity = 1,
      phone = newPhone(),
      who: { email?: string; customer_id?: string } = { email: newEmail() },
    ) {
      const pieces: [string, number][] = [[shop().variantId, quantity]]
      return payableCart(getContainer(), shop(), pieces, address(phone), who)
    }
    /** Taps "Place order" */
    async function order(
      cart: string,
      headers: Headers = {},
    ): Promise<{ id: string; number: string }> {
      const { status, data } = await startPaying(cart, headers, "cod")
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.order
    }
    const ops = async (id: string) =>
      (
        await sql<{ status: string; medusa: string }>(
          `select s.status, o.status as medusa from order_ops s join "order" o on o.id = s.order_id where s.order_id = ?`,
          [id],
        )
      )[0]
    const promised = async () => (await stockOf(getContainer(), shop().variantId)).promised
    /** What was written to customers. The log keeps no contents, so this looks where a message is checked before it is queued */
    let cancelledText: jest.SpyInstance
    let placedText: jest.SpyInstance
    beforeEach(() => {
      cancelledText = jest.spyOn(TEMPLATES.order_cancelled.params, "safeParse")
      placedText = jest.spyOn(TEMPLATES.cod_placed.params, "safeParse")
    })
    const said = (spy: jest.SpyInstance) => spy.mock.calls.map(([params]) => params)
    const emails = async (template: string) =>
      (await sql("select 1 from message_log where template = ? and channel = 'email'", [template]))
        .length
    const count = async (table: string) =>
      Number((await sql<{ n: string }>(`select count(*) as n from ${table}`))[0]?.n)
    const set = (group: "cod" | "switches" | "order_checks", change: object) =>
      saveSetting(
        getContainer(),
        group,
        { ...SETTINGS[group].parse({}), ...change } as never,
        "test",
      )
    const byCustomer = { actor: { type: "customer" }, reason: "Button" } as const

    it("one tap makes the order: pieces kept, fee in the total, message sent, nothing at Razorpay", async () => {
      const cart = await readyCart(2)
      const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=cod`)).data
      const { data } = await startPaying(cart, {}, "cod")
      const { id, number } = data.payment.order
      expect(data.payment).toMatchObject({ method: "cod", razorpay: null })
      expect(number).toMatch(/^SJ\d+$/)
      expect(await ops(id)).toEqual({ status: "cod_placed", medusa: "pending" })
      expect(await promised()).toBe(2)
      expect(razorpayNow().calls).toEqual([])

      const state = await send(`GET /store/carts/${cart}/payment-status`)
      expect(state.data.payment).toMatchObject({ state: "confirmed", order: { id, number } })
      const pass = (await send(`POST /store/carts/${cart}/order-access`)).data
      const guest = { "x-order-token": pass.token as string }
      const { summary } = (await send(`GET /store/orders/${id}/summary`, guest)).data
      expect(summary).toMatchObject({
        status: "placed",
        can_cancel: true,
        payment_method: "cod",
        cod_fee_paise: 49_00,
        prepaid_saving_paise: 0,
        grand_total_paise: totals.grand_total_paise,
      })
      // Medusa's order adds up to the same
      const medusa = await getContainer()
        .resolve(Modules.ORDER)
        .retrieveOrder(id, { select: ["id", "total"] })
      expect(Number(medusa.total) * 100).toBe(totals.grand_total_paise)
      expect(await emails("cod_placed")).toBe(1)
      const amount_paise = totals.grand_total_paise
      expect(said(placedText)).toContainEqual(expect.objectContaining({ number, amount_paise }))
      // The money comes with the parcel, and the invoice number when it is packed (Task 8.1)
      expect([await count("money_ledger"), await count("invoice_number")]).toEqual([0, 0])
    })

    it("N15: tapped five times at once, and once more later: one order", async () => {
      const cart = await readyCart()
      const { fulfilled, rejected } = await runConcurrently(5, () => order(cart))
      expect(rejected).toEqual([])
      const again = await order(cart)
      expect(new Set([...fulfilled, again].map(({ id }) => id)).size).toBe(1)
      expect([await count("order_ops"), await promised()]).toEqual([1, 1])
      // Nor can it be paid online on top
      expect((await startPaying(cart)).data.type).toBe("already_paid")
      expect(await emails("cod_placed")).toBe(1)
    })

    it("CO-07: the rules are checked again at the tap, whatever the page has shown before", async () => {
      const cart = await readyCart()
      const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=cod`)).data
      await set("cod", { cod_max_order_paise: 1_00 })
      const seen = { "x-total-version": totals.version }
      const refused = await send(`POST /store/carts/${cart}/pay`, seen, { method: "cod" })
      expect([refused.status, refused.data.type]).toEqual([409, "cannot_pay"])
      expect(refused.data.message).toMatch(/^Cash on delivery is available up to/)
      await set("cod", {})
      await set("switches", { cod_enabled: false })
      expect((await startPaying(cart, {}, "cod")).status).toBe(409)
      expect([await count("order_ops"), await promised()]).toEqual([0, 0])
    })

    it("T41: online payment is switched off, cash goes on, and paying online comes back with the switch", async () => {
      await set("switches", { online_payment_enabled: false })
      expect((await startPaying(await readyCart())).data.type).toBe("online_payment_off")
      const { id } = await order(await readyCart())
      expect((await ops(id))?.status).toBe("cod_placed")
      await set("switches", {})
      expect((await startPaying(await readyCart())).status).toBe(200)
    })

    it("a coupon only for online payment is taken off first, and the customer sees the new total", async () => {
      const form = {
        code: "ONLINE10",
        title: "Ten percent",
        offer: { kind: "percent", value_bp: 1_000 },
        online_only: true,
      }
      await createCoupon(getContainer(), newCouponSchema.parse(form), "test")
      const cart = await readyCart()
      expect(
        (await send(`POST /store/carts/${cart}/coupon`, {}, { code: "ONLINE10" })).status,
      ).toBe(200)
      const first = await startPaying(cart, {}, "cod")
      expect([first.status, first.data.type]).toEqual([409, "coupon_problem"])
      const { id } = await order(cart)
      const [saved] = await sql<{ total: number; off: number }>(
        `select (a.snapshot->>'grand_total_paise')::float8 as total, (a.snapshot->>'discount_total_paise')::float8 as off
         from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ?`,
        [id],
      )
      const medusa = await getContainer()
        .resolve(Modules.ORDER)
        .retrieveOrder(id, { select: ["id", "total", "discount_total"] })
      expect(saved?.off).toBe(0)
      expect([Number(medusa.total) * 100, Number(medusa.discount_total)]).toEqual([saved?.total, 0])
    })

    it("changed from online to cash: a payment that still comes in goes back, the cash order stays", async () => {
      const cart = await readyCart()
      const razorpay = (await startPaying(cart)).data.payment.razorpay
      const { id } = await order(cart)
      const late = razorpayNow().pay(razorpay.order_id)
      expect(await confirmOrderFromPayment(getContainer(), late.id, "webhook")).toBe("duplicate")
      expect((await ops(id))?.status).toBe("cod_placed")
      expect(await sql("select reason, order_id from refund_request")).toEqual([
        { reason: "duplicate_payment", order_id: id },
      ])
    })

    it("a crash right after the tap: the pieces stay, and the minute job makes the order", async () => {
      const container = getContainer()
      const cart = await readyCart()
      await sql(
        `create function stop_it() returns trigger language plpgsql as $$ begin raise exception 'test: crash'; end $$`,
      )
      await sql(
        `create trigger stop_it before insert on "order" for each row execute function stop_it()`,
      )
      const { status, data } = await startPaying(cart, {}, "cod")
      expect([status, data.payment.order]).toEqual([200, null])
      const state = () => send(`GET /store/carts/${cart}/payment-status`)
      expect((await state()).data.payment.state).toBe("checking")
      await expireHolds(container, { now: new Date(Date.now() + 60 * 60_000) })
      expect(await promised()).toBe(1)
      await sql(`drop trigger stop_it on "order"`)
      await sql("drop function stop_it()")
      await sql("update checkout_hold set updated_at = now() - interval '2 minutes'")
      expect(await finishUnfinished(container)).toBe(1)
      expect((await state()).data.payment.state).toBe("confirmed")
      expect((await order(cart)).number).toMatch(/^SJ/)
      expect(await count("order_ops")).toBe(1)
    })

    it("T14: the customer cancels on the button: pieces free, the reason is there for the staff", async () => {
      const container = getContainer()
      const { id, number } = await order(await readyCart(2))
      const cancel = () =>
        cancelOrder(container, id, {
          actor: { type: "customer" },
          code: "by_customer",
          note: "WhatsApp",
        })
      const { fulfilled } = await runConcurrently(4, cancel)
      expect(fulfilled.filter(Boolean)).toHaveLength(1)
      expect(await ops(id)).toEqual({ status: "cancelled", medusa: "canceled" })
      expect(await promised()).toBe(0)
      expect(await emails("order_cancelled")).toBe(1)
      expect(said(cancelledText)).toContainEqual(
        expect.objectContaining({ number, reason: "by_you", refund_paise: 0 }),
      )
      expect(await count("refund_request")).toBe(0)
      const { headers } = await adminHeaders(container)
      const seen = (await send(`GET /admin/order-ops/${id}`, headers)).data.order
      expect(seen.cancellation).toMatchObject({ code: "by_customer", note: "WhatsApp" })
      expect(seen.history.at(-1)).toMatchObject({
        to_status: "cancelled",
        actor_type: "customer",
        reason: "by_customer: WhatsApp",
      })
      // Too late to confirm now
      await expect(confirmCashOrder(container, id, byCustomer)).rejects.toThrow(MoveRefused)
    })

    it("OP-05: confirmed by the customer or on the phone; an order to check waits for the owner", async () => {
      const container = getContainer()
      const { id } = await order(await readyCart())
      expect(await confirmCashOrder(container, id, byCustomer)).toBe(true)
      expect(await confirmCashOrder(container, id, byCustomer)).toBe(false)
      expect((await ops(id))?.status).toBe("cod_confirmed")

      await set("order_checks", { first_cod_review_paise: 1_00 })
      const second = await order(await readyCart())
      const { headers, userId } = await adminHeaders(container)
      const say = (what: string, body: object) =>
        send(`POST /admin/order-ops/${second.id}/${what}`, headers, body)
      expect((await say("confirm", {})).status).toBe(400)
      const { data } = await say("confirm", { reason: "Customer said yes on the phone" })
      expect(data.order).toMatchObject({ status: "on_hold", review_reasons: ["first_cod"] })
      expect(data.order.history).toMatchObject([
        {},
        { to_status: "cod_placed" },
        { to_status: "cod_confirmed", actor_type: "user", actor_id: userId },
        { to_status: "on_hold", actor_type: "system" },
      ])
      expect(await confirmCashOrder(container, second.id, byCustomer)).toBe(false)
      expect((await say("release", { reason: "Called, all fine" })).data.order.status).toBe(
        "cod_confirmed",
      )
      expect(
        (await say("cancel", { by: "shop", reason: "Piece is damaged" })).data.order,
      ).toMatchObject({
        status: "cancelled",
        cancellation: { code: "by_shop" },
      })
      expect(
        (await send(`POST /admin/order-ops/${id}/cancel`, {}, { by: "shop", reason: "abc" }))
          .status,
      ).toBe(401)

      // An online order has nothing to confirm
      const paid = await payFor(container, await readyCart())
      await expect(confirmCashOrder(container, paid.orderId, byCustomer)).rejects.toThrow(
        MoveRefused,
      )
    })

    it("OP-05: on the call list after 12 hours, cancelled after 24, never once it is confirmed", async () => {
      const container = getContainer()
      const phone = newPhone()
      const [silent, fast] = [
        await order(await readyCart(1, phone)),
        await order(await readyCart()),
      ]
      const { headers } = await adminHeaders(container)
      const later = (hours: number) =>
        chaseCashOrders(container, { now: new Date(Date.now() + hours * 3_600_000) })
      const list = async () => (await send("GET /admin/cod-calls", headers)).data.orders
      expect(await later(11.9)).toEqual({ to_call: 0, cancelled: 0 })
      expect(await list()).toEqual([])
      expect(await later(12.1)).toEqual({ to_call: 2, cancelled: 0 })
      expect(await later(12.2)).toEqual({ to_call: 0, cancelled: 0 })
      expect(alerts()).toHaveBeenCalledTimes(1)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.stringContaining(`${silent.number}, ${fast.number}`),
        }),
      )
      expect(await list()).toMatchObject([
        { number: silent.number, phone },
        { number: fast.number },
      ])
      expect((await send("GET /admin/cod-calls")).status).toBe(401)

      await confirmCashOrder(container, fast.id, byCustomer)
      expect(await later(23.9)).toEqual({ to_call: 0, cancelled: 0 })
      const both = await Promise.all([later(24.1), later(24.1)])
      expect(both[0].cancelled + both[1].cancelled).toBe(1)
      expect((await ops(silent.id))?.status).toBe("cancelled")
      expect((await ops(fast.id))?.status).toBe("cod_confirmed")
      expect(await promised()).toBe(1)
      expect(await emails("order_cancelled")).toBe(1)
      expect(said(cancelledText)).toContainEqual(
        expect.objectContaining({ reason: "not_confirmed" }),
      )
      expect(await list()).toEqual([])
      // Confirmed in the very moment that the timer wants to cancel
      const why = {
        actor: { type: "system" },
        code: "not_confirmed",
        onlyFrom: "cod_placed",
      } as const
      expect(await cancelOrder(container, fast.id, why)).toBe(false)
    })

    it("T20: a customer cancels a paid order: the whole payment is asked back, once, and the piece can be sold", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 1)
      const [me, stranger] = [await logIn(), await logIn()]
      const cart = await readyCart(1, newPhone(), { customer_id: me.id, email: me.email })
      const paid = await payFor(container, cart)
      const cancel = (headers: Headers, body: object = {}) =>
        send(`POST /store/orders/${paid.orderId}/cancel`, headers, body)
      // Rule 7: somebody else's order doesn't exist
      expect((await cancel(stranger.headers)).status).toBe(404)
      expect((await cancel({})).status).toBe(404)
      expect((await cancel(me.headers, { reason: "my own words" })).status).toBe(400)
      expect((await cancel(me.headers, { reason: null, refund: 1 })).status).toBe(400)
      expect((await ops(paid.orderId))?.status).toBe("paid")

      const { data } = await cancel(me.headers, { reason: "changed_mind" })
      expect(data.summary).toMatchObject({ status: "cancelled", can_cancel: false })
      expect((await cancel(me.headers)).data.summary.status).toBe("cancelled")
      const total = data.summary.grand_total_paise
      expect(
        await sql(
          "select reason, payment_id, amount_paise::float8 as paise, status from refund_request",
        ),
      ).toEqual([
        {
          reason: "order_cancelled",
          payment_id: paid.paymentId,
          paise: total,
          status: "requested",
        },
      ])
      expect(await emails("order_cancelled")).toBe(1)
      expect(said(cancelledText)).toContainEqual(
        expect.objectContaining({ reason: "by_you", refund_paise: total }),
      )
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          key: `order:cancel-refund:${paid.orderId}`,
          severity: "critical",
        }),
      )
      expect(await promised()).toBe(0)
      expect((await startPaying(await readyCart())).status).toBe(200)
    })

    it("OP-04: possible until it is packed, from every status before that, and not after", async () => {
      const container = getContainer()
      const me = await logIn()
      const mine = async () => readyCart(1, newPhone(), { customer_id: me.id, email: me.email })
      const answers: Record<string, unknown[]> = {}
      await set("order_checks", { velocity_orders_24h: 100 })
      const paidSteps = [[], ["on_hold"], ["packed"], ["packed", "shipped"]] as const
      for (const steps of paidSteps) {
        const { orderId } = await payFor(container, await mine())
        await moveTo(container, orderId, steps)
        const { summary } = (await send(`GET /store/orders/${orderId}/summary`, me.headers)).data
        const { status, data } = await send(`POST /store/orders/${orderId}/cancel`, me.headers, {})
        answers[steps.at(-1) ?? "paid"] = [
          summary.can_cancel,
          status,
          data.type ?? data.summary.status,
        ]
      }
      expect(answers).toEqual({
        paid: [true, 200, "cancelled"],
        on_hold: [true, 200, "cancelled"],
        packed: [false, 409, "too_late"],
        shipped: [false, 409, "too_late"],
      })
      expect(await promised()).toBe(2)
    })

    it("a crash while cancelling: the minute job frees the pieces and tells the customer, once", async () => {
      const container = getContainer()
      const { id } = await order(await readyCart())
      jest
        .spyOn(container.resolve(Modules.INVENTORY), "deleteReservationItemsByLineItem")
        .mockRejectedValueOnce(new Error("test: crash"))
      expect(
        await cancelOrder(container, id, { actor: { type: "customer" }, code: "by_customer" }),
      ).toBe(true)
      expect([await promised(), await emails("order_cancelled")]).toEqual([1, 0])
      expect(await finishCancellations(container)).toBe(0)
      await sql("alter table order_cancellation disable trigger user")
      await sql("update order_cancellation set created_at = now() - interval '2 minutes'")
      await sql("alter table order_cancellation enable trigger user")
      expect(await finishCancellations(container)).toBe(1)
      expect(await finishCancellations(container)).toBe(0)
      expect([await promised(), await emails("order_cancelled")]).toEqual([0, 1])
      expect((await ops(id))?.medusa).toBe("canceled")
    })

    it("Flow C: two refused parcels, and this phone number pays online from now on; one taken parcel counts as known", async () => {
      const container = getContainer()
      const phone = newPhone()
      const goOn = async (last: "rto" | "delivered") => {
        const { id } = await order(await readyCart(1, phone))
        await confirmCashOrder(container, id, byCustomer)
        const way =
          last === "rto" ? (["rto"] as const) : (["out_for_delivery", "delivered"] as const)
        await moveTo(container, id, ["packed", "shipped", ...way])
        return id
      }
      await set("order_checks", { first_cod_review_paise: 1_00, velocity_orders_24h: 100 })
      const reasons = async () => {
        const { id } = await order(await readyCart(1, phone))
        await cancelOrder(container, id, { actor: { type: "customer" }, code: "by_customer" })
        return (
          await sql<{ r: string[] }>(
            "select review_reasons as r from order_ops where order_id = ?",
            [id],
          )
        )[0]?.r
      }
      // Placed isn't taken yet
      expect(await reasons()).toContain("first_cod")
      await set("order_checks", { velocity_orders_24h: 100 })
      await goOn("delivered")
      await set("order_checks", { first_cod_review_paise: 1_00, velocity_orders_24h: 100 })
      expect(await reasons()).not.toContain("first_cod")

      const refused = await goOn("rto")
      expect(await count("cod_refusal")).toBe(1)
      await inTransaction(container, (db) =>
        OrderOpsService.transition(db, refused, "rto", { actor: { type: "system" } }),
      )
      expect(await count("cod_refusal")).toBe(1)
      await goOn("rto")
      const answer = await startPaying(await readyCart(1, phone), {}, "cod")
      expect([answer.status, answer.data.message]).toEqual([
        409,
        "Cash on delivery isn't available for this order. Please pay online.",
      ])
    })

    it("the database keeps the reason of a cancellation, and has none for an order that isn't cancelled", async () => {
      const { id } = await order(await readyCart())
      await expect(
        sql("insert into order_cancellation (id, order_id, code) values ('x', ?, 'by_shop')", [id]),
      ).rejects.toThrow("the order is not cancelled")
      await cancelOrder(getContainer(), id, { actor: { type: "customer" }, code: "by_customer" })
      for (const change of [
        "update order_cancellation set code = 'by_shop'",
        "delete from order_cancellation",
      ]) {
        await expect(sql(change)).rejects.toThrow(/can not be (changed|deleted)/)
      }
    })
  },
})
