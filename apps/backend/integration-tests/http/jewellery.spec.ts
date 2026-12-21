/// <reference types="jest" />
/** Jewellery details, product codes, categories and redirects (Tasks 3.1 and 3.2; T26). */
import {
  updateProductCategoriesWorkflow,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
  deleteProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { CATEGORY_TREE } from "../../src/lib/catalogue"
import { sqlFrom } from "../../src/lib/db"
import { CATALOGUE_MODULE } from "../../src/modules/catalogue"
import type CatalogueModuleService from "../../src/modules/catalogue/service"
import { JEWELLERY_MODULE } from "../../src/modules/jewellery"
import type JewelleryModuleService from "../../src/modules/jewellery/service"
import { REDIRECTS_MODULE } from "../../src/modules/redirects"
import type RedirectsModuleService from "../../src/modules/redirects/service"
import seedCatalogue, { categoryIdsByKey } from "../../src/scripts/seed-catalogue"
import { refusal, saveProduct, seedShop, sheetProduct, variantIds } from "../helpers/shop"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const jewellery = () => getContainer().resolve<JewelleryModuleService>(JEWELLERY_MODULE)
    const redirects = () => getContainer().resolve<RedirectsModuleService>(REDIRECTS_MODULE)

    it("seeds 8 main categories with sub-categories, collections and synonyms once", async () => {
      const container = getContainer()
      await seedShop(container)
      const catalogue = container.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
      const read = async () => {
        const categories = await sqlFrom(container)<{ handle: string; parent: string | null }>(
          "select handle, parent_category_id as parent from product_category where deleted_at is null",
        )
        const [, collections] = await catalogue.listAndCountShopCollections()
        const [, synonyms] = await catalogue.listAndCountSearchSynonyms()
        return {
          main: categories.filter((c) => !c.parent).length,
          all: categories.length,
          collections,
          synonyms,
        }
      }
      const first = await read()
      expect(first).toEqual({
        main: 8,
        all: 8 + CATEGORY_TREE.flatMap((c) => c.subs).length,
        collections: 3 + 5 + 6 + 5,
        synonyms: 15,
      })
      // A renamed category and a deleted collection stay as the owner left them
      const [rings] = await sqlFrom(container)<{ id: string }>(
        "select id from product_category where handle = 'rings'",
      )
      await updateProductCategoriesWorkflow(container).run({
        input: {
          selector: { id: rings?.id as string },
          update: { name: "Finger rings", handle: "finger-rings" },
        },
      })
      const [sale] = await catalogue.listShopCollections({ handle: "sale" })
      await catalogue.softDeleteShopCollections([sale?.id as string])
      await seedCatalogue({ container, args: [] })
      expect(await read()).toEqual({ ...first, collections: first.collections - 1 })
      const renamed = await sqlFrom(container)<{ name: string }>(
        "select name from product_category where handle in ('rings', 'finger-rings')",
      )
      expect(renamed).toEqual([{ name: "Finger rings" }])
      // T26 for categories: the sub-categories moved too
      expect(await redirects().resolvePath("/rings/")).toEqual({
        to_path: "/finger-rings/",
        status: 301,
      })
      expect(await redirects().resolvePath("/rings/adjustable-rings")).toEqual({
        to_path: "/finger-rings/adjustable-rings/",
        status: 301,
      })
    })

    it("gives every code once, also when 25 people ask at the same moment, and never reuses one", async () => {
      const codes = await Promise.all(
        Array.from({ length: 25 }, () => jewellery().nextProductCode("NS")),
      )
      expect([...codes].sort()).toEqual(
        Array.from({ length: 25 }, (_, i) => `SJ-NS-${String(i + 1).padStart(4, "0")}`),
      )
      expect(await jewellery().nextProductCode("KD")).toBe("SJ-KD-0001")

      const container = getContainer()
      await seedShop(container)
      const id = await saveProduct(container, sheetProduct("SJ-NS-0142"))
      expect(await jewellery().nextProductCode("NS")).toBe("SJ-NS-0143")
      await saveProduct(container, sheetProduct("SJ-NS-9001"))
      expect(await jewellery().nextProductCode("NS")).toBe("SJ-NS-0144")

      await deleteProductsWorkflow(container).run({ input: { ids: [id] } })
      expect(await refusal(saveProduct(container, sheetProduct("SJ-NS-0142")))).toMatch(
        /never reused|already/,
      )
    })

    it("creates a product with all jewellery details and reads it back through query.graph", async () => {
      const container = getContainer()
      await seedShop(container)
      const id = await saveProduct(
        container,
        sheetProduct("SJ-BG-0310", {
          category: "Bangles & Kadas",
          subCategory: "Gram-gold bangles",
          sizes: [
            { size: "2.4", stock: 3 },
            { size: "2.6", stock: 0 },
          ],
          colours: ["Red", "Green"],
          weightDecigrams: 1125,
        }),
      )
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "product",
        fields: ["id", "handle", "product_details.*", "variants.sku", "variants.variant_details.*"],
        filters: { id },
      })
      const product = data[0] as unknown as Record<string, unknown> & {
        variants: { sku: string }[]
      }
      expect(product.product_details).toMatchObject({
        product_code: "SJ-BG-0310",
        colours: ["Red", "Green"],
        weight_dg: 1125,
        country_of_origin_name: "India",
        disclosure_line: "Gold-plated imitation jewellery. Not real gold.",
        is_real_metal: false,
      })
      expect(product.variants.sort((a, b) => a.sku.localeCompare(b.sku))).toEqual([
        expect.objectContaining({
          sku: "SJ-BG-0310-2.4",
          // A whole number of paise, not text
          variant_details: expect.objectContaining({
            code_suffix: "2.4",
            size: "2.4",
            mrp_paise: 200_000,
          }),
        }),
        expect.objectContaining({ sku: "SJ-BG-0310-2.6" }),
      ])
    })

    it("refuses a selling price above the MRP on every way in, and undoes the change", async () => {
      const container = getContainer()
      await seedShop(container)
      const id = await saveProduct(container, sheetProduct("SJ-NS-0001"))
      const [variant] = await variantIds(container, id)
      const price = async () =>
        (
          await sqlFrom(container)<{ amount: string }>(
            `select p.amount::text as amount from price p join product_variant_price_set l using (price_set_id)
             where l.variant_id = ? and p.deleted_at is null`,
            [variant as string],
          )
        ).map((row) => Number(row.amount))
      expect(await price()).toEqual([1500])

      expect(
        await refusal(
          updateProductVariantsWorkflow(container).run({
            input: {
              product_variants: [
                { id: variant as string, prices: [{ amount: 2000.01, currency_code: "inr" }] },
              ],
            },
          }),
        ),
      ).toContain("SJ-NS-0001: ₹2,000.01 is above the MRP ₹2,000")
      expect(await price()).toEqual([1500])

      // A new product with a wrong price leaves nothing behind
      expect(
        await refusal(saveProduct(container, sheetProduct("SJ-NS-0002", { pricePaise: 300_000 }))),
      ).toContain("above the MRP")
      const left = await sqlFrom(container)<{ n: number }>(
        `select (select count(*) from product where handle like '%sj-ns-0002' and deleted_at is null)::int
              + (select count(*) from jewellery_product_details where product_code = 'SJ-NS-0002')::int
              + (select count(*) from shop_url_path where path like '%sj-ns-0002%')::int
              + (select count(*) from inventory_item where sku = 'SJ-NS-0002' and deleted_at is null)::int as n`,
      )
      expect(left).toEqual([{ n: 0 }])
      // The code can be used again, because no product ever had it
      await saveProduct(container, sheetProduct("SJ-NS-0002"))
    })

    it("the database itself refuses a wrong code, a zero MRP and a second product with the same code", async () => {
      const container = getContainer()
      await seedShop(container)
      await saveProduct(container, sheetProduct("SJ-NS-0001"))
      const sql = sqlFrom(container)
      expect(
        await refusal(sql("update jewellery_product_details set product_code = 'SJ-XX-0001'")),
      ).toMatch(/check constraint/)
      expect(await refusal(sql("update jewellery_variant_details set mrp_paise = 0"))).toMatch(
        /check constraint/,
      )
      expect(
        await refusal(
          sql(
            `insert into jewellery_product_details select (jsonb_populate_record(d, '{"id":"x","product_id":"y"}')).*
           from jewellery_product_details d`,
          ),
        ),
      ).toMatch(/unique constraint/)
    })

    it("renaming a product adds a 301, without chains or loops (T26)", async () => {
      const container = getContainer()
      await seedShop(container)
      const id = await saveProduct(container, sheetProduct("SJ-NS-0001", { name: "First name" }))
      const rename = (handle: string) =>
        updateProductsWorkflow(container).run({ input: { products: [{ id, handle }] } })
      await rename("second-name-sj-ns-0001")
      await rename("third-name-sj-ns-0001")
      const to = { to_path: "/product/third-name-sj-ns-0001/", status: 301 }
      expect(await redirects().resolvePath("/product/first-name-sj-ns-0001")).toEqual(to)
      expect(await redirects().resolvePath("/PRODUCT/second-name-sj-ns-0001/")).toEqual(to)
      expect(await redirects().resolvePath("/product/third-name-sj-ns-0001/")).toBeNull()

      // Back to the first name: that address is a live page again
      await rename("first-name-sj-ns-0001")
      expect(await redirects().resolvePath("/product/first-name-sj-ns-0001/")).toBeNull()
      expect(await redirects().resolvePath("/product/third-name-sj-ns-0001/")).toEqual({
        to_path: "/product/first-name-sj-ns-0001/",
        status: 301,
      })
      const chains = await sqlFrom(container)<unknown>(
        "select 1 from shop_redirect a join shop_redirect b on b.from_path = a.to_path",
      )
      expect(chains).toEqual([])

      // The code must stay at the end of the address; a refused rename leaves no redirect
      expect(await refusal(rename("no-code"))).toContain("must end with the product code")
      expect(await redirects().resolvePath("/product/first-name-sj-ns-0001/")).toBeNull()
    })

    it("renaming a category moves its own address and those of its sub-categories (T26)", async () => {
      const container = getContainer()
      await seedShop(container)
      const id = (await categoryIdsByKey(container)).get("earrings") as string
      const rename = (handle: string) =>
        updateProductCategoriesWorkflow(container).run({
          input: { selector: { id }, update: { handle } },
        })
      await rename("jhumkas-and-more")
      expect(await redirects().resolvePath("/earrings/")).toEqual({
        to_path: "/jhumkas-and-more/",
        status: 301,
      })
      expect(await redirects().resolvePath("/earrings/studs/")).toEqual({
        to_path: "/jhumkas-and-more/studs/",
        status: 301,
      })
      // Addresses the shop itself needs can't be taken by a category
      expect(await refusal(rename("cart"))).not.toBe("")
      expect(await redirects().resolvePath("/jhumkas-and-more/")).toBeNull()
    })
  },
})
