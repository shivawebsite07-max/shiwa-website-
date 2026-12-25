/// <reference types="jest" />
/** GST rates on real carts and orders through Medusa (Task 5.2; AD-05, T15; docs/adr/0019). */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  addShippingMethodToCartWorkflow,
  createCartWorkflow,
  updateCartWorkflow,
  updateTaxRatesWorkflow,
  updateTaxRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../../src/lib/db"
import seedBase from "../../src/scripts/seed-base"
import { SETTINGS, getSetting, saveSetting } from "../../src/settings"
import { GST_PROVIDER_ID, placeOfSupply, productTaxes } from "../../src/tax/facts"
import { gstBreakdown } from "../../src/tax/gst"
import { quiet } from "../helpers/login"
import { buy, openCheckout, type Checkout } from "../helpers/orders"
import { saveProduct, seedShop, sheetProduct, variantIds } from "../helpers/shop"

jest.setTimeout(120 * 1000)

const place = (postal_code: string, province: string) => ({
  first_name: "Test",
  address_1: "1",
  address_2: "Test Road",
  city: "Test",
  country_code: "in",
  postal_code,
  province,
  phone: "9876500017",
})
const DELHI = place("110043", "Delhi")
const MUMBAI = place("400001", "Maharashtra")
const FIELDS = [
  "total",
  "tax_total",
  "items.product_id",
  "items.total",
  "items.tax_lines.code",
  "items.tax_lines.rate",
  "shipping_methods.total",
  "shipping_methods.tax_lines.code",
  "shipping_methods.tax_lines.rate",
]

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Checkout
    let key = ""
    let necklace = ""
    let purse = ""
    let purseVariant = ""
    beforeEach(async () => {
      const container = getContainer()
      const seeded = await seedShop(container)
      key = seeded.key
      const checkout = await openCheckout(container, 79)
      necklace = await saveProduct(container, sheetProduct("SJ-NS-0801"))
      purse = await saveProduct(
        container,
        sheetProduct("SJ-NS-0802", { hsn: "4202", gstRateBp: 1800, pricePaise: 100_000 }),
      )
      const [variantId = ""] = await variantIds(container, necklace)
      ;[purseVariant = ""] = await variantIds(container, purse)
      shop = { ...checkout, variantId, channelId: seeded.channelId }
    })

    /** Two necklaces (₹1,500, 3%), one purse (₹1,000, 18%) and ₹79 shipping */
    async function mixedCart(address?: typeof DELHI): Promise<string> {
      const { result } = await createCartWorkflow(getContainer()).run({
        input: {
          region_id: shop.regionId,
          sales_channel_id: shop.channelId,
          items: [
            { variant_id: shop.variantId, quantity: 2 },
            { variant_id: purseVariant, quantity: 1 },
          ],
          ...(address ? { shipping_address: address } : {}),
        },
      })
      await addShippingMethodToCartWorkflow(getContainer()).run({
        input: { cart_id: result.id, options: [{ id: shop.optionId }] },
      })
      return result.id
    }

    async function taxOf(entity: "cart" | "order", id: string) {
      const { data } = await getContainer()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({ entity, fields: FIELDS, filters: { id } })
      const found = data[0] as any
      const lines = (of: any): string =>
        of.tax_lines
          .map((t: any) => `${t.code} ${t.rate}`)
          .sort()
          .join(", ")
      const item = (product: string) => found.items.find((i: any) => i.product_id === product)
      return {
        necklace: item(necklace) && lines(item(necklace)),
        purse: item(purse) && lines(item(purse)),
        shipping: lines(found.shipping_methods[0]),
        total: Number(found.total),
        tax: Number(found.tax_total),
      }
    }

    it("T15: a mixed cart has CGST and SGST in Delhi, IGST in Maharashtra, for the same price", async () => {
      const id = await mixedCart(DELHI)
      const delhi = await taxOf("cart", id)
      expect(delhi).toMatchObject({
        necklace: "CGST 1.5, SGST 1.5",
        purse: "CGST 9, SGST 9",
        shipping: "CGST 1.5, SGST 1.5",
        total: 4079,
      })
      await updateCartWorkflow(getContainer()).run({ input: { id, shipping_address: MUMBAI } })
      const mumbai = await taxOf("cart", id)
      expect(mumbai).toMatchObject({
        necklace: "IGST 3",
        purse: "IGST 18",
        shipping: "IGST 3",
        total: 4079,
      })
      expect(mumbai.tax).toBeCloseTo(delhi.tax, 6)

      // Our own amounts, from the same facts. Medusa doesn't round: at most half a paisa per line apart
      const sql = sqlFrom(getContainer())
      const taxes = await productTaxes(sql, [necklace, purse])
      const charges = await getSetting(getContainer(), "tax")
      const ours = gstBreakdown(
        [
          { id: "a", kind: "product", gross_paise: 300_000, ...taxes.get(necklace)! },
          { id: "b", kind: "product", gross_paise: 100_000, ...taxes.get(purse)! },
          {
            id: "s",
            kind: "shipping",
            gross_paise: 7_900,
            hsn_sac: charges.shipping_hsn_sac,
            gst_rate_bp: charges.shipping_gst_rate_bp,
          },
        ].map((line) => ({ ...line, discount_paise: 0 }) as never),
        await placeOfSupply(sql, MUMBAI),
      )
      expect(ours.totals).toMatchObject({
        total_paise: 407_900,
        tax_paise: 8_738 + 15_254 + 230,
        igst_paise: 24_222,
      })
      expect(ours.lines[1]?.hsn_sac).toBe("4202")
      expect(Math.abs(mumbai.tax * 100 - ours.totals.tax_paise)).toBeLessThan(1.5)
    })

    it("T15: the orders keep these lines", async () => {
      const orders = []
      for (const address of [DELHI, MUMBAI]) {
        const buyer = { email: "buyer@example.com", address }
        orders.push(await taxOf("order", (await buy(getContainer(), shop, buyer)).orderId))
      }
      // ₹1,500 and ₹79, less ₹50 for paying online
      expect(orders).toMatchObject([
        { necklace: "CGST 1.5, SGST 1.5", shipping: "CGST 1.5, SGST 1.5", total: 1529 },
        { necklace: "IGST 3", shipping: "IGST 3", total: 1529 },
      ])
    })

    it("says only GST while there is no address, and prices in the shop stay as they are", async () => {
      expect(await taxOf("cart", await mixedCart())).toMatchObject({
        necklace: "GST 3",
        purse: "GST 18",
        shipping: "GST 3",
        total: 4079,
      })
      const { data } = await api.get("/store/catalog/products", {
        headers: { "x-publishable-api-key": key },
        ...quiet,
      })
      const prices = data.products.map((p: { price: number }) => p.price)
      expect(prices.sort()).toEqual([100_000, 150_000])
    })

    it("believes the pincode, not a state that says something else", async () => {
      const sql = sqlFrom(getContainer())
      expect(await placeOfSupply(sql, { ...MUMBAI, province: "Delhi" })).toBe("27")
      // Not in our list: the state written in the address
      expect(await placeOfSupply(sql, { ...MUMBAI, postal_code: "999999" })).toBe("27")
      expect(await placeOfSupply(sql, { postal_code: null })).toBeNull()
      expect(await placeOfSupply(sql, null)).toBeNull()
    })

    it("takes the rate for shipping from the settings, and a product's own rate from its details", async () => {
      await saveSetting(
        getContainer(),
        "tax",
        { ...SETTINGS.tax.parse({}), shipping_gst_rate_bp: 1800, shipping_hsn_sac: "9968" },
        "test",
      )
      await sqlFrom(getContainer())(
        "update jewellery_product_details set gst_rate_bp = 25 where product_id = ?",
        [necklace],
      )
      expect(await taxOf("cart", await mixedCart(DELHI))).toMatchObject({
        necklace: "CGST 0.125, SGST 0.125",
        shipping: "CGST 9, SGST 9",
        total: 4079,
      })
    })

    it("still knows the rate of a deleted product, and 3% for something without details", async () => {
      const sql = sqlFrom(getContainer())
      await sql("update jewellery_product_details set deleted_at = now() where product_id = ?", [
        purse,
      ])
      expect((await productTaxes(sql, [purse])).get(purse)).toEqual({
        hsn_sac: "4202",
        gst_rate_bp: 1800,
      })
      const lines = await getContainer()
        .resolve(Modules.TAX)
        .getTaxLines([{ id: "typed-in", product_id: "", quantity: 1, unit_price: 10 } as never], {
          address: MUMBAI,
        })
      expect(lines).toMatchObject([{ code: "IGST", rate: 3, line_item_id: "typed-in" }])
    })

    it("moves a database from before this task to the new provider, once", async () => {
      const container = getContainer()
      const sql = sqlFrom(container)
      const region = async () =>
        (
          await sql<{ id: string; provider_id: string; rate: string; name: string }>(
            `select r.id, r.provider_id, t.id as rate, t.name from tax_region r
             join tax_rate t on t.tax_region_id = r.id where r.deleted_at is null and t.deleted_at is null`,
          )
        )[0]!
      const { id, rate } = await region()
      await updateTaxRegionsWorkflow(container).run({ input: [{ id, provider_id: "tp_system" }] })
      await updateTaxRatesWorkflow(container).run({
        input: { selector: { id: rate }, update: { name: "GST 3% (placeholder until Task 5.2)" } },
      })
      for (let run = 0; run < 2; run++) {
        await seedBase({ container, args: [] })
        expect(await region()).toEqual({
          id,
          rate,
          provider_id: GST_PROVIDER_ID,
          name: "GST where a product has no rate of its own",
        })
      }
    })
  },
})
