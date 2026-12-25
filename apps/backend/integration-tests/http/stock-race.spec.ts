/// <reference types="jest" />
/**
 * Races for the last piece (Task 6.4; PRD §10; T07, T42, T12; N1, N2, N8, N9, N14 of docs/adr/0024), on real Postgres and Redis.
 */
import { Modules } from "@medusajs/framework/utils"
import {
  createOrderFulfillmentWorkflow,
  createOrderShipmentWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { findByCode, sellAtCounter } from "../../src/checkout/counter-sale"
import { expireHolds } from "../../src/checkout/expire-holds"
import { holdOfCart, keepHoldForPayment } from "../../src/checkout/holds"
import { sqlFrom } from "../../src/lib/db"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { keepForCounter, payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail } from "../helpers/login"
import { buy } from "../helpers/orders"
import { fakeRazorpay } from "../helpers/razorpay"
import { saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, address, shop } = shopVisitors(api, getContainer)
    let razorpay: ReturnType<typeof fakeRazorpay>
    beforeEach(() => {
      razorpay = fakeRazorpay()
    })
    afterEach(() => razorpay.stop())

    async function piece(code: string, stock = 1) {
      const sizes = [{ size: "Free size" as const, stock }]
      const id = await saveProduct(getContainer(), sheetProduct(code, { sizes }))
      return (await variantIds(getContainer(), id))[0] as string
    }
    const stock = (variant: string) => stockOf(getContainer(), variant)

    /** Many different customers with their carts, each looking at the total. A few at a time, so that making them is quick */
    async function customers(count: number, items: (index: number) => [string, number][]) {
      const ready: { cart: string; version: string }[] = []
      let next = 0
      const make = async () => {
        while (next < count) {
          const index = next++
          const cart = await payableCart(getContainer(), shop(), items(index), address(), {
            email: newEmail(),
          })
          const { data } = await send(`GET /store/carts/${cart}/totals?payment=online`)
          ready.push({ cart, version: data.totals.version })
        }
      }
      await Promise.all(Array.from({ length: 6 }, make))
      return ready
    }
    const pay = async ({ cart, version }: { cart: string; version: string }) => {
      const { status, data } = await send(
        `POST /store/carts/${cart}/pay`,
        { [TOTAL_VERSION_HEADER]: version },
        { method: "online" },
      )
      return status === 200 ? "held" : String(data.type)
    }
    const count = (answers: string[]) =>
      answers.reduce<Record<string, number>>(
        (sum, one) => ({ ...sum, [one]: (sum[one] ?? 0) + 1 }),
        {},
      )

    it("T07: 50 people pay for the last piece at once: one gets it, 49 hear 'sold out' before paying", async () => {
      const last = await piece("SJ-RG-6501", 1)
      const people = await customers(50, () => [[last, 1]])
      const { fulfilled, rejected } = await runConcurrently(
        50,
        ({ index }) => pay(people[index] as never),
        { timeoutMs: 60_000 },
      )
      expect(rejected).toEqual([])
      expect(count(fulfilled)).toEqual({ held: 1, sold_out: 49 })
      expect(await stock(last)).toMatchObject({ stocked: 1, promised: 1, counter: 1 })
      // Nobody else got as far as Razorpay, and nothing is left behind
      expect(razorpay.orders.size).toBe(1)
      expect(await sql("select status from checkout_hold")).toEqual([{ status: "active" }])
    })

    it("N2: 50 carts with the same two pieces in mixed order never block each other", async () => {
      const [a, b] = [await piece("SJ-RG-6502", 20), await piece("SJ-NS-6503", 15)]
      const people = await customers(50, (index) =>
        index % 2
          ? [
              [a, 1],
              [b, 1],
            ]
          : [
              [b, 1],
              [a, 1],
            ],
      )
      const { fulfilled, rejected } = await runConcurrently(
        50,
        ({ index }) => pay(people[index] as never),
        { timeoutMs: 60_000 },
      )
      expect(rejected).toEqual([])
      const seen = count(fulfilled)
      // Whoever waited too long may be told to try again, but nobody gets half a cart and nothing is sold twice
      const held = seen.held ?? 0
      expect(held + (seen.sold_out ?? 0) + (seen.busy ?? 0)).toBe(50)
      expect(held).toBeGreaterThan(0)
      expect(held).toBeLessThanOrEqual(15)
      expect((await stock(a)).promised).toBe(held)
      expect((await stock(b)).promised).toBe(held)
      if (!seen.busy) expect(held).toBe(15)
    })

    let sales = 0
    async function sell(code: string, quantity: number) {
      const [piece] = await findByCode(sqlFrom(getContainer()), code)
      const sale = { piece: piece as NonNullable<typeof piece>, quantity, by: "test" }
      return sellAtCounter(getContainer(), { ...sale, key: `test-sale-${(sales += 1)}` })
    }

    it("T42: the counter and the website want the last piece: exactly one gets it, 20 times", async () => {
      const last = await piece("SJ-RG-6504", 1)
      const people = await customers(20, () => [[last, 1]])
      let atCounter = 0
      for (const person of people) {
        const { fulfilled, rejected } = await runConcurrently(2, async ({ index }) => {
          if (index === 0) return pay(person)
          return (await sell("SJ-RG-6504", 1)).sold ? "counter" : "no"
        })
        expect(rejected).toEqual([])
        expect([
          ["held", "no"],
          ["sold_out", "counter"],
        ]).toContainEqual(fulfilled)
        const now = await stock(last)
        if (fulfilled[1] === "counter") {
          atCounter += 1
          expect(now).toMatchObject({ stocked: 0, promised: 0 })
          await setStock(getContainer(), last, 1)
        } else {
          expect(now).toMatchObject({ stocked: 1, promised: 1 })
          await expireHolds(getContainer(), { now: new Date(Date.now() + 16 * 60_000) })
        }
      }
      expect(atCounter).toBeGreaterThanOrEqual(0)
    })

    it("T42: the counter hears that somebody is paying, and may sell the reserve of a bestseller", async () => {
      const last = await piece("SJ-RG-6505", 2)
      await keepForCounter(getContainer(), last, 1)
      const [one] = await customers(1, () => [[last, 1]])
      expect(await pay(one as never)).toBe("held")
      expect(await sell("SJ-RG-6505", 2)).toEqual({
        sold: false,
        left: 1,
        paying_until: expect.any(Date),
      })
      expect(await sell("SJ-RG-6505", 1)).toEqual({ sold: true, left: 0 })
      expect(await sell("SJ-RG-6505", 1)).toMatchObject({ sold: false, left: 0 })
      await expect(sell("SJ-RG-6505", 0)).rejects.toThrow()
      await expect(sell("SJ-RG-6505", 1.5)).rejects.toThrow()
      expect(await stock(last)).toMatchObject({ stocked: 1, promised: 1 })
    })

    it("N8: a payment arrives at the moment the hold ends: the piece is kept for it, or given back, never both", async () => {
      const last = await piece("SJ-RG-6506", 1)
      const people = await customers(25, () => [[last, 1]])
      const late = () => ({ now: new Date(Date.now() + 16 * 60_000) })
      for (const person of people) {
        expect(await pay(person)).toBe("held")
        const hold = await holdOfCart(sqlFrom(getContainer()), person.cart)
        const { fulfilled, rejected } = await runConcurrently(3, async ({ index }) =>
          index === 0
            ? keepHoldForPayment(getContainer(), hold?.id as string)
            : String(await expireHolds(getContainer(), late())),
        )
        expect(rejected).toEqual([])
        expect(fulfilled[0]).toBe("kept")
        await expireHolds(getContainer(), late())
        // The payment always wins: the piece is reserved exactly once
        expect(await stock(last)).toMatchObject({ stocked: 1, promised: 1, counter: 1 })
        const { status } = (await holdOfCart(sqlFrom(getContainer()), person.cart)) ?? {}
        expect(status).toBe("confirming")
        // For the next round: the piece goes back
        await sql("update checkout_hold set status = 'closed'")
        await sql(
          "update checkout_hold set check_at = null, updated_at = now() - interval '1 minute'",
        )
        await expireHolds(getContainer())
        expect((await stock(last)).promised).toBe(0)
      }
    })

    it("N1: the lock in the database is enough alone, without Redis (rule 5)", async () => {
      const last = await piece("SJ-RG-6507", 3)
      const { item, location } = await stock(last)
      const inventory = getContainer().resolve(Modules.INVENTORY)
      const reserve = (index: number) =>
        inventory.createReservationItems({
          line_item_id: `line_${index}`,
          inventory_item_id: item,
          location_id: location,
          quantity: 1,
        })
      const { fulfilled, rejected } = await runConcurrently(50, ({ index }) => reserve(index))
      expect([fulfilled.length, rejected.length]).toEqual([3, 47])
      expect((await stock(last)).promised).toBe(3)

      const refused = (text: string, values: string[] = []) =>
        sql(text, values).then(
          () => "",
          (error: Error) => error.message,
        )
      const add = (place: string, more = false) =>
        refused(
          `insert into reservation_item (id, line_item_id, location_id, quantity, raw_quantity, inventory_item_id, allow_backorder)
           values ('resitem_x', 'line_x', ?, 1, '{"value":"1"}', ?, ${more})`,
          [place, item],
        )
      expect(await add(location)).toContain("SHOP_SOLD_OUT")
      expect(await add("sloc_unknown")).toContain("SHOP_NO_STOCK_ROW")
      // Made to order may go above the stock, but can't be turned into a normal one
      expect(await add(location, true)).toBe("")
      expect(
        await refused("update reservation_item set allow_backorder = false where id = 'resitem_x'"),
      ).toContain("SHOP_SOLD_OUT")
      expect(
        await refused(
          "update reservation_item set quantity = 2 where line_item_id like 'line_%' and id <> 'resitem_x'",
        ),
      ).toContain("SHOP_SOLD_OUT")
      expect(await refused("update inventory_level set stocked_quantity = -1")).toContain(
        "inventory_level_stock_not_negative",
      )
      // The owner may lower the stock below what is promised; giving pieces back always works, promising more doesn't
      expect(await refused("update inventory_level set stocked_quantity = 1")).toBe("")
      await inventory.deleteReservationItemsByLineItem(
        fulfilled.map((made) => (made as { line_item_id: string }).line_item_id).slice(0, 1),
      )
      expect(await add(location)).not.toBe("")
    })

    it("N9: the last piece can still be packed and shipped with the lock in place", async () => {
      const last = await piece("SJ-RG-6508", 1)
      const { orderId } = await buy(
        getContainer(),
        { ...shop(), variantId: last },
        { email: "buyer@example.com", address: address() },
      )
      expect(await stock(last)).toMatchObject({ stocked: 1, promised: 1 })
      const [line] = await sql<{ id: string }>(
        "select item_id as id from order_item where order_id = ?",
        [orderId],
      )
      const { result } = await createOrderFulfillmentWorkflow(getContainer()).run({
        input: { order_id: orderId, items: [{ id: line?.id as string, quantity: 1 }] },
      })
      expect(await stock(last)).toMatchObject({ stocked: 0, promised: 0, counter: 0 })
      await createOrderShipmentWorkflow(getContainer()).run({
        input: {
          order_id: orderId,
          fulfillment_id: result.id,
          items: [{ id: line?.id as string, quantity: 1 }],
        },
      })
      expect(await stock(last)).toMatchObject({ stocked: 0, promised: 0, counter: 0 })
    })

    it("N14: a new, empty database gets the lock from the migrations", async () => {
      const triggers = await sql<{ name: string }>(
        `select tgname as name from pg_trigger where not tgisinternal and tgenabled = 'O'
           and tgrelid in ('reservation_item'::regclass, 'checkout_hold'::regclass, 'checkout_hold_line'::regclass) order by 1`,
      )
      expect(triggers.map(({ name }) => name)).toEqual([
        "checkout_hold_line_rules",
        "checkout_hold_rules",
        "reservation_within_stock",
      ])
    })
  },
})
