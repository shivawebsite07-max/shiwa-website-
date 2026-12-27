/// <reference types="jest" />
/** Razorpay's payouts against the ledger (Task 7.5; PRD §10 "Ledger vs Razorpay settlement report", §11; rules 1, 4 and 5; docs/adr/0038). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { syncDispute } from "../../src/disputes/disputes"
import { razorpayFrom } from "../../src/lib/razorpay"
import { cancelOrder } from "../../src/orders/cancel"
import { checkSettlements } from "../../src/reconciliation/settlements"
import { workOnRefunds } from "../../src/refunds/due"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart } from "../helpers/holds"
import { newEmail } from "../helpers/login"
import { payFor } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { adminHeaders, refusal } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)
const DAY = 24 * 60 * 60 * 1000
const dayOf = (date: Date) =>
  new Date(date.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, shop, alerts, address } = shopVisitors(api, getContainer)
    let staff: Headers
    beforeEach(async () => {
      staff = (await adminHeaders(getContainer())).headers
    })
    const yesterday = () => dayOf(new Date(Date.now() - DAY))

    async function paidOrder() {
      const who = { email: newEmail() }
      const items: [string, number][] = [[shop().variantId, 1]]
      const cart = await payableCart(getContainer(), shop(), items, address(), who)
      const { orderId, paymentId } = await payFor(getContainer(), cart)
      const [paid] = await sql<{ paise: number }>(
        "select amount_paise::int as paise from gateway_payment where payment_id = ?",
        [paymentId],
      )
      return { orderId, paymentId, paise: paid?.paise as number }
    }
    const fees = () =>
      sql<{ type: string; reference: string; paise: number; order_id: string | null }>(
        `select type, reference, amount_paise::int as paise, order_id from money_ledger where type like 'gateway_fee%' order by reference, type`,
      )
    const points = async () =>
      (await send("GET /admin/checkout-exceptions", staff)).data.checkout_exceptions as {
        type: string
        reference: string
        amount_paise: number
      }[]
    const run = (now = new Date(), live = false) => checkSettlements(getContainer(), now, live)

    it("fees and the GST on them go into the ledger once, and what matches needs nobody", async () => {
      const container = getContainer()
      const razorpay = razorpayNow()
      const one = await paidOrder()
      const upi = await paidOrder()
      await cancelOrder(container, upi.orderId, { actor: { type: "system" }, code: "by_shop" })
      await workOnRefunds(container)
      const refund = razorpay.refunds[0]!
      const day = yesterday()
      razorpay.settle(day, {
        entity_id: one.paymentId,
        type: "payment",
        amount: one.paise,
        fee: 2360,
        tax: 360,
      })
      razorpay.settle(day, { entity_id: upi.paymentId, type: "payment", amount: upi.paise })
      razorpay.settle(day, {
        entity_id: refund.id,
        type: "refund",
        amount: refund.amount,
        payment_id: upi.paymentId,
      })
      // Not paid out yet: tomorrow's work
      razorpay.settle(day, {
        entity_id: "pay_FakeLater01",
        type: "payment",
        amount: 100,
        settled: false,
      })
      const runs = await runConcurrently(3, () => run())
      expect(runs.fulfilled.filter((found) => found !== null).length).toBeGreaterThan(0)
      expect(await run()).toMatchObject({ checked: 3, fixed: 0, mismatches: 0 })
      const about = { reference: one.paymentId, order_id: one.orderId }
      expect(await fees()).toEqual([
        { ...about, type: "gateway_fee", paise: 2000 },
        { ...about, type: "gateway_fee_gst", paise: 360 },
      ])
      expect(await points()).toEqual([])
      const [last] = (await send("GET /admin/reconciliation-runs?kind=settlements", staff)).data
        .reconciliation_runs
      expect(last.details).toMatchObject({ to: day, paid_out_paise: 0 })
      const order = (await send(`GET /admin/order-ops/${one.orderId}`, staff)).data.order
      expect(order.money.net_paise).toBe(one.paise - 2360)
      for (const change of [
        "update settlement_item set fee_paise = 0",
        "delete from settlement_item",
        "truncate settlement_item",
      ]) {
        expect(await refusal(sql(change))).toContain("can not be changed or deleted")
      }
    })

    it("what doesn't match goes to the list of open points and to the owner, once", async () => {
      const razorpay = razorpayNow()
      const day = yesterday()
      const less = await paidOrder()
      const other = await paidOrder()
      razorpay.settle(day, {
        entity_id: less.paymentId,
        type: "payment",
        amount: less.paise,
        fee: 100,
        credit: less.paise - 300,
      })
      razorpay.settle(day, {
        entity_id: other.paymentId,
        type: "payment",
        amount: other.paise - 1,
      })
      razorpay.settle(day, {
        entity_id: "pay_FakeForeign1",
        type: "payment",
        amount: 5000,
        fee: 50,
      })
      razorpay.settle(day, { entity_id: "adj_Fake00001", type: "adjustment", amount: 1012 })
      // Made in the dashboard, and its message never came: found here, and then it matches
      const byHand = razorpay.refund(other.paymentId, 200)
      razorpay.settle(day, {
        entity_id: byHand.id,
        type: "refund",
        amount: 200,
        payment_id: other.paymentId,
      })
      expect(await run()).toMatchObject({ checked: 5, fixed: 5, mismatches: 4 })
      const found = (await points()).map(({ type, reference }) => [type, reference])
      expect(found.sort()).toEqual(
        [
          ["refund_without_request", byHand.id],
          ["settlement_correction", "adj_Fake00001"],
          ["settlement_differs", less.paymentId],
          ["settlement_differs", other.paymentId],
          ["settlement_unknown", "pay_FakeForeign1"],
        ].sort(),
      )
      // Money that Razorpay kept is a cost, whatever else is wrong
      expect((await fees()).map(({ reference, paise }) => [reference, paise])).toEqual(
        expect.arrayContaining([
          ["pay_FakeForeign1", 50],
          [less.paymentId, 100],
        ]),
      )
      const told = () =>
        alerts().mock.calls.filter(([{ key }]) => String(key).startsWith("settlements:"))
      expect(told()).toHaveLength(1)
      expect(told()[0][0]).toMatchObject({
        title: expect.stringContaining("differ in 4 points"),
        details: expect.stringContaining("₹10.12, adj_Fake00001: a correction by Razorpay"),
      })
      expect(await run()).toMatchObject({ fixed: 0, mismatches: 0 })
      expect(told()).toHaveLength(1)
    })

    it("money that a bank took is compared with the dispute", async () => {
      const razorpay = razorpayNow()
      const day = yesterday()
      const { paymentId, paise } = await paidOrder()
      const lost = razorpay.dispute(paymentId, paise)
      await syncDispute(getContainer(), razorpayFrom(process.env)!, lost.id)
      // The message about the end never came
      Object.assign(lost, { status: "lost", amount_deducted: paise })
      const line = { type: "adjustment", amount: paise, payment_id: paymentId, dispute_id: lost.id }
      razorpay.settle(day, { ...line, entity_id: "adj_Fake00001" })
      razorpay.settle(day, {
        ...line,
        entity_id: "adj_Fake00002",
        amount: 700,
        dispute_id: "disp_FakeUnknown1",
      })
      expect(await run()).toMatchObject({ mismatches: 1 })
      expect(await points()).toMatchObject([
        { type: "settlement_differs", reference: "adj_Fake00002", amount_paise: 700 },
      ])
      const [debit] = await sql<{ paise: number }>(
        "select amount_paise::int as paise from money_ledger where type = 'dispute_debit'",
      )
      expect(debit?.paise).toBe(paise)
    })

    it("a night that failed is made up for, and money that never arrives is named once", async () => {
      const razorpay = razorpayNow()
      const { paymentId, paise } = await paidOrder()
      razorpay.before = async (call) => {
        if (call.includes("/settlements/")) throw new Error("offline")
      }
      expect(await run()).toBe(null)
      // Nine days are read, and it stops after the eighth: what was found until then is told, for the next run knows those lines already
      razorpay.settle(dayOf(new Date(Date.now() - 2 * DAY)), {
        entity_id: "adj_Fake00009",
        type: "adjustment",
        amount: 900,
      })
      let asked = 0
      razorpay.before = async (call) => {
        if (call.includes("/settlements/") && ++asked > 8) throw new Error("offline")
      }
      expect(await run()).toBe(null)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining("differ in 1 point") }),
      )
      const [seen] = (await send("GET /admin/checkout-exceptions", staff)).data.checkout_exceptions
      const done = await send(`POST /admin/checkout-exceptions/${seen.id}/resolve`, staff, {
        note: "Asked Razorpay: a refunded fee",
      })
      expect(done.status).toBe(200)
      razorpay.before = async () => {}
      // With test keys nothing is ever paid out
      const late = new Date(Date.now() + 11 * DAY)
      expect(await run(late)).toMatchObject({ mismatches: 0 })
      expect(await run(late, true)).toMatchObject({ mismatches: 1 })
      expect(await run(late, true)).toMatchObject({ mismatches: 0 })
      expect(await points()).toMatchObject([{ type: "payment_not_settled", reference: paymentId }])

      // It comes on a day on which the shop was off. The next night reads that day too
      const then = new Date(Date.now() + 13 * DAY)
      razorpay.settle(dayOf(then), { entity_id: paymentId, type: "payment", amount: paise })
      expect(await run(new Date(Date.now() + 17 * DAY), true)).toMatchObject({
        fixed: 1,
        mismatches: 0,
      })
      expect(await points()).toEqual([])
      const all = (await send("GET /admin/checkout-exceptions?state=all", staff)).data
        .checkout_exceptions
      expect(all).toHaveLength(2)
      expect(all).toContainEqual(
        expect.objectContaining({ reference: paymentId, state: "resolved", resolved_by: "system" }),
      )
    })
  },
})
