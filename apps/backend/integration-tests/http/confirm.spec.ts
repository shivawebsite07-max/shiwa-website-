/// <reference types="jest" />
/** From a payment to exactly one order (Task 6.5; PRD §9, §10; T09, T11, T29, T31, T33; docs/adr/0024 and 0028). */
import { createHmac } from "node:crypto"

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { closeUnpaidOrders, expireHolds } from "../../src/checkout/expire-holds"
import type { Source } from "../../src/checkout/gateway-payments"
import { payLink, remindToPay } from "../../src/checkout/pay-reminder"
import { finishUnfinished } from "../../src/checkout/unfinished"
import { saveSetting, SETTINGS } from "../../src/settings"
import docsCaptured from "../../tests/fixtures/razorpay/event-payment-captured.docs.json"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { moveTo } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { adminHeaders, eventually, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { MARKER, shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, alerts, logIn } = shopVisitors(api, getContainer)

    async function readyCart(quantity = 1, phone = newPhone(), email = newEmail()) {
      const cart = await payableCart(
        getContainer(),
        shop(),
        [[shop().variantId, quantity]],
        address(phone),
        { email },
      )
      return { cart, email, phone }
    }
    async function tapPay(cart: string, headers = {}) {
      const { status, data } = await startPaying(cart, headers)
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.razorpay as { order_id: string; amount_paise: number }
    }
    const confirm = (id: string, source: Source = "webhook") =>
      confirmOrderFromPayment(getContainer(), id, source)
    const count = async (table: string, where = "true") =>
      Number((await sql<{ n: string }>(`select count(*) as n from ${table} where ${where}`))[0]?.n)
    /** Everything there may be only once */
    const once = async () => ({
      orders: await count(`"order"`, "deleted_at is null"),
      shown: await count(`"order"`, "deleted_at is null and not is_draft_order"),
      paid: await count("order_ops", "status in ('paid', 'on_hold')"),
      ledger: await count("money_ledger"),
      invoices: await count("invoice_number"),
      captures: await count("capture"),
      transactions: await count("order_transaction"),
      emails: await count("message_log", "template = 'order_confirmed' and channel = 'email'"),
      whatsapps: await count(
        "message_log",
        "template = 'order_confirmed' and channel = 'whatsapp'",
      ),
    })
    const ONE = {
      orders: 1,
      shown: 1,
      paid: 1,
      ledger: 1,
      invoices: 1,
      captures: 1,
      transactions: 1,
      emails: 1,
      whatsapps: 1,
    }

    it("T11: only the webhook comes, the browser never does: one order with everything that belongs to it", async () => {
      const { cart } = await readyCart(2)
      const before = await stockOf(getContainer(), shop().variantId)
      const { order_id, amount_paise } = await tapPay(cart)
      const payment = razorpayNow().pay(order_id)
      expect(await confirm(payment.id)).toBe("confirmed")
      expect(await once()).toEqual(ONE)

      const [order] = await sql<Record<string, unknown>>(
        `select o.id, o.status, s.totals->>'current_order_total' as total, s.totals->>'paid_total' as paid,
           p.status as ops, p.placed_at is not null as placed, p.review_reasons as review, l.type, l.amount_paise::int as amount,
           l.reference, i.series, i.number::int
         from "order" o join order_summary s on s.order_id = o.id join order_ops p on p.order_id = o.id
         join money_ledger l on l.order_id = o.id join invoice_number i on i.order_id = o.id`,
      )
      expect(order).toMatchObject({
        status: "pending",
        ops: "paid",
        placed: true,
        review: [],
        type: "payment_captured",
        amount: amount_paise,
        reference: payment.id,
        number: 1,
      })
      expect(Math.round(Number(order?.total) * 100)).toBe(amount_paise)
      expect(Math.round(Number(order?.paid) * 100)).toBe(amount_paise)
      expect(await sql("select type from checkout_exception")).toEqual([])
      // Still two pieces promised, now to the order, and nothing left of the hold
      const after = await stockOf(getContainer(), shop().variantId)
      expect([after.stocked, after.promised, after.counter]).toEqual([before.stocked, 2, 2])
      const { data } = await send(`GET /store/carts/${cart}/payment-status`)
      expect(data.payment).toEqual({
        state: "confirmed",
        order: { id: order?.id, number: expect.stringMatching(/^SJ\d+$/) },
        next_cart_id: null,
      })
    })

    it("T09, T31: webhook, browser and check bring the same payment at the same moment: one order", async () => {
      const { cart } = await readyCart()
      const { order_id } = await tapPay(cart)
      const payment = razorpayNow().pay(order_id)
      const back = razorpayNow().callback(payment)
      const { fulfilled } = await runConcurrently(6, ({ index }) =>
        index % 3 === 0
          ? send(`POST /store/carts/${cart}/payment-callback`, {}, back).then(({ data }) =>
              String(data.payment.state),
            )
          : confirm(payment.id, index % 3 === 1 ? "webhook" : "reconciliation"),
      )
      expect(new Set(fulfilled)).toEqual(new Set(["confirmed"]))
      expect(await once()).toEqual(ONE)
      // And as often as you like afterwards
      expect(await confirm(payment.id)).toBe("confirmed")
      expect(
        (await send(`POST /store/carts/${cart}/payment-callback`, {}, back)).data.payment.state,
      ).toBe("confirmed")
      expect(await finishUnfinished(getContainer())).toBe(0)
      expect(await once()).toEqual(ONE)
      const again = await startPaying(cart)
      expect([again.status, again.data.type]).toEqual([409, "already_paid"])
    })

    it("T29: Razorpay sends the same event three times: one order, one ledger row, one message", async () => {
      const secret = "fakeFakeFakeFakeWebhook12"
      process.env.RAZORPAY_WEBHOOK_SECRET = secret
      try {
        const { cart } = await readyCart()
        const { order_id, amount_paise } = await tapPay(cart)
        const payment = razorpayNow().pay(order_id)
        const message = structuredClone(docsCaptured)
        Object.assign(message.payload.payment.entity, {
          id: payment.id,
          order_id,
          amount: amount_paise,
        })
        const body = JSON.stringify(message)
        const deliver = () =>
          api.post("/hooks/razorpay", body, {
            headers: {
              "content-type": "application/json",
              "x-razorpay-event-id": "FakeEventThrice",
              "x-razorpay-signature": createHmac("sha256", secret).update(body).digest("hex"),
            },
            transformRequest: [(data: string) => data],
          })
        await deliver()
        await Promise.all([deliver(), deliver()])
        await eventually(async () =>
          expect(await sql("select status, result from payment_event")).toEqual([
            { status: "done", result: "confirmed" },
          ]),
        )
        expect(await once()).toEqual(ONE)
      } finally {
        delete process.env.RAZORPAY_WEBHOOK_SECRET
      }
    })

    it("T31, N7: it stops at any step, before or after the work: the next try goes on, and nothing is there twice", async () => {
      await setStock(getContainer(), shop().variantId, 100)
      const steps = [
        [Modules.ORDER, "createOrders"],
        [Modules.ORDER, "retrieveOrder"],
        [Modules.PAYMENT, "authorizePaymentSession"],
        [Modules.ORDER, "addOrderTransactions"],
        [ContainerRegistrationKeys.LINK, "create"],
        [Modules.ORDER, "updateOrders"],
        [Modules.EVENT_BUS, "emit"],
        [Modules.CART, "updateCarts"],
      ] as const
      let done = 0
      for (const [name, method] of steps) {
        for (const when of ["before", "after"]) {
          const { cart } = await readyCart()
          const { order_id } = await tapPay(cart)
          const payment = razorpayNow().pay(order_id)
          const service = getContainer().resolve(name) as unknown as Record<
            string,
            (...args: unknown[]) => Promise<unknown>
          >
          const real = service[method]?.bind(service) as (...args: unknown[]) => Promise<unknown>
          const spy = jest.spyOn(service, method).mockImplementationOnce(async (...args) => {
            if (when === "after") await real(...args)
            throw new Error("The power went out")
          })
          await expect(confirm(payment.id)).rejects.toThrow("The power went out")
          spy.mockRestore()
          const shown = (await send(`GET /store/carts/${cart}/payment-status`)).data.payment.state
          expect([method, ["checking", "confirmed"].includes(shown)]).toEqual([method, true])
          done += 1
          if (when === "before") expect(await confirm(payment.id)).toBe("confirmed")
          else {
            // Nobody comes back: the job of every minute finishes it
            await sql(
              "update checkout_hold set updated_at = now() - interval '2 minutes', check_at = null where announced_at is null",
            )
            expect([method, await finishUnfinished(getContainer())]).toEqual([method, 1])
          }
          const all = Object.fromEntries(Object.entries(ONE).map(([key, n]) => [key, n * done]))
          expect([method, when, await once()]).toEqual([method, when, all])
        }
      }
      expect(await sql("select type from checkout_exception")).toEqual([])
    })

    it("invoice numbers have no gaps, also with many orders at once and one that fails", async () => {
      await setStock(getContainer(), shop().variantId, 100)
      const payments: string[] = []
      for (let i = 0; i < 6; i++) {
        const { cart } = await readyCart()
        payments.push(razorpayNow().pay((await tapPay(cart)).order_id).id)
      }
      const [broken = "", ...rest] = payments
      // The very last step of the transaction: the number was taken, and then it fails
      await sql(`create function test_break() returns trigger language plpgsql as $$
        begin if exists (select 1 from gateway_payment where payment_id = '${broken}' and order_id = new.order_id) then raise exception 'broken'; end if;
        return new; end $$`)
      await sql(
        "create constraint trigger test_break after insert on invoice_number deferrable initially deferred for each row execute function test_break()",
      )
      await expect(confirm(broken)).rejects.toThrow("broken")
      expect(await count("invoice_number")).toBe(0)
      const { fulfilled } = await runConcurrently(rest.length, ({ index }) =>
        confirm(rest[index] as string),
      )
      expect(fulfilled).toEqual(rest.map(() => "confirmed"))
      await sql("drop trigger test_break on invoice_number")
      expect(await confirm(broken)).toBe("confirmed")
      const numbers = await sql<{ number: number }>(
        "select number::int from invoice_number order by number",
      )
      expect(numbers.map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6])
    })

    it("T33: a payment with another amount or currency makes no order, and the owner hears of it", async () => {
      const { cart } = await readyCart()
      const { order_id } = await tapPay(cart)
      for (const change of [{ amount: 100 }, { currency: "USD" }]) {
        const payment = razorpayNow().pay(order_id, change)
        expect(await confirm(payment.id)).toBe("mismatch")
        expect(await confirm(payment.id)).toBe("mismatch")
        expect(alerts()).toHaveBeenCalledWith(
          expect.objectContaining({
            severity: "critical",
            key: `payment:mismatch:${payment.id}`,
          }),
        )
        const back = razorpayNow().callback(payment)
        const seen = await send(`POST /store/carts/${cart}/payment-callback`, {}, back)
        expect(seen.data.payment.state).toBe("open")
      }
      // The money has arrived, whatever it was for (Task 7.1). Dollars can't be added up with rupees
      expect(await once()).toMatchObject({ orders: 0, ledger: 1, invoices: 0, emails: 0 })
      expect(await sql("select type, state from checkout_exception")).toEqual([
        { type: "payment_mismatch", state: "open" },
        { type: "payment_mismatch", state: "open" },
      ])
      // The right payment still works
      expect(await confirm(razorpayNow().pay(order_id).id)).toBe("confirmed")
      // Money for an order that isn't ours; somebody else's unpaid one is no news
      const foreign = razorpayNow().pay("order_FakeForeign01", { amount: 5_000 })
      expect(await confirm(foreign.id)).toBe("unknown")
      const failed = razorpayNow().pay("order_FakeForeign02", { status: "failed" })
      expect(await confirm(failed.id)).toBe("unknown")
      expect(
        await sql("select reference from checkout_exception where type = 'unknown_payment'"),
      ).toEqual([{ reference: foreign.id }])
    })

    it("T33: money that was partly sent back by hand makes no order; for an order that is there it changes nothing", async () => {
      const { cart } = await readyCart()
      const { order_id } = await tapPay(cart)
      const partly = razorpayNow().pay(order_id, { amount_refunded: 100 })
      expect(await confirm(partly.id)).toBe("mismatch")
      // The money has arrived, whatever it was for (Task 7.1)
      expect(await once()).toMatchObject({ orders: 0, ledger: 1, invoices: 0, emails: 0 })
      const open = "select type, reference from checkout_exception"
      expect(await sql(open)).toEqual([{ type: "payment_mismatch", reference: partly.id }])

      const whole = razorpayNow().pay(order_id)
      expect(await confirm(whole.id)).toBe("confirmed")
      whole.amount_refunded = 100
      expect(await confirm(whole.id)).toBe("confirmed")
      // One order, but two payments have arrived, and both are in the ledger
      expect(await once()).toEqual({ ...ONE, ledger: 2 })
      expect(await sql(open)).toHaveLength(1)
    })

    it("rule 8: routes that only show something refuse unknown fields too", async () => {
      const { cart } = await readyCart()
      expect((await send(`GET /store/carts/${cart}/payment-status`)).status).toBe(200)
      expect((await send(`GET /store/carts/${cart}/payment-status?amount=1`)).status).toBe(400)
      const { headers: staff } = await adminHeaders(getContainer())
      expect((await send("GET /admin/cod-calls", staff)).status).toBe(200)
      expect((await send("GET /admin/cod-calls?all=1", staff)).status).toBe(400)
    })

    it("T33, T34: the browser's word is only a hint: wrong signature, foreign cart, extra fields, not captured yet", async () => {
      const { cart } = await readyCart()
      const { order_id } = await tapPay(cart)
      const other = await readyCart()
      const payment = razorpayNow().pay(order_id, { status: "authorized" })
      const back = razorpayNow().callback(payment)
      const post = (id: string, body: object) =>
        send(`POST /store/carts/${id}/payment-callback`, {}, body)
      razorpayNow().calls.length = 0
      expect((await post(cart, { ...back, razorpay_signature: "0".repeat(64) })).status).toBe(400)
      expect((await post(other.cart, back)).status).toBe(404)
      expect((await post(cart, { ...back, amount: 1 })).status).toBe(400)
      expect(razorpayNow().calls).toEqual([])
      expect((await post(cart, back)).data.payment).toEqual({ state: "checking" })
      expect(await count(`"order"`)).toBe(0)
      payment.status = "captured"
      expect((await post(cart, back)).data.payment.state).toBe("confirmed")
      expect(await once()).toEqual(ONE)
    })

    it("Razorpay doesn't answer: the customer is told to wait, not to pay again", async () => {
      const { cart } = await readyCart()
      const payment = razorpayNow().pay((await tapPay(cart)).order_id)
      razorpayNow().before = async () => {
        throw new TypeError("fetch failed")
      }
      const back = razorpayNow().callback(payment)
      const { status, data } = await send(`POST /store/carts/${cart}/payment-callback`, {}, back)
      expect([status, data.payment]).toEqual([200, { state: "checking" }])
      razorpayNow().before = async () => {}
      expect(await confirm(payment.id)).toBe("confirmed")
    })

    it("N3, N5: what was seen at Pay is what is bought, whatever changes afterwards", async () => {
      const container = getContainer()
      const second = await saveProduct(container, sheetProduct("SJ-NS-0951"))
      const [other = ""] = await variantIds(container, second)
      const { cart, email } = await readyCart()
      const { order_id, amount_paise } = await tapPay(cart)
      const payment = razorpayNow().pay(order_id)
      // A second tab, and the owner, while the bank works
      const moved = { ...address(), address_1: "99", first_name: "Somebody-Else" }
      expect(
        (await send(`POST /store/carts/${cart}`, {}, { shipping_address: moved })).status,
      ).toBe(200)
      const added = { variant_id: other, quantity: 2 }
      expect((await send(`POST /store/carts/${cart}/line-items`, {}, added)).status).toBe(200)
      await saveSetting(
        container,
        "switches",
        SETTINGS.switches.parse({ checkout_paused: true, online_payment_enabled: false }),
        "test",
      )
      expect(await confirm(payment.id)).toBe("confirmed")

      const { data } = await send(`GET /store/carts/${cart}/payment-status`)
      const { id } = data.payment.order
      const [order] = await sql<{ total: string; name: string; email: string; pieces: object }>(
        `select s.totals->>'current_order_total' as total, a.first_name as name, o.email,
           (select json_agg(json_build_array(l.variant_id, i.quantity)) from order_item i join order_line_item l on l.id = i.item_id
             where i.order_id = o.id) as pieces
         from "order" o join order_summary s on s.order_id = o.id join order_address a on a.id = o.shipping_address_id where o.id = ?`,
        [id],
      )
      expect(order).toMatchObject({ name: MARKER, email, pieces: [[shop().variantId, 1]] })
      expect(Math.round(Number(order?.total) * 100)).toBe(amount_paise)
      // The other pieces wait in a new cart, and only they
      const next = await send(`GET /store/carts/${data.payment.next_cart_id}`)
      expect(next.data.cart.items).toMatchObject([added])
      expect(await count("cart", `id = '${cart}' and completed_at is not null`)).toBe(1)
    })

    it("AD-17: an order that must be checked isn't packed before the owner has released it", async () => {
      const container = getContainer()
      await saveSetting(
        container,
        "cod",
        SETTINGS.cod.parse({ cod_blocked_pincodes: ["110043"] }),
        "test",
      )
      const { cart } = await readyCart()
      expect(await confirm(razorpayNow().pay((await tapPay(cart)).order_id).id)).toBe("confirmed")
      const [ops] = await sql<{ order_id: string; status: string; review_reasons: string[] }>(
        "select order_id, status, review_reasons from order_ops",
      )
      expect(ops).toMatchObject({ status: "on_hold", review_reasons: ["blocked_pincode"] })
      const id = ops?.order_id as string
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ severity: "warning", key: `order:review:${id}` }),
      )
      // The customer isn't told: it would show people how to avoid the check
      const pass = await send(`POST /store/carts/${cart}/order-access`, {}, {})
      const seen = await send(`GET /store/orders/${id}/summary`, {
        "x-order-token": pass.data.token,
      })
      expect(seen.data.summary.status).toBe("placed")

      await expect(moveTo(container, id, ["packed"])).rejects.toThrow("can't go from on_hold")
      const { headers, userId } = await adminHeaders(container)
      const release = (body: object, who: Headers = headers) =>
        send(`POST /admin/order-ops/${id}/release`, who, body)
      expect((await release({ reason: "Called them" }, {})).status).toBe(401)
      expect((await release({})).status).toBe(400)
      const list = await send("GET /admin/order-ops?to_check=true", headers)
      expect(list.data).toMatchObject({ count: 1, orders: [{ order_id: id, status: "on_hold" }] })
      const { data } = await release({ reason: "Called them" })
      expect(data.order).toMatchObject({
        status: "paid",
        review_cleared_by: userId,
        invoice_number: expect.stringMatching(/^SJ\/\d\d-\d\d\/000001$/),
      })
      expect(
        data.order.history.map((h: Record<string, string>) => [
          h.from_status,
          h.to_status,
          h.actor_type,
        ]),
      ).toEqual([
        [null, "pending_payment", "customer"],
        ["pending_payment", "paid", "webhook"],
        ["paid", "on_hold", "system"],
        ["on_hold", "paid", "user"],
      ])
      expect((await send("GET /admin/order-ops?to_check=true", headers)).data.count).toBe(0)
      await moveTo(container, id, ["packed"])
      expect((await release({ reason: "Again" })).status).toBe(200)
      expect((await send("GET /admin/order-ops/order_unknown", headers)).status).toBe(404)
    })

    it("T12 part 2, CO-10: one reminder when the time is over, and the unpaid order closes after 60 minutes", async () => {
      const container = getContainer()
      const later = (minutes: number) => ({ now: new Date(Date.now() + minutes * 60_000) })
      const { cart } = await readyCart(5)
      await tapPay(cart)
      const messages = () => count("message_log", "template = 'payment_pending'")
      expect(await remindToPay(container, later(16))).toBe(0)
      await expireHolds(container, later(16))
      expect(await remindToPay(container, later(16))).toBe(1)
      expect(await remindToPay(container, later(17))).toBe(0)
      expect(await messages()).toBe(2)
      expect(await closeUnpaidOrders(container, later(58))).toBe(0)
      expect((await send(`GET /store/carts/${cart}/payment-status`)).data.payment.state).toBe(
        "expired",
      )
      expect(await closeUnpaidOrders(container, later(61))).toBe(1)
      expect(await closeUnpaidOrders(container, later(62))).toBe(0)
      expect(await sql("select status from order_ops")).toEqual([{ status: "closed" }])
      const [last] = await sql(
        "select from_status, to_status, actor_type, reason from order_ops_history order by created_at desc limit 1",
      )
      expect(last).toEqual({
        from_status: "pending_payment",
        to_status: "closed",
        actor_type: "system",
        reason: "Not paid within 60 minutes",
      })
      expect((await stockOf(container, shop().variantId)).promised).toBe(0)
      // The customer can still buy: a new order
      expect((await tapPay(cart)).order_id).toMatch(/^order_/)
      expect(await count("order_ops")).toBe(2)
    })

    it("CO-10: no reminder when a piece is gone, somebody has bought in another cart, or the shop is closed", async () => {
      const container = getContainer()
      const later = { now: new Date(Date.now() + 16 * 60_000) }
      const phone = newPhone()
      const gone = await readyCart(5)
      await tapPay(gone.cart)
      await expireHolds(container, later)
      await setStock(container, shop().variantId, 4)
      expect(await remindToPay(container, later)).toBe(0)

      const first = await readyCart(1, phone)
      await tapPay(first.cart)
      await expireHolds(container, later)
      const second = await readyCart(1, phone)
      expect(await confirm(razorpayNow().pay((await tapPay(second.cart)).order_id).id)).toBe(
        "confirmed",
      )
      expect(await remindToPay(container, later)).toBe(0)

      const paused = await readyCart()
      await tapPay(paused.cart)
      await expireHolds(container, later)
      const closed = SETTINGS.switches.parse({ checkout_paused: true })
      await saveSetting(container, "switches", closed, "test")
      expect(await remindToPay(container, later)).toBe(0)
      expect(await count("message_log", "template = 'payment_pending'")).toBe(0)
    })

    it("the link of the reminder opens a copy of the cart, for a while, and only with the whole key", async () => {
      const { cart, email } = await readyCart(2)
      const open = (token: string, body: object = {}, headers: Headers = {}) =>
        send("POST /store/payment-link", headers, { token, ...body })
      const keyOf = (id: string, ms = 60_000) =>
        payLink(id, new Date(Date.now() + ms)).split("#")[1] as string
      const token = keyOf(cart)
      expect(token).not.toContain(cart)
      // The same browser goes on with its cart
      expect((await open(token, { cart_id: cart })).data).toEqual({ cart_id: cart })
      // Somebody who only has the link gets their own. Whoever knows the old id can't read what they type
      const { data } = await open(token)
      expect(data.cart_id).not.toBe(cart)
      const copy = (await send(`GET /store/carts/${data.cart_id}`)).data.cart
      expect(copy).toMatchObject({
        email,
        items: [{ variant_id: shop().variantId, quantity: 2 }],
        shipping_address: { first_name: MARKER },
        shipping_methods: [{ shipping_option_id: expect.any(String) }],
      })
      await tapPay(data.cart_id)

      expect((await open(keyOf(cart, -1))).status).toBe(404)
      expect((await open(`${token.slice(0, -4)}AAAA`)).status).toBe(404)
      expect((await open("short")).status).toBe(400)
      // An account's cart needs its login
      const me = await logIn()
      const mine = await payableCart(getContainer(), shop(), [[shop().variantId, 1]], address(), {
        customer_id: me.id,
        email: me.email,
      })
      expect((await open(keyOf(mine))).data.type).toBe("login_needed")
      const stranger = await logIn()
      expect((await open(keyOf(mine), {}, stranger.headers)).status).toBe(401)
      expect((await open(keyOf(mine), {}, me.headers)).data).toEqual({ cart_id: mine })
    })

    it("CT-01: order pages get the amounts as they were paid, only for their owner", async () => {
      const me = await logIn()
      const cart = await payableCart(getContainer(), shop(), [[shop().variantId, 2]], address(), {
        customer_id: me.id,
        email: me.email,
      })
      const { order_id, amount_paise } = await tapPay(cart, me.headers)
      await confirm(razorpayNow().pay(order_id).id)
      const list = await send("GET /store/orders/summaries", me.headers)
      expect(list.data.summaries).toEqual([
        {
          order_id: expect.stringMatching(/^order_/),
          number: expect.stringMatching(/^SJ\d+$/),
          status: "placed",
          payment_method: "online",
          placed_at: expect.any(String),
          grand_total_paise: amount_paise,
        },
      ])
      const route = `GET /store/orders/${list.data.summaries[0].order_id}/summary`
      const { summary } = (await send(route, me.headers)).data
      expect(summary).toMatchObject({
        subtotal_paise: 300_000,
        prepaid_saving_paise: 5_000,
        grand_total_paise: amount_paise,
        lines: [{ quantity: 2, unit_price_paise: 150_000, line_total_paise: 300_000 }],
      })
      const stranger = await logIn()
      expect((await send(route, stranger.headers)).status).toBe(404)
      expect((await send(route)).status).toBe(404)
      expect((await send("GET /store/orders/summaries", stranger.headers)).data.summaries).toEqual(
        [],
      )
      expect((await send("GET /store/orders/summaries")).status).toBe(401)
    })

    it("N13: Medusa's own ways to make, change or pay an order are closed", async () => {
      const { cart } = await readyCart()
      await tapPay(cart)
      const [session] = await sql<{ id: string; payment_collection_id: string }>(
        "select id, payment_collection_id from payment_session",
      )
      const sessions = `/store/payment-collections/${session?.payment_collection_id}/payment-sessions`
      for (const route of [
        `POST /store/carts/${cart}/complete`,
        "POST /store/payment-collections",
        `POST ${sessions}`,
        `POST ${sessions}/${session?.id}`,
      ]) {
        expect([route, (await send(route, {}, {})).status]).toEqual([route, 404])
      }
      const { headers } = await adminHeaders(getContainer())
      const { data } = await confirmed(cart)
      const { id } = data.payment.order
      expect((await send(`GET /admin/orders/${id}`, headers)).status).toBe(200)
      expect((await send("GET /admin/reservations", headers)).data.count).toBe(1)
      const [reservation] = await sql<{ id: string }>(
        "select id from reservation_item where deleted_at is null",
      )
      const [payment] = await sql<{ id: string }>("select id from payment")
      for (const route of [
        `POST /admin/orders/${id}/cancel`,
        `POST /admin/orders/${id}/complete`,
        `POST /admin/orders/${id}/archive`,
        `POST /admin/orders/${id}/fulfillments`,
        `POST /admin/orders/${id}`,
        `POST /admin/payments/${payment?.id}/refund`,
        `POST /admin/payments/${payment?.id}/capture`,
        "POST /admin/payment-collections",
        "POST /admin/draft-orders",
        "POST /admin/order-edits",
        "POST /admin/returns",
        "POST /admin/claims",
        "POST /admin/exchanges",
        "POST /admin/reservations",
        `DELETE /admin/reservations/${reservation?.id}`,
        `POST /ADMIN/Reservations/${reservation?.id}`,
      ]) {
        expect([route, (await send(route, headers, {})).status]).toEqual([route, 404])
      }
      expect(await count("reservation_item", "deleted_at is null")).toBe(1)
      expect(await count("refund")).toBe(0)
    })

    it("Medusa would show another total: the order goes on, and the owner and the list know", async () => {
      const { cart } = await readyCart()
      const payment = razorpayNow().pay((await tapPay(cart)).order_id)
      const orders = getContainer().resolve(Modules.ORDER)
      const real = orders.retrieveOrder.bind(orders)
      jest
        .spyOn(orders, "retrieveOrder")
        .mockImplementationOnce(async (...args) => ({ ...(await real(...args)), total: 1 }))
      expect(await confirm(payment.id)).toBe("confirmed")
      expect(await sql("select type, amount_paise::int as amount from checkout_exception")).toEqual(
        [{ type: "order_total_differs", amount: 100 }],
      )
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: "critical",
          key: expect.stringMatching(/^order:total:/),
        }),
      )
    })

    /** Pays the open Razorpay order of this cart and comes back with it */
    async function confirmed(cart: string) {
      const { order_id } = await tapPay(cart)
      const back = razorpayNow().callback(razorpayNow().pay(order_id))
      return send(`POST /store/carts/${cart}/payment-callback`, {}, back)
    }
  },
})
