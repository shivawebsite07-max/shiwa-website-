/// <reference types="jest" />
/** A piece sold across the counter (Task 6.8; AD-21, T24, T42, N15; docs/adr/0030). The race itself is in stock-race.spec.ts too. */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail } from "../helpers/login"
import { adminHeaders, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop } = shopVisitors(api, getContainer)
    const CODE = "SJ-NS-0901"
    let staff: Headers
    let userId: string
    let taps = 0
    beforeEach(async () => {
      const admin = await adminHeaders(getContainer())
      staff = admin.headers
      userId = admin.userId
    })
    const sell = (product_code: string, qty = 1, key = `tap-number-${(taps += 1)}`) =>
      send("POST /admin/counter-sales", staff, { product_code, qty, key })
    const stock = async () => {
      const { stocked, promised, counter } = await stockOf(getContainer(), shop().variantId)
      return { stocked, promised, counter }
    }
    const log = () =>
      sql("select sku, quantity, left_after, sold_by from counter_sale order by created_at")
    async function cartOf(quantity: number) {
      const items: [string, number][] = [[shop().variantId, quantity]]
      return payableCart(getContainer(), shop(), items, address(), { email: newEmail() })
    }

    it("T24: the stock drops at once, also online, and the sale is in the log for good", async () => {
      await setStock(getContainer(), shop().variantId, 3)
      const waiting = await cartOf(2)
      const { status, data } = await sell(` ${CODE.toLowerCase()} `, 2)
      expect(status).toBe(200)
      expect(data.counter_sale).toEqual({
        product_code: CODE,
        title: expect.any(String),
        qty: 2,
        remaining: 1,
      })
      expect(await stock()).toEqual({ stocked: 1, promised: 0, counter: 0 })
      // In a cart since before the sale
      const online = await startPaying(waiting)
      expect([online.status, online.data.type]).toEqual([409, "sold_out"])
      expect((await startPaying(await cartOf(1))).status).toBe(200)
      expect(await log()).toEqual([{ sku: CODE, quantity: 2, left_after: 1, sold_by: userId }])
      const list = await send("GET /admin/counter-sales", staff)
      expect(list.data.counter_sales).toMatchObject([{ sku: CODE, quantity: 2, sold_by: userId }])
      await expect(sql("delete from counter_sale")).rejects.toThrow("can not be changed or deleted")
      await expect(sql("update counter_sale set quantity = 1")).rejects.toThrow()
      // Medusa's second copy of the number says the same
      const [raw] = await sql("select raw_stocked_quantity as raw from inventory_level")
      expect(raw).toEqual({ raw: { value: "1", precision: 20 } })
    })

    it("N15: five taps with one key sell once; the key can't be used for something else", async () => {
      await setStock(getContainer(), shop().variantId, 5)
      const { fulfilled, rejected } = await runConcurrently(5, () => sell(CODE, 2, "the-same-tap"))
      expect(rejected).toEqual([])
      expect(fulfilled.map(({ data }) => data.counter_sale?.remaining)).toEqual([3, 3, 3, 3, 3])
      expect((await stock()).stocked).toBe(3)
      expect(await log()).toHaveLength(1)
      expect((await sell(CODE, 1, "the-same-tap")).status).toBe(400)
      expect((await stock()).stocked).toBe(3)
    })

    it("T42: a piece that somebody is paying for isn't sold, and staff hear until when", async () => {
      await setStock(getContainer(), shop().variantId, 1)
      expect((await startPaying(await cartOf(1))).status).toBe(200)
      const { status, data } = await sell(CODE)
      expect([status, data.type, data.remaining]).toEqual([409, "not_enough", 0])
      expect(data.message).toMatch(/being paid for online until \d\d:\d\d\.$/)
      expect(await stock()).toEqual({ stocked: 1, promised: 1, counter: 1 })
      expect(await log()).toEqual([])
    })

    it("T42: counter and website at the same moment, 10 times: only one of them gets it", async () => {
      for (let i = 0; i < 10; i += 1) {
        await setStock(getContainer(), shop().variantId, (await stock()).promised + 1)
        const cart = await cartOf(1)
        const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=cod`)).data
        const { fulfilled } = await runConcurrently(2, ({ index }) =>
          index === 0
            ? send(
                `POST /store/carts/${cart}/pay`,
                { "x-total-version": totals.version },
                { method: "cod" },
              )
            : sell(CODE),
        )
        expect(fulfilled.map(({ status }) => status).sort()).toEqual([200, 409])
        const now = await stock()
        expect(now.stocked).toBe(now.promised)
      }
    })

    it("sizes, unknown codes and wrong input are answered clearly", async () => {
      const several = sheetProduct("SJ-BG-0902")
      const id = await saveProduct(getContainer(), several)
      const variants = await variantIds(getContainer(), id)
      const { data } = await sell("SJ-BG-0902")
      expect(variants.length > 1 ? data.type : data.counter_sale.product_code).toBe(
        variants.length > 1 ? "choose_one" : "SJ-BG-0902",
      )
      expect((await sell("SJ-XX-0000")).status).toBe(404)
      for (const body of [
        { product_code: CODE, qty: 0, key: "abcdefgh" },
        { product_code: CODE, qty: 1.5, key: "abcdefgh" },
        { product_code: CODE, qty: 1 },
        { product_code: CODE, qty: 1, key: "abcdefgh", price: 5 },
      ]) {
        expect((await send("POST /admin/counter-sales", staff, body)).status).toBe(400)
      }
      const nobody = { product_code: CODE, qty: 1, key: "abcdefgh" }
      expect((await send("POST /admin/counter-sales", {}, nobody)).status).toBe(401)
    })

    it("AD-21: answers in less than 300 ms", async () => {
      await setStock(getContainer(), shop().variantId, 50)
      await sell(CODE)
      const times: number[] = []
      for (let i = 0; i < 15; i += 1) {
        const start = performance.now()
        expect((await sell(CODE)).status).toBe(200)
        times.push(performance.now() - start)
      }
      times.sort((a, b) => a - b)
      // The middle one: a busy test computer can always make one of them slow
      expect(times[7]).toBeLessThan(300)
      console.info(`counter sale: ${Math.round(times[7] ?? 0)} ms (middle of 15)`)
    })
  },
})
