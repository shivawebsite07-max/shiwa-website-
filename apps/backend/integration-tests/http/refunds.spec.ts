/// <reference types="jest" />
/** Refunds (Task 7.2; PRD §10, §11; AD-16; T20, T36, T39; rule 4; docs/adr/0035). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { processPaymentEvent } from "../../src/checkout/process-event"
import { inTransaction } from "../../src/lib/db"
import type { Paise } from "../../src/lib/money"
import { TEMPLATES } from "../../src/messaging/templates"
import { cancelOrder } from "../../src/orders/cancel"
import {
  checkRefunds,
  REFUND_COMPLETED,
  tellOwnerAboutRefunds,
  workOnRefunds,
} from "../../src/refunds/due"
import { addRequest, type NewRequest } from "../../src/refunds/requests"
import { sendRefund, syncRefunds } from "../../src/refunds/send"
import { razorpayFrom } from "../../src/lib/razorpay"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart } from "../helpers/holds"
import { newEmail } from "../helpers/login"
import { moveTo, payFor } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { passedReturn } from "../helpers/returns"
import { adminHeaders, refusal } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, shop, alerts, address } = shopVisitors(api, getContainer)
    let asha: Headers
    let ravi: Headers
    let said: jest.SpyInstance
    beforeEach(async () => {
      asha = (await adminHeaders(getContainer())).headers
      ravi = (await adminHeaders(getContainer())).headers
      said = jest.spyOn(TEMPLATES.refund_processed.params, "safeParse")
    })

    async function paidOrder(quantity = 1) {
      const items: [string, number][] = [[shop().variantId, quantity]]
      const who = { email: newEmail() }
      const cart = await payableCart(getContainer(), shop(), items, address(), who)
      const { orderId, paymentId } = await payFor(getContainer(), cart)
      const [paid] = await sql<{ number: number; paise: Paise }>(
        `select o.display_id as number, p.amount_paise::float8 as paise from gateway_payment p join "order" o on o.id = p.order_id
         where p.payment_id = ?`,
        [paymentId],
      )
      return { orderId, paymentId, number: paid?.number, paise: paid?.paise as Paise }
    }
    let keys = 0
    const ask = (order_id: string, body: object = {}, who = asha) =>
      send("POST /admin/refund-requests", who, {
        key: `refund-key-${(keys += 1)}`,
        order_id,
        type: "goodwill",
        amount_paise: 100_00,
        note: "The box was dented",
        ...body,
      })
    const act = (id: string, what: string, who = ravi, body: object = {}) =>
      send(`POST /admin/refund-requests/${id}/${what}`, who, body)
    const rows = () =>
      sql<Record<string, unknown>>(
        `select id, type, status, approval, amount_paise::int as amount, attempts, failures, gateway_refund_id as refund, utr, next_try_at is not null as due
         from refund_request order by created_at, id`,
      )
    const ledger = async () =>
      (
        await sql<{ paise: number }>(
          "select amount_paise::int as paise from money_ledger where type = 'refund' order by created_at",
        )
      ).map(({ paise }) => paise)
    const balance = async (paymentId: string) =>
      (
        await sql(
          "select refund_pending_paise::int as pending, refunded_paise::int as refunded from payment_balance where payment_id = ?",
          [paymentId],
        )
      )[0]
    const posts = () =>
      razorpayNow().calls.filter((call) => call.startsWith("POST /payments")).length
    const due = () =>
      sql("update refund_request set next_try_at = now() where next_try_at is not null")
    const alertKeys = () =>
      alerts().mock.calls.map(([alert]) => (alert as { key: string }).key.replace(/rreq_\w+/, "x"))
    const work = () => workOnRefunds(getContainer())
    /** The shop's own rules, as when an order is cancelled */
    const own = (order: { orderId: string; paymentId: string }, change: Partial<NewRequest> = {}) =>
      inTransaction(getContainer(), (tx) =>
        addRequest(tx, {
          key: `test-refund-${(keys += 1)}`,
          type: "auto_cancel",
          reason: "order_cancelled",
          amountPaise: 100_00,
          computedPaise: 100_00,
          requestedBy: null,
          ...order,
          ...change,
        }),
      )

    it("T36: asked twice, approved twice, sent after a time-out: exactly one refund", async () => {
      const order = await paidOrder()
      const { fulfilled } = await runConcurrently(4, () =>
        ask(order.orderId, { key: "one-refund-1" }),
      )
      const ids = fulfilled.map(({ data }) => data.refund_request?.id)
      expect(new Set(ids).size).toBe(1)
      const [id] = ids
      expect(await rows()).toMatchObject([{ status: "requested", approval: "two" }])
      await work()
      expect(posts()).toBe(0)

      // Nobody approves their own refund
      expect((await act(id, "approve", asha)).status).toBe(400)
      const approvals = await runConcurrently(4, () => act(id, "approve"))
      expect(approvals.fulfilled.map(({ status }) => status)).toEqual([200, 200, 200, 200])

      // Razorpay sends the money, but the shop never gets the answer
      razorpayNow().after = async (call) => {
        if (call.endsWith("/refund")) throw new Error("socket hang up")
      }
      await runConcurrently(3, () => sendRefund(getContainer()))
      expect(await rows()).toMatchObject([{ status: "started", attempts: 1, failures: 0 }])
      expect(await balance(order.paymentId)).toEqual({ pending: 100_00, refunded: 0 })
      expect(posts()).toBe(1)

      razorpayNow().after = async () => {}
      await due()
      await runConcurrently(3, () => sendRefund(getContainer()))
      await work()
      expect(await rows()).toMatchObject([
        { status: "completed", attempts: 2, refund: "rfnd_Fake000001", utr: "74332700001" },
      ])
      expect([razorpayNow().refunds.length, posts()]).toEqual([1, 1])
      expect(await ledger()).toEqual([100_00])
      expect(await balance(order.paymentId)).toEqual({ pending: 0, refunded: 100_00 })

      // The customer hears it once, with the number for the bank
      await work()
      const told = said.mock.calls.map(([params]) => params)
      expect(told).toContainEqual(
        expect.objectContaining({
          amount_paise: 100_00,
          number: `SJ${order.number}`,
          reference: "74332700001",
        }),
      )
      expect(
        await sql(
          "select 1 from message_log where template = 'refund_processed' and channel = 'email'",
        ),
      ).toHaveLength(1)
      // Another refund with the same key is a mistake, not a second one
      expect((await ask(order.orderId, { key: "one-refund-1", amount_paise: 200_00 })).status).toBe(
        400,
      )
    })

    it("T36: never more than was paid, whoever asks at the same moment, and also past the code", async () => {
      const order = await paidOrder()
      const most = Math.floor(order.paise * 0.6)
      const both = await runConcurrently(2, () => ask(order.orderId, { amount_paise: most }))
      expect(both.fulfilled.map(({ status }) => status).sort()).toEqual([200, 400])
      expect((await ask(order.orderId, { amount_paise: order.paise })).status).toBe(400)
      const past = own(order, { amountPaise: most, computedPaise: most })
      expect(await refusal(past)).toContain("more than was paid")
      const direct = sql("update refund_request set amount_paise = 1")
      expect(await refusal(direct)).toContain("can not be changed")
      expect(await refusal(sql("delete from refund_request"))).toContain("can not be deleted")

      // Rejected: the money is free for another request
      const [first] = await rows()
      expect((await act(first?.id as string, "reject", ravi, {})).status).toBe(400)
      const no = await act(first?.id as string, "reject", ravi, { reason: "Wrong order" })
      expect(no.data.refund_request).toMatchObject({
        status: "rejected",
        reject_reason: "Wrong order",
      })
      expect((await act(first?.id as string, "approve")).status).toBe(400)
      expect((await ask(order.orderId, { amount_paise: order.paise })).status).toBe(200)
    })

    it("T20: a paid order is cancelled before packing: the whole amount goes back by itself", async () => {
      const order = await paidOrder()
      await cancelOrder(getContainer(), order.orderId, {
        actor: { type: "customer" },
        code: "by_customer",
      })
      expect(await rows()).toMatchObject([
        { type: "auto_cancel", status: "approved", approval: "none", amount: order.paise },
      ])
      await work()
      await work()
      expect(await rows()).toMatchObject([{ status: "completed" }])
      expect([posts(), await ledger()]).toEqual([1, [order.paise]])
      // The owner sees it in the list of the day
      await tellOwnerAboutRefunds(getContainer())
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: "info",
          title: "Refunds: your daily list",
          details: expect.stringMatching(/own rules: 1, ₹[\d,.]+\n- ₹[\d,.]+, order cancelled/),
        }),
      )
      const { order: shown } = (await send(`GET /admin/order-ops/${order.orderId}`, asha)).data
      expect(shown.refunds).toMatchObject([{ status: "completed", amount_paise: order.paise }])
    })

    it("AD-16: who must agree, by kind and by the sum of the order; the database checks it too", async () => {
      const order = await paidOrder(5)
      const back = { type: "return_qc_passed", reason: "returned" } as const
      // RX-06: money for a return only after a piece has passed the check
      const early = own(order, { ...back, key: "return-ret_none-1-money", requestedBy: "user_1" })
      expect(await refusal(early)).toContain("needs a piece that has passed the check")
      const key = await passedReturn(getContainer(), order.orderId)
      let parts = 0
      const amounts = async (paise: Paise) =>
        (
          await own(order, {
            ...back,
            key: `${key}-part${(parts += 1)}`,
            requestedBy: "user_1",
            amountPaise: paise,
            computedPaise: paise,
          })
        ).row
      const limit = 2500_00
      expect(await amounts(limit)).toMatchObject({ approval: "one", status: "requested" })
      expect(await amounts(1_00)).toMatchObject({ approval: "two", status: "requested" })
      const [small, more] = await rows()
      // The limit counts what was asked for since, so the first one needs two people now
      const approved = await act(small?.id as string, "approve")
      expect(approved.data.refund_request).toMatchObject({ approval: "two", status: "approved" })
      const self = sql(
        "update refund_request set status = 'approved', approved_by = requested_by, approved_at = now() where id = ?",
        [more?.id as string],
      )
      expect(await refusal(self)).toContain("refund_request_two_people")
      const without = sql("update refund_request set status = 'started' where id = ?", [
        more?.id as string,
      ])
      expect(await refusal(without)).toContain("can not go from requested to started")
      expect((await send("POST /admin/refund-requests/rreq_none/approve", asha, {})).status).toBe(
        404,
      )
    })

    it("pieces are worth what was paid for them; another amount needs the owner's reason", async () => {
      const order = await paidOrder(2)
      const [line] = await sql<{ id: string }>(
        "select item_id as id from order_item where order_id = ?",
        [order.orderId],
      )
      const pieces = (quantity: number) => [{ order_line_id: line?.id, quantity }]
      const one = await ask(order.orderId, {
        type: "partial",
        pieces: pieces(1),
        amount_paise: undefined,
      })
      expect([one.status, one.data.message]).toEqual([200, undefined])
      const { amount_paise: half, computed_amount_paise: computed } = one.data.refund_request
      expect([half, computed]).toEqual([Math.ceil(order.paise / 2), Math.ceil(order.paise / 2)])
      const three = await ask(order.orderId, {
        type: "partial",
        pieces: pieces(2),
        amount_paise: undefined,
      })
      expect(three.status).toBe(400)
      const less = await ask(order.orderId, {
        type: "partial",
        pieces: pieces(1),
        amount_paise: 50_00,
      })
      expect(less.data.refund_request).toMatchObject({
        amount_paise: 50_00,
        computed_amount_paise: Math.floor(order.paise / 2),
        approval: "two",
      })
      expect((await ask(order.orderId, { note: "" })).status).toBe(400)
      expect((await ask(order.orderId, { paid: 1 })).status).toBe(400)
      expect((await ask("order_none")).status).toBe(404)
    })

    it("a parcel that never arrived: only when it is back, then everything that is left", async () => {
      const order = await paidOrder()
      const undelivered = { undelivered: true, amount_paise: undefined }
      expect((await ask(order.orderId, undelivered)).status).toBe(400)
      await moveTo(getContainer(), order.orderId, [
        "packed",
        "shipped",
        "delivery_failed",
        "rto",
        "rto_received",
      ])
      const { refund_request: made } = (await ask(order.orderId, undelivered)).data
      expect(made).toMatchObject({
        reason: "undelivered",
        amount_paise: order.paise,
        approval: "two",
      })
    })

    it("Razorpay says no: the money is free again, three tries, then a person", async () => {
      const order = await paidOrder()
      await own(order)
      const refuse = jest.spyOn(globalThis, "fetch")
      const answer = refuse.getMockImplementation()!
      let refusing = true
      refuse.mockImplementation(async (input, init) =>
        refusing && String(input).endsWith("/refund")
          ? Response.json(
              {
                error: {
                  code: "BAD_REQUEST_ERROR",
                  description: "Your account does not have enough balance",
                },
              },
              { status: 400 },
            )
          : answer(input, init),
      )
      for (const failures of [1, 2, 3]) {
        await due()
        await work()
        expect(await rows()).toMatchObject([{ status: "failed", failures, due: failures < 3 }])
        expect(await balance(order.paymentId)).toEqual({ pending: 0, refunded: 0 })
      }
      const failed = alerts().mock.calls.map(
        ([alert]) => alert as { key: string; severity: string },
      )
      expect(
        failed.filter(({ key }) => key.startsWith("refund:failed")).map((a) => a.severity),
      ).toEqual(["warning", "warning", "critical"])
      await due()
      await work()
      expect(await rows()).toMatchObject([{ failures: 3 }])

      // The owner has added money and taps "Try again"
      refusing = false
      const [{ id } = {}] = await rows()
      expect((await act(id as string, "retry")).status).toBe(200)
      await work()
      expect(await rows()).toMatchObject([{ status: "completed", failures: 3 }])
      expect([razorpayNow().refunds.length, await ledger()]).toEqual([1, [100_00]])
      expect((await act(id as string, "retry")).status).toBe(400)
    })

    it("T39: refund messages in any order, twice, and false ones: how the refund is now decides", async () => {
      const order = await paidOrder()
      razorpayNow().refundStatus = "pending"
      await own(order)
      await work()
      expect(await rows()).toMatchObject([{ status: "started", refund: "rfnd_Fake000001" }])
      expect(await balance(order.paymentId)).toEqual({ pending: 100_00, refunded: 0 })
      let events = 0
      const message = async (type: string) => {
        events += 1
        await sql(
          `insert into payment_event (id, provider, event_id, type, payload_hash, payment_id, status, next_try_at)
           values (?, 'razorpay', ?, ?, 'x', ?, 'open', now())`,
          [`pevt_${events}`, `evt_${events}`, type, order.paymentId],
        )
        await processPaymentEvent(getContainer())
        const [event] = await sql<{ result: string }>(
          "select result from payment_event where id = ?",
          [`pevt_${events}`],
        )
        return event?.result
      }
      // Somebody claims it is done, but it isn't
      expect(await message("refund.processed")).toBe("refunds: pending")
      expect(await rows()).toMatchObject([{ status: "started" }])
      const [refund] = razorpayNow().refunds
      Object.assign(refund!, { status: "processed", acquirer_data: { arn: "74332700009" } })
      expect(await message("refund.failed")).toBe("refunds: completed")
      for (const type of ["refund.created", "refund.processed", "refund.failed"]) {
        expect(await message(type)).toBe("refunds: nothing")
      }
      expect(await rows()).toMatchObject([{ status: "completed", utr: "74332700009" }])
      expect([await ledger(), posts()]).toEqual([[100_00], 1])
      expect(await balance(order.paymentId)).toEqual({ pending: 0, refunded: 100_00 })
    })

    it("failed at the bank: tried again; the same refund again means a person must look", async () => {
      const order = await paidOrder()
      razorpayNow().refundStatus = "pending"
      await own(order)
      await work()
      razorpayNow().refunds[0]!.status = "failed"
      const client = razorpayFrom(process.env)!
      await runConcurrently(3, () => syncRefunds(getContainer(), client, order.paymentId))
      expect(await rows()).toMatchObject([{ status: "failed", failures: 1, due: true }])
      expect(await balance(order.paymentId)).toEqual({ pending: 0, refunded: 0 })
      await due()
      await work()
      // Our pretend Razorpay answers the same key with the same refund
      expect(await rows()).toMatchObject([{ status: "failed", failures: 2, due: false }])
      expect(alertKeys()).toContain("refund:failed:x:2")
      expect(await balance(order.paymentId)).toEqual({ pending: 0, refunded: 0 })
      // Given up, and sent by hand
      const byHand = razorpayNow().refund(order.paymentId, 100_00, { status: "processed" })
      const [{ id } = {}] = await rows()
      const wrong = await act(id as string, "done", asha, { gateway_refund_id: "rfnd_Fake999999" })
      expect(wrong.status).toBe(400)
      const done = await act(id as string, "done", asha, { gateway_refund_id: byHand.id })
      expect(done.data.refund_request).toMatchObject({ status: "completed" })
      expect(done.data.refund_request.done_by).toEqual(expect.any(String))
      expect(await ledger()).toEqual([100_00])
    })

    it("made in the dashboard: the same amount is taken for ours, anything else is written down and told", async () => {
      const order = await paidOrder()
      await own(order)
      const same = razorpayNow().refund(order.paymentId, 100_00)
      await work()
      expect(await rows()).toMatchObject([{ status: "completed", refund: same.id }])
      expect(posts()).toBe(0)

      const other = razorpayNow().refund(order.paymentId, 33_00)
      const theirs = razorpayNow().refund("pay_SomebodyElse1", 10_00)
      const found = await checkRefunds(getContainer())
      expect(found).toMatchObject({ checked: 3, mismatches: 1, details: { foreign: [other.id] } })
      expect(JSON.stringify(found)).not.toContain(theirs.id)
      await sql("update reconciliation_run set created_at = created_at - interval '1 hour'")
      expect(await checkRefunds(getContainer())).toMatchObject({ mismatches: 0 })
      expect(await ledger()).toEqual([100_00, 33_00])
      expect(await sql("select type, reference from checkout_exception")).toEqual([
        { type: "refund_without_request", reference: other.id },
      ])
      expect(alertKeys().filter((key) => key === `refund:foreign:${other.id}`)).toHaveLength(1)
      // What went back by hand can't go back again
      const rest = order.paise - 133_00
      expect((await ask(order.orderId, { amount_paise: rest + 1 })).status).toBe(400)
      expect((await ask(order.orderId, { amount_paise: rest })).status).toBe(200)
    })

    it("every hour: a refund whose message never came is found, and one that takes too long is told", async () => {
      const order = await paidOrder()
      razorpayNow().refundStatus = "pending"
      await own(order)
      await own(order, { amountPaise: 50_00, computedPaise: 50_00 })
      await work()
      razorpayNow().refunds[0]!.status = "processed"
      expect(await checkRefunds(getContainer())).toMatchObject({
        checked: 2,
        fixed: 1,
        mismatches: 0,
      })
      expect((await rows()).map(({ status }) => status)).toEqual(["completed", "started"])
      const later = new Date(Date.now() + 6 * 24 * 60 * 60_000)
      await sql("update reconciliation_run set created_at = created_at - interval '1 hour'")
      expect(await checkRefunds(getContainer(), later)).toMatchObject({ mismatches: 1 })
      expect(alertKeys()).toContain("refund:stuck:x")
    })

    it("tells other parts of the shop when the money has gone", async () => {
      const bus = getContainer().resolve("event_bus")
      const emit = jest.spyOn(bus, "emit")
      const order = await paidOrder()
      const { row } = await own(order)
      await work()
      expect(emit).toHaveBeenCalledWith({ name: REFUND_COMPLETED, data: { id: row.id } })
    })
  },
})
