/// <reference types="jest" />
/** The status machine, the history, the ledger and the invoice counter (Task 6.5; rules 5 and 6; PRD §10, §11; docs/adr/0028). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { inTransaction, sqlFrom, type Sql } from "../../src/lib/db"
import { letterId } from "../../src/lib/letter-id"
import { invoiceNumberText, reserveInvoiceNumber, writeLedger } from "../../src/orders/books"
import { MOVES, STATUSES, type OrderStatus } from "../../src/orders/moves"
import {
  canMove,
  historyOf,
  noteOrderToPay,
  orderOpsOf,
  OrderOpsService,
} from "../../src/orders/order-ops"
import { runConcurrently } from "../../tests/helpers/concurrency"

jest.setTimeout(120 * 1000)

const STAFF = { type: "user", id: "user_1" } as const

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const sql: Sql = (text, values = []) => sqlFrom(getContainer())(text, values)
    const move = (id: string, to: OrderStatus) =>
      inTransaction(getContainer(), (tx) =>
        OrderOpsService.transition(tx, id, to, { actor: STAFF, reason: "Test" }),
      )
    async function newOrder(method: "online" | "cod" = "online"): Promise<string> {
      const orderId = letterId("order")
      await noteOrderToPay(sqlFrom(getContainer()), {
        orderId,
        cartId: letterId("cart"),
        holdId: letterId("hold"),
        attemptId: letterId("att"),
        method,
      })
      return orderId
    }
    /** The shortest way from the start to each status */
    const WAY = new Map<OrderStatus, OrderStatus[]>([["pending_payment", []]])
    for (const [status, way] of WAY) {
      for (const next of MOVES[status]) if (!WAY.has(next)) WAY.set(next, [...way, next])
    }
    async function orderAt(status: OrderStatus): Promise<string> {
      const id = await newOrder()
      for (const step of WAY.get(status) as OrderStatus[]) await move(id, step)
      return id
    }

    it("every move of the list works and every other one is refused, by the code and by the database", async () => {
      expect([...WAY.keys()].sort()).toEqual([...STATUSES].sort())
      let allowed = 0
      for (const from of STATUSES) {
        const id = await orderAt(from)
        const now = await orderOpsOf(sqlFrom(getContainer()), id)
        expect(now?.status).toBe(from)
        if (!now) continue
        for (const to of STATUSES) {
          if (to === from) continue
          const fits = canMove(now, to)
          // Tried and undone, so that the order stays where it is
          const tried = async (work: (tx: Sql) => Promise<unknown>) => {
            try {
              await inTransaction(getContainer(), async (tx) => {
                await work(tx)
                throw new Error("undo")
              })
            } catch (error) {
              return (error as Error).message === "undo"
            }
            return true
          }
          const code = await tried((tx) =>
            OrderOpsService.transition(tx, id, to, { actor: STAFF, reason: null }),
          )
          const held = to === "on_hold" ? from : null
          const database = await tried((tx) =>
            tx("update order_ops set status = ?, held_from = ? where order_id = ?", [to, held, id]),
          )
          expect([from, to, code, database]).toEqual([from, to, fits, fits])
          if (fits) allowed += 1
        }
      }
      // "On hold" was reached from "paid" and only goes back there, so one move of the list is left out
      expect(allowed).toBe(Object.values(MOVES).flat().length - 1)
    })

    it("an order on hold goes back to where it came from, not further", async () => {
      const id = await newOrder("cod")
      for (const step of ["cod_placed", "cod_confirmed", "on_hold"] as const) await move(id, step)
      await expect(move(id, "paid")).rejects.toThrow("can't go from on_hold to paid")
      await expect(
        sql("update order_ops set status = 'paid', held_from = null where order_id = ?", [id]),
      ).rejects.toThrow("goes back to cod_confirmed")
      expect(await move(id, "cod_confirmed")).toBe(true)
    })

    it("the history says who, when and why, in one piece with the change, and can't be changed", async () => {
      const id = await orderAt("paid")
      // The same again changes nothing and adds no line
      expect(await move(id, "paid")).toBe(false)
      expect(await historyOf(sqlFrom(getContainer()), id)).toMatchObject([
        { from_status: null, to_status: "pending_payment", actor_type: "customer" },
        {
          from_status: "pending_payment",
          to_status: "paid",
          actor_type: "user",
          actor_id: "user_1",
          reason: "Test",
          created_at: expect.any(Date),
        },
      ])
      await sql(
        "update order_ops set status = 'packed', actor_type = 'system' where order_id = ?",
        [id],
      )
      expect(await historyOf(sqlFrom(getContainer()), id)).toHaveLength(3)
      for (const change of [
        "update order_ops_history set reason = 'Other'",
        "delete from order_ops_history",
        "delete from order_ops",
        "update order_ops set order_id = 'order_other'",
        "update order_ops set placed_at = null",
        "update order_ops set payment_method = 'cod'",
      ]) {
        await expect(sql(change)).rejects.toThrow(/can (not|only) be/)
      }
      for (const status of ["paid", "cod_placed", "closed"]) {
        await expect(
          sql(
            `insert into order_ops (id, order_id, cart_id, payment_method, status, review_reasons, actor_type)
             values ('ops_x', 'order_x', 'cart_x', 'online', ?, '[]', 'system')`,
            [status],
          ),
        ).rejects.toThrow("can not start as")
      }
    })

    it("two at the same moment: one moves the order, the other hears that it can't", async () => {
      const id = await orderAt("paid")
      const { fulfilled, rejected } = await runConcurrently(2, ({ index }) =>
        move(id, index === 0 ? "packed" : "cancelled"),
      )
      expect([fulfilled.length, rejected.length]).toEqual([1, 1])
      expect(await historyOf(sqlFrom(getContainer()), id)).toHaveLength(3)
      await expect(move("order_unknown", "paid")).rejects.toThrow("Order was not found")
    })

    it("AD-17: a check blocks packing until it is cleared, also past the code, and its reasons stay", async () => {
      const container = getContainer()
      const id = await newOrder("cod")
      await inTransaction(container, (tx) =>
        OrderOpsService.transition(tx, id, "cod_placed", {
          actor: { type: "customer" },
          review: ["first_cod"],
        }),
      )
      await move(id, "cod_confirmed")
      await expect(move(id, "packed")).rejects.toThrow("must be checked")
      await expect(
        sql("update order_ops set review_reasons = '[]' where order_id = ?", [id]),
      ).rejects.toThrow("can only be cleared")
      await inTransaction(container, (tx) => OrderOpsService.release(tx, id, "user_1", "Called"))
      expect(await move(id, "packed")).toBe(true)
      expect((await orderOpsOf(sqlFrom(container), id))?.reviewReasons).toEqual(["first_cod"])
    })

    it("the ledger takes each movement once and never changes a row", async () => {
      const db = sqlFrom(getContainer())
      const entry = {
        type: "payment_captured",
        amountPaise: 124_950,
        orderId: "order_1",
        reference: "pay_Fake000001",
        occurredAt: new Date(),
      } as const
      const { fulfilled } = await runConcurrently(5, () => writeLedger(db, entry))
      expect(fulfilled.filter(Boolean)).toHaveLength(1)
      for (const change of [
        "update money_ledger set amount_paise = 1",
        "update money_ledger set deleted_at = now()",
        "delete from money_ledger",
      ]) {
        await expect(sql(change)).rejects.toThrow("can not be changed or deleted")
      }
      const wrong = { ...entry, reference: "pay_Fake000002" }
      for (const amountPaise of [0, -1]) {
        await expect(writeLedger(db, { ...wrong, amountPaise })).rejects.toThrow(
          "money_ledger_direction",
        )
      }
      await expect(writeLedger(db, { ...wrong, amountPaise: 1.5 })).rejects.toThrow()
    })

    it("invoice numbers: one per order, a new series each April, and nobody can set or skip one", async () => {
      const container = getContainer()
      const take = (id: string, at: Date) =>
        inTransaction(container, (tx) => reserveInvoiceNumber(tx, id, at))
      const march = new Date("2027-03-31T18:29:59Z")
      const april = new Date("2027-03-31T18:30:00Z")
      const { fulfilled } = await runConcurrently(8, ({ index }) => take(`order_${index}`, march))
      // The first two of a year at the same moment must wait for each other, not fail
      for (let year = 30; year < 45; year += 1) {
        const at = new Date(`20${year}-06-01T00:00:00Z`)
        const first = await runConcurrently(4, ({ index }) => take(`order_${year}_${index}`, at))
        expect(first.rejected).toEqual([])
      }
      expect([...fulfilled].sort()).toEqual(
        Array.from({ length: 8 }, (_, i) => invoiceNumberText("26-27", i + 1)),
      )
      expect(await take("order_0", april)).toMatch(/^SJ\/26-27\//)
      expect(await take("order_new", april)).toBe("SJ/27-28/000001")
      // Taken and undone: the next one gets it
      await expect(
        inTransaction(container, async (tx) => {
          await reserveInvoiceNumber(tx, "order_failed", april)
          throw new Error("undo")
        }),
      ).rejects.toThrow("undo")
      expect(await take("order_next", april)).toBe("SJ/27-28/000002")
      for (const change of [
        "update invoice_series set last_number = 99",
        "delete from invoice_series",
        "insert into invoice_series (id, series, last_number) values ('iser_x', '30-31', 5)",
        "update invoice_number set number = 99",
        "delete from invoice_number",
      ]) {
        await expect(sql(change)).rejects.toThrow(/invoice_/)
      }
    })
  },
})
