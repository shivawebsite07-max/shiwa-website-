/// <reference types="jest" />
/** The regular checks against Razorpay and of the stock (Task 6.7; T31, N14; PRD §10, §11, Appendix F runbook 4; docs/adr/0029). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { closeUnpaidOrders, expireHolds } from "../../src/checkout/expire-holds"
import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import reconcileHourly from "../../src/jobs/reconcile-hourly"
import reconcileNightly from "../../src/jobs/reconcile-nightly"
import reconcileEveryQuarter from "../../src/jobs/reconcile-payments"
import { reconcilePayments } from "../../src/reconciliation/payments"
import { forgetOldRuns, recordRun } from "../../src/reconciliation/runs"
import { reconcileStock } from "../../src/reconciliation/stock"
import { sqlFrom } from "../../src/lib/db"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { razorpayNow } from "../helpers/razorpay"
import { adminHeaders } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, alerts } = shopVisitors(api, getContainer)
    const ago = (minutes: number) => Math.floor(Date.now() / 1000) - minutes * 60
    const check = (hours = 2) => reconcilePayments(getContainer(), { hours })
    const runs = (kind: string) =>
      sql<{ status: string; error: string | null; details: Record<string, string[]> | null }>(
        "select status, checked, fixed, mismatches, details, error from reconciliation_run where kind = ? order by created_at",
        [kind],
      )
    const orders = async () =>
      (await sql(`select id from "order" where deleted_at is null and not is_draft_order`)).length
    const refunds = async () =>
      (await sql<{ reason: string }>("select reason from refund_request order by created_at")).map(
        ({ reason }) => reason,
      )
    const alertWith = (key: string) =>
      expect.objectContaining({ key: expect.stringContaining(key) })

    async function atRazorpay(quantity = 1) {
      const items: [string, number][] = [[shop().variantId, quantity]]
      const who = { email: newEmail() }
      const cart = await payableCart(getContainer(), shop(), items, address(newPhone()), who)
      const { status, data } = await startPaying(cart)
      expect(status).toBe(200)
      return { cart, order: data.payment.razorpay.order_id as string }
    }

    it("T31: the customer paid, but no webhook came and the browser was closed: the check makes the order", async () => {
      const { order } = await atRazorpay()
      const payment = razorpayNow().pay(order, { created_at: ago(20) })
      expect(await check()).toEqual({
        checked: 1,
        fixed: 1,
        mismatches: 0,
        details: { confirmed: [payment.id] },
      })
      expect(await orders()).toBe(1)
      const [saved] = await sql<{ source: string }>("select source from gateway_payment")
      expect(saved?.source).toBe("reconciliation")
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          key: `reconciliation:missing:${payment.id}`,
          details: expect.stringMatching(/^SJ\d+\./),
        }),
      )
      // The next run finds everything in order and doesn't ask about each payment again
      razorpayNow().calls.length = 0
      expect(await check()).toEqual({ checked: 1, fixed: 0, mismatches: 0 })
      expect(razorpayNow().calls).toEqual(["GET /payments"])
      expect(await orders()).toBe(1)
      expect((await runs("payments")).map(({ status }) => status)).toEqual(["done", "done"])
    })

    it("reads every page, and leaves alone what is too new, failed, or not captured yet", async () => {
      const { order } = await atRazorpay()
      // 230 payments of somebody else, and ours is the oldest of all
      for (let i = 0; i < 230; i += 1) {
        razorpayNow().pay("order_Foreign1", { status: "failed", created_at: ago(10) })
      }
      razorpayNow().pay(order, { status: "authorized", created_at: ago(8) })
      const young = razorpayNow().pay(order, { created_at: ago(1) })
      expect(await check()).toEqual({ checked: 1, fixed: 0, mismatches: 0 })
      expect(razorpayNow().calls.filter((call) => call === "GET /payments")).toHaveLength(3)
      expect(await orders()).toBe(0)
      young.created_at = ago(110)
      expect((await check())?.fixed).toBe(1)
      expect(await orders()).toBe(1)
    })

    it("T30: two captured payments for one order: one order, the later one goes back", async () => {
      const { order } = await atRazorpay()
      const later = razorpayNow().pay(order, { created_at: ago(10) })
      const first = razorpayNow().pay(order, { created_at: ago(20) })
      expect(await check()).toMatchObject({
        fixed: 1,
        mismatches: 1,
        details: { confirmed: [first.id], duplicate: [later.id] },
      })
      expect([await orders(), await refunds()]).toEqual([1, ["duplicate_payment"]])
      expect(await check()).toEqual({ checked: 2, fixed: 0, mismatches: 0 })
      expect(await refunds()).toHaveLength(1)
    })

    it("T32: late money: a new order while the pieces are there, otherwise the money goes back", async () => {
      const container = getContainer()
      const now = new Date(Date.now() + 61 * 60_000)
      const [good, sold] = [await atRazorpay(), await atRazorpay()]
      await expireHolds(container, { now: new Date(Date.now() + 16 * 60_000) })
      expect(await closeUnpaidOrders(container, { now })).toBe(2)
      const first = razorpayNow().pay(good.order, { created_at: ago(30) })
      expect((await check())?.details).toEqual({ confirmed: [first.id] })
      await setStock(container, shop().variantId, 1)
      const second = razorpayNow().pay(sold.order, { created_at: ago(30) })
      expect((await check())?.details).toEqual({ sold_out: [second.id] })
      expect([await orders(), await refunds()]).toEqual([1, ["paid_but_sold"]])
    })

    it("T31, T32: no message, and the order was closed before its money showed up: the list of 24 hours, read every hour, makes the order", async () => {
      const container = getContainer()
      // The bank took hours. The shop asked at 21 and at 62 minutes and closed the order
      const slow = await atRazorpay()
      const late = razorpayNow().pay(slow.order, { status: "authorized", created_at: ago(150) })
      await expireHolds(container, { now: new Date(Date.now() + 21 * 60_000) })
      const closing = { now: new Date(Date.now() + 62 * 60_000) }
      expect(await closeUnpaidOrders(container, closing)).toBe(1)
      late.status = "captured"
      // The cart was changed, and Pay tapped again. The customer paid in the first window
      const changed = await atRazorpay()
      const [line] = await sql<{ id: string }>("select id from cart_line_item where cart_id = ?", [
        changed.cart,
      ])
      const more = { quantity: 2 }
      const path = `POST /store/carts/${changed.cart}/line-items/${line?.id}`
      expect((await send(path, {}, more)).status).toBe(200)
      expect((await startPaying(changed.cart)).status).toBe(200)
      const first = razorpayNow().pay(changed.order, { created_at: ago(140) })
      const closed = await sql(
        "select h.id from checkout_hold h join checkout_attempt a on a.hold_id = h.id where h.status = 'closed' and a.gateway_order_id in (?, ?)",
        [slow.order, changed.order],
      )
      expect(closed).toHaveLength(2)

      // The job itself. Three times an hour it reads 2 hours, and once 24
      const minute = jest.spyOn(Date.prototype, "getUTCMinutes").mockReturnValue(20)
      await reconcileEveryQuarter(container)
      expect(await orders()).toBe(0)
      minute.mockReturnValue(5)
      await reconcileEveryQuarter(container)
      minute.mockRestore()
      expect(await orders()).toBe(2)
      expect(await refunds()).toEqual([])
      expect((await runs("payments")).at(-1)?.details).toEqual({ confirmed: [late.id, first.id] })
    })

    it("money the shop doesn't know, and one payment that can't be worked on, don't stop the others", async () => {
      const [broken, fine] = [await atRazorpay(), await atRazorpay()]
      const [odd, bad, good] = [
        razorpayNow().pay("order_Foreign1", { amount: 500, created_at: ago(40) }),
        razorpayNow().pay(broken.order, { created_at: ago(30) }),
        razorpayNow().pay(fine.order, { created_at: ago(20) }),
      ]
      await sql(`create function stop_it() returns trigger language plpgsql as $$ begin
        if new.payment_id = '${bad.id}' then raise exception 'test: out of order'; end if; return new; end $$`)
      await sql(
        "create trigger stop_it before insert on gateway_payment for each row execute function stop_it()",
      )
      expect(await check()).toEqual({
        checked: 3,
        fixed: 1,
        mismatches: 2,
        details: { unknown: [odd.id], error: [bad.id], confirmed: [good.id] },
      })
      expect(alerts()).toHaveBeenCalledWith(alertWith("reconciliation:payments:error"))
      await sql("drop trigger stop_it on gateway_payment")
      await sql("drop function stop_it()")
      // The odd one is on the list for a person, once
      expect((await check())?.details).toEqual({ confirmed: [bad.id] })
      expect(await sql("select reference from checkout_exception")).toEqual([{ reference: odd.id }])
    })

    it("Razorpay doesn't answer: the run counts as failed, and after an hour the owner hears of it", async () => {
      razorpayNow().before = async () => {
        throw new Error("offline, secret-token-123")
      }
      for (let i = 0; i < 3; i += 1) expect(await check()).toBeNull()
      expect(alerts()).not.toHaveBeenCalled()
      expect(await check()).toBeNull()
      expect(alerts()).toHaveBeenCalledWith(alertWith("reconciliation:payments"))
      const [failed] = await runs("payments")
      expect(failed).toMatchObject({ status: "failed", checked: 0 })
      expect(failed?.error).toMatch(/no answer/)
      expect(failed?.error).not.toContain("secret-token")
    })

    it("one run at a time, also from two processes; a run that was cut off doesn't block for long", async () => {
      const container = getContainer()
      const { order } = await atRazorpay()
      razorpayNow().pay(order, { created_at: ago(20) })
      const both = await Promise.all([check(), check()])
      expect(both.filter(Boolean)).toHaveLength(1)
      expect(await orders()).toBe(1)

      await sql(
        "insert into reconciliation_run (id, kind, created_at) values ('rrun_old', 'payments', now() - interval '29 minutes')",
      )
      expect(await check()).toBeNull()
      await sql(
        "update reconciliation_run set created_at = now() - interval '31 minutes' where id = 'rrun_old'",
      )
      expect(await check()).not.toBeNull()
      const [old] = await sql("select status, error from reconciliation_run where id = 'rrun_old'")
      expect(old).toEqual({ status: "failed", error: "It was cut off" })
      // The log is kept for a year
      await sql(
        "update reconciliation_run set created_at = now() - interval '366 days' where id = 'rrun_old'",
      )
      expect(await forgetOldRuns(sqlFrom(container))).toBe(1)
    })

    it("N14: a wrong count of reserved pieces is corrected, and pieces of an ended payment are freed", async () => {
      const container = getContainer()
      await atRazorpay(2)
      expect(await reconcileStock(container)).toMatchObject({ fixed: 0, mismatches: 0 })
      const level = async () => {
        const { counter, promised, stocked } = await stockOf(container, shop().variantId)
        return { counter, promised, stocked }
      }
      const before = await level()
      await sql(
        `update inventory_level set reserved_quantity = 7, raw_reserved_quantity = '{"value": "7", "precision": 20}'`,
      )
      expect((await reconcileStock(container))?.fixed).toBe(1)
      expect(await level()).toEqual(before)
      const [raw] = await sql("select raw_reserved_quantity as raw from inventory_level")
      expect(raw).toEqual({ raw: { value: "2", precision: 20 } })
      expect(alerts()).toHaveBeenCalledWith(alertWith("stock:corrected"))
      // Medusa goes on counting from there
      const { cart } = await atRazorpay(1)
      expect(await level()).toMatchObject({ counter: 3, promised: 3 })

      // As if a crash had left the hold's end written down, but not its pieces given back
      await sql(
        "update checkout_hold set status = 'expired', expires_at = now() - interval '20 minutes', released_at = now() - interval '10 minutes' where cart_id = ?",
        [cart],
      )
      const { fixed, details } = (await reconcileStock(container)) as never as {
        fixed: number
        details: { freed: string[] }
      }
      expect([fixed, details.freed.length]).toEqual([1, 1])
      expect(await level()).toEqual(before)
    })

    it("more pieces promised than there are: the owner is told what to count", async () => {
      const container = getContainer()
      await atRazorpay(2)
      await sql(
        `update inventory_level set stocked_quantity = 1, raw_stocked_quantity = '{"value": "1", "precision": 20}'`,
      )
      expect(await reconcileStock(container)).toMatchObject({
        fixed: 0,
        mismatches: 1,
        details: { short: [{ stock: 1, promised: 2 }] },
      })
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: "critical",
          details: expect.stringContaining("2 promised, 1 in stock"),
        }),
      )
    })

    it("the checks that wait for later phases run and write their row", async () => {
      await reconcileHourly(getContainer())
      await reconcileNightly(getContainer())
      const rows = await sql<{ kind: string }>(
        "select kind from reconciliation_run where status = 'done' and mismatches = 0 order by kind",
      )
      expect(rows.map(({ kind }) => kind)).toEqual(
        [
          "cod_remittance",
          "disputes",
          "payments_week",
          "refunds",
          "settlements",
          "shipments",
        ].sort(),
      )
      // Without keys nobody can have paid
      delete process.env.RAZORPAY_KEY_ID
      delete process.env.RAZORPAY_KEY_SECRET
      expect(await check()).toMatchObject({ checked: 0, details: { keys: "not set" } })
      expect(await recordRun(getContainer(), "refunds", () => Promise.reject(new Error("x")))).toBe(
        null,
      )
    })

    it("runbook 4: staff compare now, or look at one payment, and are told what it means", async () => {
      const { headers: staff } = await adminHeaders(getContainer())
      const { order } = await atRazorpay()
      const payment = razorpayNow().pay(order, { created_at: ago(20) })
      const look = async (payment_id: string) =>
        (await send("POST /admin/payment-checks", staff, { payment_id })).data.payment
      expect(await look(payment.id)).toEqual({
        payment_id: payment.id,
        result: "confirmed",
        order: expect.stringMatching(/^SJ\d+$/),
        explanation: "The payment has its order.",
      })
      const again = razorpayNow().pay(order, { created_at: ago(20) })
      expect(await look(again.id)).toMatchObject({ result: "duplicate" })
      expect(await look("pay_Nobody123")).toMatchObject({ result: "not_found", order: null })
      expect((await send("POST /admin/payment-checks", staff, { payment_id: "x" })).status).toBe(
        400,
      )

      const run = await send("POST /admin/reconciliation-runs", staff, { hours: 24 })
      expect(run.data.result).toEqual({ checked: 2, fixed: 0, mismatches: 0 })
      expect((await send("POST /admin/reconciliation-runs", staff, { hours: 200 })).status).toBe(
        400,
      )
      const list = await send("GET /admin/reconciliation-runs?kind=payments", staff)
      expect(list.data.reconciliation_runs).toMatchObject([{ status: "done", checked: 2 }])
      expect((await send("GET /admin/reconciliation-runs")).status).toBe(401)
      // The same through the normal way changes nothing
      expect(await confirmOrderFromPayment(getContainer(), payment.id, "webhook")).toBe("confirmed")
      expect(await orders()).toBe(1)
    })
  },
})
