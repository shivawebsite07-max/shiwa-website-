/// <reference types="jest" />
/** Retries, double payments and money that comes too late (Task 6.6; CO-10; PRD §10 rows 1 to 3; T10, T30, T32; docs/adr/0024 and 0028). */
import { createHmac } from "node:crypto"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { closeUnpaidOrders, endHoldsOf, expireHolds } from "../../src/checkout/expire-holds"
import { forgetHoldsOf } from "../../src/checkout/holds"
import { phoneHash } from "../../src/checkout/signals"
import { processPaymentEvent } from "../../src/checkout/process-event"
import { finishUnfinished } from "../../src/checkout/unfinished"
import { saveSetting, SETTINGS } from "../../src/settings"
import docsCaptured from "../../tests/fixtures/razorpay/event-payment-captured.docs.json"
import docsFailed from "../../tests/fixtures/razorpay/event-payment-failed.docs.json"
import docsOrderPaid from "../../tests/fixtures/razorpay/event-order-paid.docs.json"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { razorpayNow, type FakePayment } from "../helpers/razorpay"
import { adminHeaders, eventually, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, alerts } = shopVisitors(api, getContainer)

    async function readyCart(quantity = 1, phone = newPhone(), email = newEmail()) {
      const items: [string, number][] = [[shop().variantId, quantity]]
      const cart = await payableCart(getContainer(), shop(), items, address(phone), { email })
      return { cart, email, phone }
    }
    async function tapPay(cart: string): Promise<string> {
      const { status, data } = await startPaying(cart)
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.razorpay.order_id
    }
    const confirm = (id: string) => confirmOrderFromPayment(getContainer(), id, "webhook")
    const later = (minutes: number) => ({ now: new Date(Date.now() + minutes * 60_000) })
    const stateOf = async (cart: string) =>
      (await send(`GET /store/carts/${cart}/payment-status`)).data.payment.state
    const outcomes = async () =>
      (
        await sql<{ id: string; outcome: string }>(
          "select payment_id as id, outcome from gateway_payment order by payment_id",
        )
      ).map(({ id, outcome }) => [id, outcome])
    const refunds = () =>
      sql(
        `select payment_id, reason, amount_paise::int as amount, status from refund_request order by payment_id`,
      )
    const openPoints = async () =>
      (await sql<{ type: string }>("select type from checkout_exception order by created_at")).map(
        ({ type }) => type,
      )
    const toldBack = () =>
      sql("select channel from message_log where template = 'payment_returned' order by channel")
    const orders = async () =>
      (await sql(`select id from "order" where deleted_at is null and not is_draft_order`)).length
    const refundAlert = ({ id }: FakePayment) =>
      expect.objectContaining({
        severity: "info",
        key: `payment:refund:${id}`,
        details: expect.stringContaining(id),
      })

    it("T10: the first try fails, the second works: one order, one payment", async () => {
      const { cart } = await readyCart()
      const first = await tapPay(cart)
      const failed = razorpayNow().pay(first, { status: "failed" })
      expect(await confirm(failed.id)).toBe("failed")
      expect(await stateOf(cart)).toBe("open")
      expect(await tapPay(cart)).toBe(first)
      const good = razorpayNow().pay(first)
      expect(await confirm(good.id)).toBe("confirmed")
      expect(await outcomes()).toEqual([[good.id, "accepted"]])
      expect([await orders(), await refunds()]).toEqual([1, []])
    })

    it("T30: paid twice for the same order: one order, the second payment goes back once", async () => {
      const { cart } = await readyCart()
      const order = await tapPay(cart)
      const [one, two] = [razorpayNow().pay(order), razorpayNow().pay(order)]
      const { fulfilled } = await runConcurrently(6, ({ index }) =>
        confirm(index % 2 ? one.id : two.id),
      )
      expect(fulfilled.filter((result) => result === "confirmed")).toHaveLength(3)
      expect(fulfilled.filter((result) => result === "duplicate")).toHaveLength(3)
      const saved = await outcomes()
      expect(saved.map(([, outcome]) => outcome).sort()).toEqual(["accepted", "duplicate"])
      const back = (saved[0]?.[1] === "duplicate" ? one : two) as FakePayment
      expect(await refunds()).toEqual([
        {
          payment_id: back.id,
          reason: "duplicate_payment",
          amount: back.amount,
          status: "approved",
        },
      ])
      expect(await openPoints()).toEqual(["duplicate_payment"])
      expect(await toldBack()).toHaveLength(2)
      expect(alerts()).toHaveBeenCalledWith(refundAlert(back))
      expect([await orders(), await stateOf(cart)]).toEqual([1, "confirmed"])
      // Both came in, so both are in the ledger; the refund of one is written when it is sent (Task 7.2)
      expect(await sql("select reference from money_ledger")).toHaveLength(2)
      // No coupon for a double payment: nothing was sold out
      expect(await sql("select 1 from coupon_terms where given_for is not null")).toEqual([])
    })

    it("T30: two tabs with different totals, both paid: the first counts, the other goes back", async () => {
      const { cart } = await readyCart()
      const first = await tapPay(cart)
      const moved = { ...address(), postal_code: "400001", city: "Mumbai", province: "Maharashtra" }
      await send(`POST /store/carts/${cart}`, {}, { shipping_address: moved })
      const second = await tapPay(cart)
      expect(second).not.toBe(first)
      // The old window was still open. What it showed is what is bought
      const old = razorpayNow().pay(first)
      expect(await confirm(old.id)).toBe("confirmed")
      const [place] = await sql<{ city: string }>(
        `select a.city from "order" o join order_address a on a.id = o.shipping_address_id`,
      )
      expect(place?.city).toBe("New Delhi")
      const other = razorpayNow().pay(second)
      expect(await confirm(other.id)).toBe("duplicate")
      expect([await orders(), (await refunds()).length]).toEqual([1, 1])
      expect(alerts()).toHaveBeenCalledWith(refundAlert(other))
    })

    it("T32: paid after the time was over, and the pieces are still there: a normal order", async () => {
      const container = getContainer()
      const { cart } = await readyCart(2)
      const order = await tapPay(cart)
      await expireHolds(container, later(16))
      expect((await stockOf(container, shop().variantId)).promised).toBe(0)
      expect(await confirm(razorpayNow().pay(order).id)).toBe("confirmed")
      const { promised, counter } = await stockOf(container, shop().variantId)
      expect([promised, counter, await orders(), await refunds()]).toEqual([2, 2, 1, []])
    })

    it("T32: paid after the order was closed: the pieces get a new order, also before a newer try of the same cart", async () => {
      const container = getContainer()
      const { cart } = await readyCart(2)
      const order = await tapPay(cart)
      await expireHolds(container, later(16))
      expect(await closeUnpaidOrders(container, later(61))).toBe(1)
      // The customer starts again with the last pieces, and then the first payment arrives
      await setStock(container, shop().variantId, 2)
      const second = await tapPay(cart)
      expect(await confirm(razorpayNow().pay(order).id)).toBe("confirmed")
      expect(await stateOf(cart)).toBe("confirmed")
      expect((await stockOf(container, shop().variantId)).promised).toBe(2)
      expect(
        await sql(
          "select status, count(*)::int as n from order_ops group by status order by status",
        ),
      ).toEqual([
        { status: "closed", n: 2 },
        { status: "paid", n: 1 },
      ])
      // And if they pay the second one too, that goes back
      expect(await confirm(razorpayNow().pay(second).id)).toBe("duplicate")
      expect([await orders(), (await refunds()).length]).toEqual([1, 1])
    })

    for (const closed of [false, true]) {
      it(`T32: paid too late and the piece is sold (${closed ? "order closed" : "hold ended"}): money back, sorry, coupon`, async () => {
        const container = getContainer()
        await setStock(container, shop().variantId, 1)
        const { cart, email } = await readyCart()
        const order = await tapPay(cart)
        await expireHolds(container, later(16))
        if (closed) await closeUnpaidOrders(container, later(61))
        const winner = await readyCart()
        expect(await confirm(razorpayNow().pay(await tapPay(winner.cart)).id)).toBe("confirmed")

        const payment = razorpayNow().pay(order)
        const { fulfilled } = await runConcurrently(3, () => confirm(payment.id))
        expect(fulfilled).toEqual(["sold_out", "sold_out", "sold_out"])
        expect(await refunds()).toEqual([
          {
            payment_id: payment.id,
            reason: "paid_but_sold",
            amount: payment.amount,
            status: "approved",
          },
        ])
        expect(await openPoints()).toEqual(["paid_but_sold"])
        expect(await toldBack()).toHaveLength(2)
        expect(alerts()).toHaveBeenCalledWith(refundAlert(payment))
        const coupons = await sql<{ code: string }>(
          `select p.code from coupon_terms t join promotion p on p.id = t.promotion_id where t.given_for is not null`,
        )
        expect(coupons).toEqual([{ code: expect.stringMatching(/^SORRY/) }])
        const mail = await eventually(() => newestMail(email))
        expect(mail).toContain(coupons[0]?.code)
        expect(mail).toContain("₹")
        expect([await orders(), await stateOf(cart)]).toEqual([1, "money_back"])
        const { stocked, promised } = await stockOf(container, shop().variantId)
        expect([stocked, promised]).toEqual([1, 1])
        // The customer can go on with the cart, and a second late payment goes back as well
        const again = razorpayNow().pay(order)
        expect(await confirm(again.id)).toBe("duplicate")
        expect((await refunds()).length).toBe(2)
      })
    }

    it("the owner can switch the coupon off", async () => {
      const container = getContainer()
      const payment = SETTINGS.payment.parse({ apology_coupon_paise: 0 })
      await saveSetting(container, "payment", payment, "test")
      const { cart, email } = await readyCart(5)
      const order = await tapPay(cart)
      await expireHolds(container, later(16))
      await setStock(container, shop().variantId, 0)
      expect(await confirm(razorpayNow().pay(order).id)).toBe("sold_out")
      expect(await sql("select 1 from coupon_terms")).toEqual([])
      expect(await eventually(() => newestMail(email))).not.toContain("SORRY")
    })

    it("it stops before anybody was told: the job of every minute tells them, once", async () => {
      const container = getContainer()
      const { cart } = await readyCart()
      const order = await tapPay(cart)
      expect(await confirm(razorpayNow().pay(order).id)).toBe("confirmed")
      alerts().mockRejectedValueOnce(new Error("The power went out"))
      const second = razorpayNow().pay(order)
      await confirm(second.id).catch(() => "stopped")
      await sql(
        "update gateway_payment set announced_at = null, updated_at = now() - interval '2 minutes' where outcome = 'duplicate'",
      )
      await finishUnfinished(container)
      expect(await toldBack()).toHaveLength(2)
      expect((await refunds()).length).toBe(1)
      expect(
        await sql(
          "select 1 from gateway_payment where outcome = 'duplicate' and announced_at is null",
        ),
      ).toEqual([])
    })

    it("the customer's data was deleted while they paid: the money goes back, and nobody is written to", async () => {
      const container = getContainer()
      const { cart, phone } = await readyCart()
      const order = await tapPay(cart)
      await endHoldsOf(container, [], [phoneHash(phone)])
      await forgetHoldsOf(container, [], [phoneHash(phone)])
      const payment = razorpayNow().pay(order)
      expect(await confirm(payment.id)).toBe("sold_out")
      expect([await orders(), (await refunds()).length, await toldBack()]).toEqual([0, 1, []])
      expect(alerts()).toHaveBeenCalledWith(refundAlert(payment))
      expect((await stockOf(container, shop().variantId)).promised).toBe(0)
    })

    it("a whole evening of webhooks in the wrong order, some twice: one order, one refund", async () => {
      const secret = "fakeFakeFakeFakeWebhook12"
      process.env.RAZORPAY_WEBHOOK_SECRET = secret
      try {
        const { cart } = await readyCart()
        const order = await tapPay(cart)
        const razorpay = razorpayNow()
        const failed = razorpay.pay(order, { status: "failed" })
        const [good, twice] = [razorpay.pay(order), razorpay.pay(order)]
        const message = (docs: object, payment: FakePayment) => {
          const one = structuredClone(docs) as {
            payload: Record<string, { entity: Record<string, unknown> }>
          }
          const { id, amount } = payment
          Object.assign(one.payload.payment?.entity ?? {}, { id, order_id: order, amount })
          if (one.payload.order) one.payload.order.entity.id = order
          return JSON.stringify(one)
        }
        const sequence: [string, string][] = [
          ["FakeEvent01", message(docsOrderPaid, good)],
          ["FakeEvent02", message(docsCaptured, good)],
          ["FakeEvent03", message(docsFailed, failed)],
          ["FakeEvent01", message(docsOrderPaid, good)],
          ["FakeEvent04", message(docsCaptured, twice)],
          ["FakeEvent04", message(docsCaptured, twice)],
          ["FakeEvent02", message(docsCaptured, good)],
        ]
        for (const [id, body] of sequence) {
          await api.post("/hooks/razorpay", body, {
            headers: {
              "content-type": "application/json",
              "x-razorpay-event-id": id,
              "x-razorpay-signature": createHmac("sha256", secret).update(body).digest("hex"),
            },
            transformRequest: [(data: string) => data],
          })
        }
        await eventually(async () => {
          // One that met another at work is tried again after a minute
          await sql(
            "update payment_event set next_try_at = now() where status = 'open' and next_try_at > now()",
          )
          await processPaymentEvent(getContainer())
          expect(await sql("select 1 from payment_event where status = 'open'")).toEqual([])
        })
        const saved = await outcomes()
        expect(saved.map(([, outcome]) => outcome).sort()).toEqual(["accepted", "duplicate"])
        expect(await sql("select 1 from payment_event where status = 'failed'")).toEqual([])
        expect([await orders(), (await refunds()).length]).toEqual([1, 1])
        expect(await toldBack()).toHaveLength(2)
      } finally {
        delete process.env.RAZORPAY_WEBHOOK_SECRET
      }
    })

    it("staff see the open points, and a refund is only done when Razorpay says so", async () => {
      const { cart } = await readyCart()
      const order = await tapPay(cart)
      await confirm(razorpayNow().pay(order).id)
      const second = razorpayNow().pay(order)
      await confirm(second.id)
      const { headers, userId } = await adminHeaders(getContainer())
      expect((await send("GET /admin/refund-requests")).status).toBe(401)
      expect((await send("GET /admin/checkout-exceptions?x=1", headers)).status).toBe(400)
      const { refund_requests: list } = (await send("GET /admin/refund-requests", headers)).data
      expect(list).toMatchObject([
        { payment_id: second.id, amount_paise: second.amount, status: "approved" },
      ])
      const done = (refund = "rfnd_Fake000001") =>
        send(`POST /admin/refund-requests/${list[0].id}/done`, headers, {
          gateway_refund_id: refund,
        })
      expect((await done("done")).status).toBe(400)
      const early = await done()
      expect([early.status, early.data.message]).toEqual([
        400,
        expect.stringContaining("has no refund with this id"),
      ])
      razorpayNow().refund(second.id, second.amount)
      expect((await done()).data.refund_request).toMatchObject({
        status: "completed",
        done_by: userId,
      })
      expect((await done()).status).toBe(200)
      expect((await done("rfnd_Fake000002")).status).toBe(400)
      expect((await send("GET /admin/refund-requests", headers)).data.refund_requests).toEqual([])

      const points = (await send("GET /admin/checkout-exceptions", headers)).data
        .checkout_exceptions
      expect(points).toMatchObject([
        { type: "duplicate_payment", reference: second.id, state: "open" },
      ])
      const resolve = `POST /admin/checkout-exceptions/${points[0].id}/resolve`
      expect((await send(resolve, headers, {})).status).toBe(400)
      const note = { note: "Refunded in the dashboard" }
      expect((await send(resolve, headers, note)).data.checkout_exception).toMatchObject({
        state: "resolved",
        resolved_by: userId,
        ...note,
      })
      const left = await send("GET /admin/checkout-exceptions", headers)
      expect(left.data.checkout_exceptions).toEqual([])
      const unknown = await send("POST /admin/checkout-exceptions/cexc_x/resolve", headers, note)
      expect(unknown.status).toBe(404)
    })

    it("the database never lets more go back than was paid, nor a second payment count", async () => {
      const { cart } = await readyCart()
      const order = await tapPay(cart)
      const one = razorpayNow().pay(order)
      await confirm(one.id)
      const two = razorpayNow().pay(order)
      await confirm(two.id)
      const ask = (payment: string, amount: number) =>
        sql(
          `insert into refund_request (id, key, type, approval, status, reason, provider, payment_id, amount_paise, computed_amount_paise, pieces)
           values ('rreq_x', 'test-${payment}', 'auto_cancel', 'none', 'approved', 'order_cancelled', 'razorpay', '${payment}', ${amount}, ${amount}, '[]')`,
        )
      await expect(ask(two.id, 1)).rejects.toThrow("more than was paid")
      await expect(ask(one.id, one.amount + 1)).rejects.toThrow("more than was paid")
      await expect(ask("pay_FakeUnknown", 1)).rejects.toThrow("needs a payment")
      await expect(sql("update gateway_payment set outcome = 'accepted'")).rejects.toThrow()
      await expect(
        sql("update gateway_payment set outcome = 'sold_out' where outcome = 'accepted'"),
      ).rejects.toThrow("has an order already")
      await expect(sql("delete from gateway_payment")).rejects.toThrow("can not be deleted")
      await expect(sql("update refund_request set amount_paise = 1")).rejects.toThrow("can not be")
    })

    it("two pieces, one of them sold: no half order", async () => {
      const container = getContainer()
      const product = await saveProduct(container, sheetProduct("SJ-NS-0961"))
      const [other = ""] = await variantIds(container, product)
      const items: [string, number][] = [
        [shop().variantId, 1],
        [other, 1],
      ]
      const cart = await payableCart(container, shop(), items, address(), { email: newEmail() })
      const order = await tapPay(cart)
      await expireHolds(container, later(16))
      await setStock(container, other, 0)
      expect(await confirm(razorpayNow().pay(order).id)).toBe("sold_out")
      expect((await stockOf(container, shop().variantId)).promised).toBe(0)
      expect(await orders()).toBe(0)
    })

    /** The text of the newest message in the test inbox for this address, once it is the one about the money */
    async function newestMail(email: string): Promise<string> {
      const inbox = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025/api/v1"
      const found = await fetch(`${inbox}/search?query=${encodeURIComponent(`to:"${email}"`)}`)
      const { messages } = (await found.json()) as { messages: { ID: string }[] }
      const [newest] = messages
      if (!newest) throw new Error("No message yet")
      const text = (
        (await (await fetch(`${inbox}/message/${newest.ID}`)).json()) as { Text: string }
      ).Text
      if (!/back|refund/i.test(text)) throw new Error("Not the right message yet")
      return text
    }
  },
})
