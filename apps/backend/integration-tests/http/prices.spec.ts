/// <reference types="jest" />
/** Price history and the prior price (Task 3.4; PD-04, OF-02). */
import {
  updateProductVariantsWorkflow,
  deletePriceListsWorkflow,
} from "@medusajs/medusa/core-flows"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { refreshProducts } from "../../src/catalogue/indexer"
import {
  findInflatedMrp,
  historyFor,
  syncPriceHistory,
  variantsWithDueSales,
} from "../../src/catalogue/price-history"
import { lowestPriceInPrevious30Days } from "../../src/catalogue/prior-price"
import scheduledSales from "../../src/jobs/scheduled-sales"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import {
  adminHeaders,
  createSale,
  eventually,
  refusal,
  saveProduct,
  seedShop,
  sheetProduct,
  variantIds,
} from "../helpers/shop"

jest.setTimeout(180 * 1000)

const DAY = 86_400_000
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    async function setUp() {
      const container = getContainer()
      const { key } = await seedShop(container)
      const productId = await saveProduct(
        container,
        sheetProduct("SJ-NS-0001", { name: "Haar", mrpPaise: 300_000, pricePaise: 249_900 }),
      )
      const [variantId] = await variantIds(container, productId)
      return { container, key, productId, variantId: variantId as string, sql: sqlFrom(container) }
    }
    type Shop = Awaited<ReturnType<typeof setUp>>

    const setPrice = ({ container, variantId }: Shop, amount: number) =>
      updateProductVariantsWorkflow(container).run({
        input: {
          product_variants: [{ id: variantId, prices: [{ amount, currency_code: "inr" }] }],
        },
      })
    const history = ({ sql, variantId }: Shop) =>
      sql<{ type: string; price: number; open: boolean; source: string }>(
        `select price_type as type, price_paise::float8 as price, valid_to is null as open, source
         from price_history where variant_id = ? order by valid_from, price_type`,
        [variantId],
      )
    /** Moves everything recorded so far into the past, as if the shop had been open that long. */
    const age = ({ sql }: Shop, days: number) =>
      sql(
        `update price_history set valid_from = valid_from - make_interval(days => ?),
           valid_to = valid_to - make_interval(days => ?)`,
        [days, days],
      )

    it("records every price change by itself, through the event queue", async () => {
      const shop = await setUp()
      expect(await history(shop)).toEqual([
        { type: "base", price: 249_900, open: true, source: "import" },
      ])
      await setPrice(shop, 2199)
      await eventually(async () =>
        expect(await history(shop)).toEqual([
          { type: "base", price: 249_900, open: false, source: "import" },
          { type: "base", price: 219_900, open: true, source: "system" },
        ]),
      )
      // Saving the same price again adds nothing, however often the sync runs
      await setPrice(shop, 2199)
      await Promise.all(
        Array.from({ length: 5 }, () => syncPriceHistory(shop.container, [shop.variantId])),
      )
      expect(await history(shop)).toHaveLength(2)
    })

    it("shows the prior price in every answer that shows a discount, and keeps it for the whole sale", async () => {
      const shop = await setUp()
      await age(shop, 40)
      const listId = await createSale(shop.container, [
        { variant_id: shop.variantId, amount: 1999 },
      ])
      const headers = { headers: { "x-publishable-api-key": shop.key } }
      const block = {
        price: 199_900,
        mrp: 300_000,
        discount_percent: 33,
        prior_price_30d: 249_900,
      }
      await eventually(async () => {
        const list = await api.get("/store/catalog/products", headers)
        expect(list.data.products[0]).toMatchObject(block)
        const page = await api.get("/store/catalog/products/haar-sj-ns-0001", headers)
        expect(page.data.product).toMatchObject({
          ...block,
          variants: [expect.objectContaining(block)],
        })
        const suggest = await api.get("/store/search?q=haar", headers)
        expect(suggest.data.products[0]).toMatchObject(block)
      })
      // 35 days into the sale the prior price is still the one from before it began
      const rows = (await historyFor(shop.sql, [shop.variantId])).get(shop.variantId) ?? []
      expect(lowestPriceInPrevious30Days(rows, new Date(Date.now() + 35 * DAY))).toBe(249_900)

      // Ending the sale brings the normal price back
      await deletePriceListsWorkflow(shop.container).run({ input: { ids: [listId] } })
      await eventually(async () => {
        const list = await api.get("/store/catalog/products", headers)
        expect(list.data.products[0].price).toBe(249_900)
      })
    })

    it("agrees with Medusa's own price calculation, with sales, overrides and future lists", async () => {
      const shop = await setUp()
      const { container, variantId, sql } = shop
      const ours = async () => {
        await refreshProducts(container, [shop.productId])
        const [row] = await sql<{ price: number }>(
          "select price_paise::float8 as price from catalogue_variant where variant_id = ?",
          [variantId],
        )
        return row?.price
      }
      const medusa = async () => {
        const [link] = await sql<{ id: string }>(
          "select price_set_id as id from product_variant_price_set where variant_id = ?",
          [variantId],
        )
        const [price] = await container
          .resolve(Modules.PRICING)
          .calculatePrices({ id: [link?.id as string] }, { context: { currency_code: "inr" } })
        return Math.round(Number(price?.calculated_amount) * 100)
      }
      expect(await ours()).toBe(await medusa())
      await createSale(container, [{ variant_id: variantId, amount: 1999 }])
      expect(await ours()).toBe(199_900)
      expect(await medusa()).toBe(199_900)
      // A "sale" dearer than the normal price is ignored by both; a future one too
      await createSale(container, [{ variant_id: variantId, amount: 2800 }])
      await createSale(container, [{ variant_id: variantId, amount: 999 }], {
        starts_at: minutesFromNow(60),
      })
      expect(await ours()).toBe(199_900)
      expect(await medusa()).toBe(199_900)
      await createSale(container, [{ variant_id: variantId, amount: 1500 }])
      expect(await ours()).toBe(150_000)
      expect(await medusa()).toBe(150_000)
    })

    it("notices a scheduled sale starting and ending, with the planned times", async () => {
      const shop = await setUp()
      await age(shop, 40)
      const listId = await createSale(
        shop.container,
        [{ variant_id: shop.variantId, amount: 1999 }],
        { starts_at: minutesFromNow(10), ends_at: minutesFromNow(20) },
      )
      await refreshProducts(shop.container, [shop.productId])
      expect(await history(shop)).toHaveLength(1)
      // The clock can't be moved in Postgres, so the plan is moved into the past instead. Under the lock of the
      // price sync, because the event queue may just be working on the new price list. Whole seconds: Medusa
      // stores times without microseconds.
      await inTransaction(shop.container, async (sql) => {
        await sql("select pg_advisory_xact_lock(hashtextextended('price_history', 0))")
        await sql(
          "update price set updated_at = now() - interval '1 day' where price_list_id = ?",
          [listId],
        )
        await sql(
          `update price_list set starts_at = date_trunc('second', now()) - interval '9 minutes',
             ends_at = date_trunc('second', now()) + interval '1 minute',
             updated_at = now() - interval '1 day' where id = ?`,
          [listId],
        )
      })
      await scheduledSales(shop.container)
      expect(await variantsWithDueSales(shop.sql, new Date())).toEqual([])
      const [sale] = await shop.sql<{ on_time: boolean; source: string }>(
        `select h.valid_from = pl.starts_at as on_time, h.source from price_history h
         join price_list pl on pl.id = h.price_list_id where h.price_type = 'sale'`,
      )
      expect(sale).toEqual({ on_time: true, source: "scheduled" })
      const listed = async () =>
        shop.sql(
          "select price_paise::float8 as price, prior_price_paise::float8 as prior, on_sale from catalogue_product",
        )
      expect(await listed()).toEqual([{ price: 199_900, prior: 249_900, on_sale: true }])

      await shop.sql(
        "update price_list set ends_at = date_trunc('second', now()) - interval '2 minutes' where id = ?",
        [listId],
      )
      expect(await variantsWithDueSales(shop.sql, new Date())).toEqual([shop.variantId])
      await scheduledSales(shop.container)
      expect(await listed()).toEqual([{ price: 249_900, prior: 199_900, on_sale: false }])
      const [ended] = await shop.sql<{ on_time: boolean }>(
        `select h.valid_to = pl.ends_at as on_time from price_history h
         join price_list pl on pl.id = h.price_list_id where h.price_type = 'sale'`,
      )
      expect(ended).toEqual({ on_time: true })
    })

    it("warns about a sale on a piece whose MRP was raised in the 30 days before", async () => {
      const shop = await setUp()
      const admin = await adminHeaders(shop.container)
      await saveProduct(
        shop.container,
        sheetProduct("SJ-NS-0001", { name: "Haar", mrpPaise: 400_000, pricePaise: 249_900 }),
      )
      const listId = await createSale(
        shop.container,
        [{ variant_id: shop.variantId, amount: 1999 }],
        { starts_at: minutesFromNow(24 * 60) },
      )
      const { data } = await api.get(`/admin/catalogue/inflated-mrp?price_list_id=${listId}`, admin)
      expect(data.warnings).toEqual([
        expect.objectContaining({
          product_code: "SJ-NS-0001",
          mrp: 400_000,
          lowest_mrp_30_days: 300_000,
        }),
      ])
      // A raise more than 30 days before the sale is fine
      await shop.sql(
        `update jewellery_mrp_history set valid_from = valid_from - interval '31 days',
           valid_to = valid_to - interval '31 days'`,
      )
      expect(await findInflatedMrp(shop.sql, listId)).toEqual([])
    })

    it("the database allows one open price per size and type, and no negative price", async () => {
      const { sql } = await setUp()
      const insert = (price: number) =>
        sql(
          `insert into price_history (id, variant_id, price_paise, price_type, valid_from, source)
           select 'x', variant_id, ?, 'base', now(), 'admin' from price_history limit 1`,
          [price],
        )
      expect(await refusal(insert(100))).toContain("IDX_price_history_open")
      expect(await refusal(insert(-1))).toContain("price_history_not_negative")
    })
  },
})
