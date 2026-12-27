/// <reference types="jest" />
/** The ledger and what each payment still holds (Task 7.1; PRD §10, §11, §18; rule 5; docs/adr/0034). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { creditBalance, orderMoney } from "../../src/ledger/queries"
import { balanceOf, leftOf, LedgerService, TooMuchBack } from "../../src/ledger/service"
import { DIRECTIONS, LEDGER_TYPES } from "../../src/ledger/types"
import { inTransaction, sqlFrom, type Sql } from "../../src/lib/db"
import ledgerBefore from "../../src/migration-scripts/ledger-before-task-7-1"
import { checkCodRemittance } from "../../src/reconciliation/cod-remittance"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { fullCart, moveTo, payFor } from "../helpers/orders"
import { adminHeaders } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

const NOW = new Date()
const CAPTURE = {
  paymentId: "pay_Fake000001",
  orderId: null,
  amountPaise: 1_000_00,
  occurredAt: NOW,
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, alerts } = shopVisitors(api, getContainer)
    const tx = <T>(work: (sql: Sql) => Promise<T>) => inTransaction(getContainer(), work)
    const capture = (change: Partial<typeof CAPTURE> = {}) =>
      tx((s) => LedgerService.capture(s, { ...CAPTURE, ...change }))
    const balance = async (id = CAPTURE.paymentId) => {
      const row = await balanceOf(sqlFrom(getContainer()), id)
      return row && [row.captured, row.pending, row.refunded, row.credited]
    }
    const rows = async () => (await sql("select 1 from money_ledger")).length
    const owner = async () => {
      const { headers, userId } = await adminHeaders(getContainer())
      return {
        userId,
        call: (route: string, data?: unknown) => send(route, headers, data),
      }
    }
    /** A cash order that has reached its customer. Gives what the courier collected. */
    async function deliveredForCash() {
      const cart = await payableCart(
        getContainer(),
        shop(),
        [[shop().variantId, 1]],
        address(newPhone()),
        { email: newEmail() },
      )
      const { data } = await startPaying(cart, {}, "cod")
      const { id } = data.payment.order as { id: string }
      const steps = ["cod_confirmed", "packed", "shipped", "out_for_delivery", "delivered"] as const
      await moveTo(getContainer(), id, steps)
      const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=cod`)).data
      const [row] = await sql<{ paise: number }>(
        "select captured_paise::float8 as paise from payment_balance where payment_id = ?",
        [`cod:${id}`],
      )
      return { id, paise: row?.paise as number, totals }
    }

    it("takes each movement once, whoever writes it at the same time, and never changes a row", async () => {
      const { fulfilled, rejected } = await runConcurrently(5, () => capture())
      expect(rejected).toEqual([])
      expect(fulfilled.filter(Boolean)).toHaveLength(1)
      expect([await rows(), await balance()]).toEqual([1, [1_000_00, 0, 0, 0]])
      for (const change of [
        "update money_ledger set amount_paise = 1",
        "update money_ledger set deleted_at = now()",
        "delete from money_ledger",
        "truncate money_ledger",
      ]) {
        await expect(sql(change)).rejects.toThrow("can not be changed or deleted")
      }
      await expect(sql("delete from payment_balance")).rejects.toThrow("can not be deleted")
      await expect(sql("truncate payment_balance")).rejects.toThrow("can not be deleted")
      await expect(sql("update payment_balance set captured_paise = 200000")).rejects.toThrow(
        "what was paid can not be changed",
      )
      for (const amountPaise of [0, -1, 1.5]) {
        await expect(capture({ paymentId: "pay_Fake000002", amountPaise })).rejects.toThrow()
      }
      expect(await rows()).toBe(1)
    })

    it("the database knows the same kinds and directions as the code", async () => {
      const insert = (type: string, direction: string) =>
        tx(async (s) => {
          await s(
            `insert into money_ledger (id, type, direction, amount_paise, order_id, payment_id, customer_id, reference, created_by, reason, occurred_at)
             values ('x', ?, ?, 1, 'o', 'p', 'c', 'r', 'system', 'why', now())`,
            [type, direction],
          )
          throw new Error("undo")
        }).then(
          () => "",
          (error: Error) => error.message,
        )
      for (const type of LEDGER_TYPES) {
        const usual = DIRECTIONS[type]
        for (const direction of ["+", "-"]) {
          const right = usual === null || usual === direction
          expect([type, direction, await insert(type, direction)]).toEqual([
            type,
            direction,
            right ? "undo" : expect.stringContaining("money_ledger_direction"),
          ])
        }
      }
      expect(await insert("gift", "-")).toContain("money_ledger_type_check")
      expect(await insert("adjustment", "?")).toContain("money_ledger_direction")
    })

    it("each kind names what it is about, and an adjustment says why", async () => {
      const post = (entry: object) =>
        tx((s) =>
          LedgerService.post(s, {
            amountPaise: 1,
            reference: "ref_1",
            occurredAt: NOW,
            ...entry,
          } as never),
        )
      await expect(post({ type: "store_credit_used" })).rejects.toThrow("money_ledger_about")
      await expect(post({ type: "cod_remitted" })).rejects.toThrow("money_ledger_about")
      await expect(post({ type: "adjustment", direction: "+" })).rejects.toThrow(
        "money_ledger_reason",
      )
      await expect(post({ type: "adjustment", reason: "Test" })).rejects.toThrow("direction")
      expect(await rows()).toBe(0)
    })

    it("T36: refunds and credit together never exceed what was paid, also at the same moment", async () => {
      await capture()
      const part = { paymentId: CAPTURE.paymentId, amountPaise: 300_00 }
      const { fulfilled, rejected } = await runConcurrently(8, () =>
        tx((s) => LedgerService.holdRefund(s, part)),
      )
      expect([fulfilled.length, rejected.length]).toEqual([3, 5])
      expect(rejected.every((error) => error instanceof TooMuchBack)).toBe(true)
      expect(await balance()).toEqual([1_000_00, 900_00, 0, 0])

      const refund = {
        ...part,
        orderId: null,
        reference: "rfnd_Fake000001",
        occurredAt: NOW,
        held: true,
      }
      expect(await tx((s) => LedgerService.refunded(s, refund))).toBe(true)
      expect(await tx((s) => LedgerService.refunded(s, refund))).toBe(false)
      await tx((s) => LedgerService.releaseRefund(s, part))
      expect(await balance()).toEqual([1_000_00, 300_00, 300_00, 0])

      const credit = {
        customerId: "cus_1",
        paymentId: CAPTURE.paymentId,
        reference: "credit_1",
        occurredAt: NOW,
      }
      await expect(
        tx((s) => LedgerService.issueCredit(s, { ...credit, amountPaise: 500_00 })),
      ).rejects.toThrow(TooMuchBack)
      expect(
        await tx((s) => LedgerService.issueCredit(s, { ...credit, amountPaise: 400_00 })),
      ).toBe(true)
      expect(await balance()).toEqual([1_000_00, 300_00, 300_00, 400_00])
      expect(leftOf((await balanceOf(sqlFrom(getContainer()), CAPTURE.paymentId)) as never)).toBe(0)
      expect(await creditBalance(sqlFrom(getContainer()), "cus_1")).toBe(400_00)
      // More can't be released than was held, and a refund can't be undone
      for (let i = 0; i < 2; i++) {
        const release = tx((s) => LedgerService.releaseRefund(s, part))
        await (i === 0 ? release : expect(release).rejects.toThrow("payment_balance_amounts"))
      }
      await expect(sql("update payment_balance set refunded_paise = 0")).rejects.toThrow(
        "taken back",
      )
      await expect(
        tx((s) => LedgerService.holdRefund(s, { ...part, paymentId: "pay_Unknown01" })),
      ).rejects.toThrow("isn't in the ledger")
    })

    it("a paid order: its row, its balance and its sum, seen by the staff", async () => {
      const { cartId } = await fullCart(getContainer(), shop(), { address: address() })
      const { orderId, paymentId } = await payFor(getContainer(), cartId)
      const { call } = await owner()
      const { data } = await call(`GET /admin/order-ops/${orderId}`)
      const [row] = data.order.ledger
      expect(row).toMatchObject({ type: "payment_captured", direction: "+", reference: paymentId })
      const money = await orderMoney(sqlFrom(getContainer()), orderId)
      expect(money).toEqual({
        sums: { payment_captured: row.amount_paise },
        net_paise: row.amount_paise,
        courier_owes_paise: 0,
      })
      expect(await balance(paymentId)).toEqual([row.amount_paise, 0, 0, 0])
      const { data: list } = await call(`GET /admin/ledger?order_id=${orderId}`)
      expect(list.ledger).toHaveLength(1)
    })

    it("cash from the courier: owed at delivery, paid out by a list, late ones are reported", async () => {
      const [one, two] = [await deliveredForCash(), await deliveredForCash()]
      expect(one.paise).toBeGreaterThan(0)
      const money = (id: string) => orderMoney(sqlFrom(getContainer()), id)
      expect((await money(one.id)).courier_owes_paise).toBe(one.paise)
      expect(await checkCodRemittance(getContainer())).toMatchObject({ checked: 2, mismatches: 0 })

      const { call, userId } = await owner()
      const path = "POST /admin/ledger/cod-remittances"
      const list = (utr: string, ...orders: [string, number][]) => ({
        utr,
        received_at: NOW.toISOString(),
        orders: orders.map(([order_id, amount_paise]) => ({ order_id, amount_paise })),
      })
      // One wrong line: nothing of the list is written
      for (const wrong of [
        list("UTR0001", [one.id, one.paise], [two.id, two.paise + 1]),
        list("UTR0001", [one.id, one.paise], ["order_unknown", 100]),
      ]) {
        expect((await call(path, wrong)).status).toBe(400)
      }
      const twice = list("UTR0001", [one.id, 1], [one.id, 2])
      expect((await call(path, twice)).status).toBe(400)
      expect((await money(one.id)).courier_owes_paise).toBe(one.paise)

      const right = list("UTR0001", [one.id, one.paise], [two.id, two.paise - 100])
      const { fulfilled } = await runConcurrently(3, () => call(path, right))
      expect(fulfilled.map(({ status }) => status)).toEqual([200, 200, 200])
      expect(fulfilled.map(({ data }) => data.added).sort()).toEqual([0, 0, 2])
      expect((await call(path, list("UTR0001", [one.id, 5]))).status).toBe(400)
      expect((await money(one.id)).courier_owes_paise).toBe(0)
      expect((await money(two.id)).courier_owes_paise).toBe(100)
      // Moving cash from the courier to the bank earns nothing
      expect((await money(one.id)).net_paise).toBe(one.paise)

      // A wrong amount is taken back with a row the other way, once, and then written again
      const [row] = await sql<{ id: string; by: string }>(
        "select id, created_by_id as by from money_ledger where type = 'cod_remitted' and order_id = ?",
        [two.id],
      )
      expect(row?.by).toBe(userId)
      const back = `POST /admin/ledger/${row?.id}/reverse`
      expect((await call(back, {})).status).toBe(400)
      expect((await call(back, { reason: "Wrong amount" })).data).toEqual({ added: true })
      expect((await call(back, { reason: "Wrong amount" })).data).toEqual({ added: false })
      expect((await money(two.id)).courier_owes_paise).toBe(two.paise)
      expect((await call("POST /admin/ledger/mled_x/reverse", { reason: "Test" })).status).toBe(404)
      const half = list("UTR0001", [two.id, two.paise - 300])
      expect((await call(path, half)).data).toEqual({ added: 1 })
      expect((await call(path, half)).data).toEqual({ added: 0 })

      // 11 days later the rest is still missing
      const later = NOW.getTime() + 11 * 24 * 60 * 60 * 1000
      const clock = jest.spyOn(Date, "now").mockReturnValue(later)
      const found = await checkCodRemittance(getContainer())
      clock.mockRestore()
      expect(found).toMatchObject({
        checked: 2,
        mismatches: 1,
        details: { late: [{ order_id: two.id, owed_paise: 300 }] },
      })
      expect(alerts()).toHaveBeenCalledWith(expect.objectContaining({ key: "cod-remittance" }))
    })

    it("a correction must take back exactly one row", async () => {
      const fee = {
        type: "gateway_fee",
        amountPaise: 200,
        paymentId: "pay_1",
        occurredAt: NOW,
      } as const
      await tx((s) => LedgerService.post(s, { ...fee, reference: "pay_1" }))
      const [row] = await sql<{ id: string }>("select id from money_ledger")
      const insert = (direction: string, amount: string, reverses: string) =>
        sql(
          `insert into money_ledger (id, type, direction, amount_paise, payment_id, reference, created_by, reason, reverses, occurred_at)
           values ('x', 'gateway_fee', ?, ?, 'pay_1', 'r', 'system', 'why', ?, now())`,
          [direction, amount, reverses],
        )
      const id = row?.id as string
      for (const [direction, amount, first] of [
        ["+", "199", id],
        ["-", "200", id],
        ["+", "200", "mled_none"],
      ] as [string, string, string][]) {
        await expect(insert(direction, amount, first)).rejects.toThrow("take back exactly one row")
      }
      await insert("+", "200", id)
      await expect(insert("+", "200", "x")).rejects.toThrow("take back exactly one row")
      // The money of a payment goes back with a refund, not with a correction
      await capture()
      const [paid] = await sql<{ id: string }>(
        "select id from money_ledger where type = 'payment_captured'",
      )
      const by = { user: "user_1" }
      await expect(
        tx((s) => LedgerService.reverse(s, paid?.id as string, { by, reason: "Test" })),
      ).rejects.toThrow("adjustment")
    })

    it("adjustments, days and the month's sheet for the accountant, only for staff", async () => {
      const { call } = await owner()
      const adjustment = {
        key: "adjust-0001",
        direction: "-",
        amount_paise: 12_345,
        reason: '=1+1, "bank" fee',
      }
      const path = "POST /admin/ledger/adjustments"
      expect((await call(path, adjustment)).data).toEqual({ added: true })
      expect((await call(path, adjustment)).data).toEqual({ added: false })
      expect((await call(path, { ...adjustment, amount_paise: 1 })).status).toBe(400)
      expect((await call(path, { ...adjustment, key: "adjust-0002", reason: "" })).status).toBe(400)
      expect((await call(path, { ...adjustment, extra: 1 })).status).toBe(400)
      const about = { ...adjustment, key: "adjust-0003", order_id: "order_none" }
      expect((await call(path, about)).status).toBe(404)

      // 31 Dec, 23:00 in India is still December; an hour and a half later it is January
      await capture({ occurredAt: new Date("2025-12-31T17:30:00Z") })
      await capture({ paymentId: "pay_Fake000002", occurredAt: new Date("2025-12-31T19:00:00Z") })
      const days = async (from: string, to: string) =>
        (await call(`GET /admin/ledger/daily?from=${from}&to=${to}`)).data.daily_totals
      const sum = { type: "payment_captured", count: 1, paise: 1_000_00 }
      expect(await days("2025-12-31", "2025-12-31")).toEqual([{ day: "2025-12-31", ...sum }])
      expect(await days("2025-12-31", "2026-01-01")).toHaveLength(2)
      expect((await call("GET /admin/ledger/daily?from=2026-01-02&to=2026-01-01")).status).toBe(400)
      expect((await call("GET /admin/ledger/daily?from=2026-01-01&to=2026-12-31")).status).toBe(400)

      const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)
      const sheet = await call(`GET /admin/ledger/export?month=${month}`)
      expect(sheet.status).toBe(200)
      const lines = (sheet.data as string).split("\r\n")
      // Written this month, although it happened earlier
      expect(lines.filter((line) => line.includes(",payment_captured,1000.00,"))).toHaveLength(2)
      expect(sheet.data).toContain(`,adjustment,-123.45,`)
      expect(sheet.data).toContain(`"'=1+1, ""bank"" fee"`)
      expect(sheet.data).toContain("Sum,,payment_captured,2000.00")
      expect((await call("GET /admin/ledger/export?month=2025-12")).data).not.toContain("pay_Fake")
      expect((await call("GET /admin/ledger/export?month=2026-13")).status).toBe(400)
      for (const route of ["", "/daily?from=2026-01-01&to=2026-01-01", "/export?month=2026-01"]) {
        expect((await send(`GET /admin/ledger${route}`)).status).toBe(401)
      }
    })

    it("what happened before the ledger was complete is written once", async () => {
      const at = "2026-12-20T10:00:00Z"
      await sql(
        `insert into gateway_payment (id, provider, payment_id, gateway_order_id, amount_paise, currency, outcome, source, created_at)
         values ('gp_1', 'razorpay', 'pay_Old1', 'order_Old1', 50000, 'INR', 'unknown', 'webhook', ?), ('gp_2', 'razorpay', 'pay_Old2', 'order_Old2', 700, 'USD', 'mismatch', 'webhook', ?)`,
        [at, at],
      )
      // As the migration of Task 7.2 leaves a refund that was marked as sent before. No new one could start like this
      await sql("alter table refund_request disable trigger refund_request_rules")
      await sql(
        `insert into refund_request (id, key, type, approval, reason, provider, way, payment_id, amount_paise, computed_amount_paise, pieces, status, done_at, done_by, gateway_refund_id)
         values ('rfr_1', 'double-pay_Old1', 'auto_double_payment', 'none', 'duplicate_payment', 'razorpay', 'original', 'pay_Old1', 50000, 50000, '[]', 'completed', ?, 'user_1', 'rfnd_Old1')`,
        [at],
      )
      await sql("alter table refund_request enable trigger refund_request_rules")
      for (let i = 0; i < 2; i++) await ledgerBefore({ container: getContainer() })
      expect(
        await sql(
          "select type, reference, refund_id, created_by_id as by from money_ledger order by type",
        ),
      ).toEqual([
        { type: "payment_captured", reference: "pay_Old1", refund_id: null, by: null },
        { type: "refund", reference: "rfnd_Old1", refund_id: "rfr_1", by: "user_1" },
      ])
      expect(await balance("pay_Old1")).toEqual([50_000, 0, 50_000, 0])
    })
  },
})
