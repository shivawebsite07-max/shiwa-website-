/// <reference types="jest" />
/** The admin and store routes around products (Tasks 3.1, 3.2, 3.4; T26 through the API). */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { sqlFrom } from "../../src/lib/db"
import nightlyCatalogueCheck from "../../src/jobs/nightly-catalogue-check"
import {
  adminHeaders,
  createSale,
  eventually,
  saveProduct,
  seedShop,
  sheetProduct,
  variantIds,
} from "../helpers/shop"

jest.setTimeout(180 * 1000)

/** Never throws for a 4xx answer, so tests can look at it. */
const quiet = { validateStatus: () => true }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    async function setUp() {
      const container = getContainer()
      const { key } = await seedShop(container)
      const admin = await adminHeaders(container)
      return {
        container,
        userId: admin.userId,
        admin: { headers: admin.headers, ...quiet },
        store: { headers: { "x-publishable-api-key": key }, ...quiet },
      }
    }

    const details = {
      product_code: "SJ-NS-0007",
      variant_group: null,
      styles: ["Rajwadi"],
      occasions: ["Festive"],
      finish_plating: "Gold plated",
      base_metal: "Brass alloy",
      stones: ["Kundan"],
      colours: ["Red"],
      set_contents: "1 necklace",
      net_quantity_text: "1 piece",
      weight_dg: 500,
      dimensions_text: null,
      closure: null,
      anti_tarnish: false,
      country_of_origin_code: "IN",
      maker_importer_name_address: "Fake Maker, 1 Test Road, New Delhi 110001",
      hsn: "7117",
      gst_rate_bp: 300,
      disclosure_line: "Gold-plated imitation jewellery. Not real gold.",
      returnable: true,
      made_to_order_days: null,
      video_url: null,
      care_notes: "Keep dry.",
      seo_title: null,
      seo_description: null,
      is_real_metal: false,
      is_bestseller: false,
      featured_rank: null,
      stock_buffer: null,
    }

    it("saves the details of a product made by hand, and puts the code in its address and SKU", async () => {
      const { container, admin, store, userId } = await setUp()
      const { result } = await createProductsWorkflow(container).run({
        input: {
          products: [
            {
              title: "Hand made necklace",
              status: "published",
              options: [{ title: "Size", values: ["Free size"] }],
              variants: [
                {
                  title: "Free size",
                  options: { Size: "Free size" },
                  prices: [{ amount: 999, currency_code: "inr" }],
                },
              ],
            },
          ],
        },
      })
      const id = result[0]?.id as string
      const url = `/admin/products/${id}/jewellery`
      expect((await api.get(url, quiet)).status).toBe(401)
      const before = await api.get(url, admin)
      expect(before.data).toMatchObject({ details: null, variants: [{ price_paise: 99_900 }] })
      const variant_id = before.data.variants[0].id
      const variants = [
        { variant_id, size: "Free size", colour: null, mrp_paise: 149_900, weight_dg: null },
      ]

      // Wrong input: unknown fields, a banned claim, real metal, an MRP below the price
      const wrong = [
        { details: { ...details, surprise: 1 }, variants },
        { details: { ...details, set_contents: "1 real gold necklace" }, variants },
        { details: { ...details, is_real_metal: true }, variants },
        { details, variants: [{ ...variants[0], mrp_paise: 99_800 }] },
        { details, variants: [] },
      ]
      for (const body of wrong) expect((await api.post(url, body, admin)).status).toBe(400)
      expect((await api.get(url, admin)).data.details).toBeNull()

      const saved = await api.post(url, { details, variants }, admin)
      expect(saved.status).toBe(200)
      expect(saved.data).toMatchObject({
        product: { handle: "hand-made-necklace-sj-ns-0007" },
        details: { product_code: "SJ-NS-0007" },
        variants: [{ sku: "SJ-NS-0007", details: { mrp_paise: 149_900, code_suffix: null } }],
      })
      // T26: the address Medusa first made up now leads to the new one
      const moved = await api.get(
        "/store/redirects/resolve?path=/product/hand-made-necklace",
        store,
      )
      expect(moved.data).toEqual({
        redirect: { to_path: "/product/hand-made-necklace-sj-ns-0007/", status: 301 },
      })
      expect(moved.headers["cache-control"]).toContain("s-maxage=60")

      const changed = await api.post(
        url,
        { details: { ...details, product_code: "SJ-NS-0008" }, variants },
        admin,
      )
      expect(changed.status).toBe(400)
      expect(changed.data.message).toContain("can't be changed")

      const history = await api.get(`/admin/products/${id}/price-history`, admin)
      expect(history.data.history).toContainEqual(
        expect.objectContaining({
          type: "mrp",
          amount_paise: 149_900,
          source: "admin",
          changed_by: userId,
        }),
      )
    })

    it("shows the details in Medusa's own store routes when asked", async () => {
      const { container, store } = await setUp()
      const id = await saveProduct(container, sheetProduct("SJ-NS-0001"))
      const fields = "fields=*product_details,*variants.variant_details"
      for (const url of [`/store/products/${id}?${fields}`, `/store/products?id=${id}&${fields}`]) {
        const { data, status } = await api.get(url, store)
        expect(status).toBe(200)
        const product = data.product ?? data.products[0]
        expect(product.product_details).toMatchObject({ product_code: "SJ-NS-0001" })
        expect(product.variants[0].variant_details.mrp_paise).toBe(200_000)
      }
    })

    it("refuses sale prices above the MRP and prices in part-paise, and notes who changed a price", async () => {
      const { container, admin, userId } = await setUp()
      const id = await saveProduct(container, sheetProduct("SJ-NS-0001"))
      const [variant_id] = await variantIds(container, id)
      const sale = (amount: number) => ({
        title: "Diwali",
        description: "Diwali",
        status: "active",
        type: "sale",
        prices: [{ variant_id, amount, currency_code: "inr" }],
      })
      const tooHigh = await api.post("/admin/price-lists", sale(2000.5), admin)
      expect(tooHigh.status).toBe(400)
      expect(tooHigh.data.message).toBe("SJ-NS-0001: ₹2,000.50 is above the MRP ₹2,000")
      expect((await api.post("/admin/price-lists", sale(100.005), admin)).status).toBe(400)

      const created = await api.post("/admin/price-lists", sale(1200), admin)
      expect(created.status).toBe(200)
      const list = created.data.price_list
      const [price] = await sqlFrom(container)<{ id: string }>(
        "select id from price where price_list_id = ?",
        [list.id],
      )
      // An update that names only the price
      const batch = `/admin/price-lists/${list.id}/prices/batch`
      const update = { id: price?.id, variant_id, amount: 2500, currency_code: "inr" }
      expect((await api.post(batch, { update: [update] }, admin)).status).toBe(400)

      const direct = await api.post(
        `/admin/products/${id}/variants/${variant_id}`,
        { prices: [{ amount: 1700, currency_code: "inr" }] },
        admin,
      )
      expect(direct.status).toBe(200)
      await eventually(async () => {
        const { data } = await api.get(`/admin/products/${id}/price-history`, admin)
        expect(data.history).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: "sale",
              amount_paise: 120_000,
              sale: "Diwali",
              source: "admin",
              changed_by: userId,
            }),
            expect.objectContaining({
              type: "base",
              amount_paise: 170_000,
              source: "admin",
              changed_by: userId,
              valid_to: null,
            }),
            expect.objectContaining({ type: "base", amount_paise: 150_000, source: "import" }),
          ]),
        )
      })
    })

    it("refuses to open an ended sale again above a lower MRP, and the nightly check reports it", async () => {
      const { container, admin } = await setUp()
      const id = await saveProduct(container, sheetProduct("SJ-NS-0001"))
      const [variant_id] = (await variantIds(container, id)) as [string]
      const list = await createSale(container, [{ variant_id, amount: 1400 }], {
        ends_at: new Date(Date.now() - 60_000),
      })
      // The sale is over, so a lower MRP (and price) is fine
      await saveProduct(
        container,
        sheetProduct("SJ-NS-0001", { mrpPaise: 100_000, pricePaise: 90_000 }),
      )
      const open = { ends_at: new Date(Date.now() + 3_600_000).toISOString() }
      const reopened = await api.post(`/admin/price-lists/${list}`, open, admin)
      expect(reopened.status).toBe(400)
      expect(reopened.data.message).toBe("SJ-NS-0001: ₹1,400 is above the MRP ₹1,000")

      const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
      const log = jest.spyOn(logger, "error")
      await nightlyCatalogueCheck(container)
      expect(log).not.toHaveBeenCalled()
      // Someone goes around every check
      await sqlFrom(container)("update price_list set ends_at = null where id = ?", [list])
      await nightlyCatalogueCheck(container)
      expect(log).toHaveBeenCalledWith(expect.stringContaining("1 price(s) above the MRP"))
      log.mockRestore()
    })

    it("copies a product as a draft with a new code, no photos and no stock", async () => {
      const { container, admin, store } = await setUp()
      const id = await saveProduct(
        container,
        sheetProduct("SJ-BG-0001", {
          name: "Kundan bangle",
          category: "Bangles & Kadas",
          subCategory: "Bracelets",
          sizes: [
            { size: "2.4", stock: 3 },
            { size: "2.6", stock: 4 },
          ],
        }),
      )
      const copied = await api.post(`/admin/products/${id}/duplicate`, {}, admin)
      expect(copied.status).toBe(201)
      expect(copied.data.product).toMatchObject({
        code: "SJ-BG-0002",
        handle: "kundan-bangle-sj-bg-0002",
      })
      const copy = await api.get(`/admin/products/${copied.data.product.id}/jewellery`, admin)
      expect(copy.data.variants).toEqual([
        expect.objectContaining({ sku: "SJ-BG-0002-2.4", price_paise: 150_000 }),
        expect.objectContaining({ sku: "SJ-BG-0002-2.6" }),
      ])
      const stock = await sqlFrom(container)<{ total: number }>(
        `select sum(stocked_quantity)::float8 as total from inventory_level l
         join inventory_item i on i.id = l.inventory_item_id where i.sku like 'SJ-BG-0002%'`,
      )
      expect(stock).toEqual([{ total: 0 }])
      // A draft is not in the shop
      const page = await api.get("/store/catalog/products/kundan-bangle-sj-bg-0002", store)
      expect(page.status).toBe(404)
    })

    it("hands out codes and manages redirects by hand, without loops", async () => {
      const { container, admin, store } = await setUp()
      expect((await api.post("/admin/product-codes", { prefix: "ER" }, admin)).data.code).toBe(
        "SJ-ER-0001",
      )
      expect((await api.post("/admin/product-codes", { prefix: "XX" }, admin)).status).toBe(400)

      await saveProduct(container, sheetProduct("SJ-NS-0001", { name: "Haar" }))
      const add = (from_path: string, to_path: string) =>
        api.post("/admin/redirects", { from_path, to_path }, admin)
      const first = await add("/old-page", "/rings/")
      expect(first.status).toBe(201)
      expect((await add("/older-page", "/old-page/")).data.redirect.to_path).toBe("/rings/")
      expect((await add("/product/haar-sj-ns-0001/", "/rings/")).status).toBe(400) // a live page
      expect((await add("/a/", "/a")).status).toBe(400)
      expect((await add("/b/", "https://evil.example/")).status).toBe(400)
      const listed = await api.get("/admin/redirects", admin)
      expect(listed.data.count).toBe(2)
      // The page shows them in parts, with a search (audit of Phases 1 to 5, finding 10)
      const found = async (query: string) => {
        const { data } = await api.get(`/admin/redirects?${query}`, admin)
        return [data.count, data.redirects.map((row: { from_path: string }) => row.from_path)]
      }
      expect(await found("limit=1&offset=1")).toEqual([2, ["/old-page/"]])
      expect(await found("q=OLDER")).toEqual([1, ["/older-page/"]])
      expect(await found("q=rings")).toEqual([2, ["/older-page/", "/old-page/"]])
      expect(await found("q=%25")).toEqual([0, []])
      expect(await found("q=old_page")).toEqual([0, []])
      for (const row of listed.data.redirects) {
        expect((await api.delete(`/admin/redirects/${row.id}`, admin)).status).toBe(200)
      }
      const gone = await api.get("/store/redirects/resolve?path=/old-page/", store)
      expect(gone.data).toEqual({ redirect: null })
      expect((await api.delete("/admin/redirects/unknown", admin)).status).toBe(404)
    })
  },
})
