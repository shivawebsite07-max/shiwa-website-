/// <reference types="jest" />
/** GET /store/catalog/products (Task 3.5; PL-01..PL-07, PD-08). */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { countFacets, listProducts } from "../../src/catalogue/listing"
import { refreshProducts, refreshSalesCounts } from "../../src/catalogue/indexer"
import type { ProductInput } from "../../src/lib/catalogue"
import { sqlFrom, type Sql } from "../../src/lib/db"
import { createSale, saveProduct, seedShop, sheetProduct, variantIds } from "../helpers/shop"

jest.setTimeout(180 * 1000)
const quiet = { validateStatus: () => true }

/** Eight different pieces; every filter has something to find and something to leave out. */
const PIECES: Partial<ProductInput>[] & { code: string }[] = [
  { code: "SJ-NS-0001", name: "Red haar", pricePaise: 150_000, mrpPaise: 200_000 },
  {
    code: "SJ-NS-0002",
    name: "Green temple set",
    subCategory: "South Indian temple",
    styles: ["South Indian / temple"],
    occasions: ["Bridal & wedding"],
    finish: "Antique / matte",
    colours: ["Green"],
    stones: ["AD / CZ"],
    pricePaise: 400_000,
    mrpPaise: 410_000,
  },
  {
    code: "SJ-BG-0001",
    name: "Gram gold bangles",
    category: "Bangles & Kadas",
    subCategory: "Gram-gold bangles",
    styles: ["Gram gold / micro-polish"],
    occasions: ["Daily wear & office", "Festive"],
    finish: "1-gram gold / micro-polish",
    colours: ["Gold tone"],
    stones: ["Plain"],
    sizes: [
      { size: "2.4", stock: 0 },
      { size: "2.6", stock: 8 },
    ],
    pricePaise: 45_000,
    mrpPaise: 50_000,
  },
  {
    code: "SJ-ER-0001",
    name: "Sold out jhumkas",
    category: "Earrings",
    subCategory: "Jhumkas",
    returnable: false,
    colours: ["Red", "Green"],
    sizes: [{ size: "Free size", stock: 0 }],
    pricePaise: 10_000,
    mrpPaise: 50_000,
  },
  {
    code: "SJ-CH-0001",
    name: "Imported chain",
    category: "Chains & Pendants",
    subCategory: "Daily-wear chains",
    antiTarnish: true,
    finish: "Anti-tarnish",
    country: { code: "CN", name: "China" },
    sizes: [{ size: "Adjustable", stock: 2 }],
    pricePaise: 70_000,
    mrpPaise: 100_000,
  },
  {
    code: "SJ-MS-0001",
    name: "Made to order mangalsutra",
    category: "Mangalsutra",
    subCategory: "Long",
    returnable: false,
    madeToOrderDays: 10,
    sizes: [{ size: "Free size", stock: 0 }],
    pricePaise: 250_000,
    mrpPaise: 250_000,
  },
] as never

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let container: MedusaContainer
    let sql: Sql
    let key: string
    let channelId: string
    const ids: Record<string, string> = {}

    beforeEach(async () => {
      container = getContainer()
      sql = sqlFrom(container)
      ;({ key, channelId } = await seedShop(container))
      for (const { code, ...piece } of PIECES) {
        ids[code] = await saveProduct(container, sheetProduct(code, piece))
      }
    })

    const get = async (query = "") => {
      const { data, status, headers } = await api.get(`/store/catalog/products?${query}`, {
        headers: { "x-publishable-api-key": key },
        ...quiet,
      })
      if (status !== 200) return { status, message: data.message, codes: [], data, headers }
      return {
        status,
        data,
        headers,
        codes: data.products.map((p: { code: string }) => p.code.replace("SJ-", "").slice(0, 7)),
      }
    }
    const codes = async (query: string) => (await get(query)).codes
    const text = encodeURIComponent

    it("every filter finds the right pieces, alone and together", async () => {
      const cases: [query: string, found: string[]][] = [
        ["category=necklace-sets", ["NS-0001", "NS-0002"]],
        ["category=south-indian-temple", ["NS-0002"]],
        ["category=earrings,mangalsutra", ["ER-0001", "MS-0001"]],
        ["category=unknown", []],
        [`style=${text("South Indian / temple")}`, ["NS-0002"]],
        [`occasion=${text("Daily wear & office")}`, ["BG-0001"]],
        [`finish=${text("Antique / matte")}`, ["NS-0002"]],
        [`stones=Plain&stones=${text("AD / CZ")}`, ["BG-0001", "NS-0002"]],
        ["colour=Green", ["ER-0001", "NS-0002"]],
        ["size=2.4", ["BG-0001"]],
        // Size 2.4 is sold out, so "in stock only" can't show it for that size
        ["size=2.4&in_stock=true", []],
        ["size=2.6&in_stock=true", ["BG-0001"]],
        ["min_price=70000&max_price=150000", ["CH-0001", "NS-0001"]],
        ["min_discount=10", ["BG-0001", "CH-0001", "ER-0001", "NS-0001"]],
        ["min_discount=30", ["CH-0001", "ER-0001"]],
        ["in_stock=true", ["BG-0001", "CH-0001", "NS-0001", "NS-0002"]],
        ["origin=imported", ["CH-0001"]],
        ["origin=india&category=necklace-sets", ["NS-0001", "NS-0002"]],
        ["country=CN", ["CH-0001"]],
        ["colour=Red&in_stock=true&max_price=150000&category=necklace-sets", ["NS-0001"]],
        ["collection=under-499", ["BG-0001", "ER-0001"]],
        ["collection=bridal-wedding", ["NS-0002"]],
        ["collection=new-arrivals&category=necklace-sets", ["NS-0001", "NS-0002"]],
        ["collection=bestsellers", []],
        ["collection=sale", []],
      ]
      const wrong: unknown[] = []
      for (const [query, expected] of cases) {
        const found = [...(await codes(query))].sort()
        if (JSON.stringify(found) !== JSON.stringify(expected))
          wrong.push({ query, expected, found })
      }
      expect(wrong).toEqual([])
    })

    it("sorts, always with sold-out pieces last, and pages without repeats", async () => {
      const last = "ER-0001"
      const expected: Record<string, string[]> = {
        price_asc: ["BG-0001", "CH-0001", "NS-0001", "MS-0001", "NS-0002", last],
        price_desc: ["NS-0002", "MS-0001", "NS-0001", "CH-0001", "BG-0001", last],
        biggest_discount: ["CH-0001", "NS-0001", "BG-0001", "NS-0002", "MS-0001", last],
        newest: ["MS-0001", "CH-0001", "BG-0001", "NS-0002", "NS-0001", last],
      }
      for (const [sort, order] of Object.entries(expected)) {
        expect(await codes(`sort=${sort}`)).toEqual(order)
      }
      // Hand-picked pieces first, then bestsellers
      await sql(
        "update jewellery_product_details set featured_rank = 1 where product_code = 'SJ-NS-0001'",
      )
      await sql(
        "update jewellery_product_details set is_bestseller = true where product_code = 'SJ-BG-0001'",
      )
      await refreshProducts(container, Object.values(ids))
      expect((await codes("")).slice(0, 2)).toEqual(["NS-0001", "BG-0001"])
      expect(await codes("collection=bestsellers")).toEqual(["BG-0001"])

      const pages = [await get("limit=4"), await get("limit=4&offset=4&facets=false")]
      expect(new Set(pages.flatMap((p) => p.codes)).size).toBe(6)
      expect(pages.map((p) => p.data.count)).toEqual([6, 6])
      expect(pages[1]?.data.facets).toBeUndefined()
      const beyond = await get("limit=4&offset=40")
      expect([beyond.codes, beyond.data.count]).toEqual([[], 6])
    })

    it("counts what each filter value would show, given the other choices", async () => {
      const all = (await get()).data.facets
      expect(all).toMatchObject({
        colour: [
          { value: "Red", count: 4 },
          { value: "Green", count: 2 },
          { value: "Gold tone", count: 1 },
        ],
        discount: [
          { value: "10", count: 4 },
          { value: "20", count: 3 },
          { value: "30", count: 2 },
        ],
        country: [{ value: "CN", name: "China", count: 1 }],
        origin: [
          { value: "imported", count: 1 },
          { value: "india", count: 5 },
        ],
        in_stock: 4,
        price: { min: 10_000, max: 400_000 },
      })
      expect(all.category).toContainEqual({
        value: "necklace-sets",
        name: "Necklace Sets",
        parent: null,
        count: 2,
      })
      // With Green chosen: other colours still show what adding them brings; everything else narrows
      const green = (await get("colour=Green")).data.facets
      expect(green.colour).toEqual(all.colour)
      expect(green.stones).toEqual([
        { value: "Kundan", count: 1 },
        { value: "AD / CZ", count: 1 },
      ])
      // Every count is true: choosing the value gives exactly that many pieces
      for (const name of ["style", "occasion", "finish", "stones", "size"] as const) {
        for (const { value, count } of green[name]) {
          const found = await get(`colour=Green&${name}=${text(value)}`)
          expect([name, value, found.data.count]).toEqual([name, value, count])
        }
      }
    })

    it("says “Only N left” only when that is really so, counting what is reserved", async () => {
      const card = async (code: string) => {
        const { data } = await get("limit=48")
        return data.products.find((p: { code: string }) => p.code === code)
      }
      expect((await card("SJ-CH-0001")).stock).toEqual({
        status: "low_stock",
        left: 2,
        label: "Only 2 left",
      })
      expect((await card("SJ-CH-0001")).badges.map((b: { label: string }) => b.label)).toEqual([
        "Only 2 left",
        "New",
        "Anti-tarnish",
      ])
      expect((await card("SJ-ER-0001")).stock.status).toBe("out_of_stock")
      expect((await card("SJ-MS-0001")).stock).toEqual({
        status: "made_to_order",
        label: "Made to order in 10 days",
      })
      expect((await card("SJ-NS-0001")).stock.status).toBe("in_stock")

      // 4 of the 5 are in somebody's order: no refresh needed, stock is read live
      const reserve = async (code: string, quantity: number) => {
        const [level] = await sql<{ item: string; location: string }>(
          `select inventory_item_id as item, location_id as location from inventory_level
           join inventory_item i on i.id = inventory_item_id where i.sku = ?`,
          [code],
        )
        await container.resolve(Modules.INVENTORY).createReservationItems([
          {
            inventory_item_id: level?.item as string,
            location_id: level?.location as string,
            quantity,
          },
        ])
      }
      await reserve("SJ-NS-0001", 4)
      expect((await card("SJ-NS-0001")).stock.label).toBe("Only 1 left")

      // A bestseller keeps one unit for the shop counter, but never hides its last piece
      const bestseller = async (code: string) => {
        await sql(
          "update jewellery_product_details set is_bestseller = true where product_code = ?",
          [code],
        )
        await refreshProducts(container, [ids[code] as string])
      }
      await bestseller("SJ-CH-0001")
      expect((await card("SJ-CH-0001")).stock.label).toBe("Only 1 left online")
      await bestseller("SJ-NS-0001")
      expect((await card("SJ-NS-0001")).stock.label).toBe("Only 1 left")
      await reserve("SJ-NS-0001", 1)
      expect((await card("SJ-NS-0001")).stock.status).toBe("out_of_stock")
    })

    it("lists only published pieces of this sales channel, and the Sale page only real sales", async () => {
      await saveProduct(container, sheetProduct("SJ-NS-0009"), { publish: false })
      expect(await codes("limit=48")).toHaveLength(6)
      const [variant] = await variantIds(container, ids["SJ-NS-0001"] as string)
      await createSale(container, [{ variant_id: variant as string, amount: 1200 }])
      await refreshProducts(container, [ids["SJ-NS-0001"] as string])
      expect(await codes("collection=sale")).toEqual(["NS-0001"])

      const other = await listProducts(
        sql,
        { salesChannelIds: ["sc_other"] },
        {},
        { limit: 9, offset: 0 },
      )
      expect(other).toEqual({ products: [], total: 0 })
      const noKey = await api.get("/store/catalog/products", quiet)
      expect(noKey.status).toBe(400)
    })

    it("shows a product page with sizes, sister colours, breadcrumb and legal lines", async () => {
      await sql(
        "update jewellery_product_details set variant_group = 'haar' where product_code in ('SJ-NS-0001', 'SJ-NS-0002')",
      )
      await refreshProducts(container, Object.values(ids))
      const page = (path: string) =>
        api.get(`/store/catalog/products/${path}`, {
          headers: { "x-publishable-api-key": key },
          ...quiet,
        })
      const { data, headers } = await page("red-haar-sj-ns-0001")
      expect(data.product).toMatchObject({
        code: "SJ-NS-0001",
        path: "/product/red-haar-sj-ns-0001/",
        price: 150_000,
        mrp: 200_000,
        discount_percent: 25,
        categories: [
          { name: "Necklace Sets", path: "/necklace-sets/" },
          { name: "Rani Haar", path: "/necklace-sets/rani-haar/" },
        ],
        details: {
          weight_g: "50",
          country_of_origin_name: "India",
          disclosure_line: "Gold-plated imitation jewellery. Not real gold.",
        },
        siblings: [expect.objectContaining({ code: "SJ-NS-0002" })],
        seo: { title: "Red haar | Shiva Jewel" },
      })
      expect(headers["cache-tag"]).toContain(`product-${ids["SJ-NS-0001"]}`)
      const bangle = (await page("gram-gold-bangles-sj-bg-0001")).data.product
      expect(
        bangle.variants.map((v: { size: string; stock: { status: string } }) => [
          v.size,
          v.stock.status,
        ]),
      ).toEqual([
        ["2.4", "out_of_stock"],
        ["2.6", "in_stock"],
      ])
      expect((await page("nothing-here")).status).toBe(404)
    })

    it("refuses wrong input and sets cache headers only for visitors who aren't signed in", async () => {
      for (const query of [
        "surprise=1",
        "colour=Purple",
        "sort=cheap",
        "limit=500",
        "min_price=-1",
        "min_discount=15",
        "category=a'b",
      ]) {
        expect([query, (await get(query)).status]).toEqual([query, 400])
      }
      expect((await get("collection=nothing")).status).toBe(404)
      const { headers } = await get()
      expect(headers["cache-control"]).toBe(
        "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
      )
      expect(headers["cache-tag"]).toBe("catalogue")
      const signedIn = await api.get("/store/catalog/products", {
        headers: { "x-publishable-api-key": key, authorization: "Bearer x" },
        ...quiet,
      })
      expect(signedIn.headers["cache-control"]).toBe("private, no-store")
    })

    it("answers the menu tree and the collections", async () => {
      const options = { headers: { "x-publishable-api-key": key } }
      const { categories } = (await api.get("/store/catalog/categories", options)).data
      expect(categories).toHaveLength(8)
      expect(categories[0]).toMatchObject({
        path: "/necklace-sets/",
        children: expect.arrayContaining([
          expect.objectContaining({ path: "/necklace-sets/rajwadi/" }),
        ]),
      })
      const { collections } = (await api.get("/store/catalog/collections", options)).data
      expect(collections[0]).toEqual({
        handle: "new-arrivals",
        name: "New arrivals",
        kind: "smart",
      })
    })

    it("uses the same few queries for 1 product and for 48", async () => {
      let queries = 0
      const counting: Sql = (statement, values) => {
        queries++
        return sql(statement, values)
      }
      const scope = { salesChannelIds: [channelId] }
      const count = async (limit: number) => {
        queries = 0
        await listProducts(counting, scope, {}, { limit, offset: 0 })
        await countFacets(counting, scope, {})
        return queries
      }
      // Products, two for the filters, and the shop's settings (since Task 5.1)
      expect([await count(1), await count(48)]).toEqual([4, 4])
      await refreshSalesCounts(container)
    })
  },
})
