/// <reference types="jest" />
import { createRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import seedBase from "../../src/scripts/seed-base"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    async function counts() {
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const count = async (entity: string, filters?: Record<string, unknown>) =>
        (await query.graph({ entity, fields: ["id"], ...(filters ? { filters } : {}) })).data.length
      return {
        salesChannels: await count("sales_channel"),
        publishableKeys: await count("api_key", { type: "publishable" }),
        regions: await count("region"),
        taxRegions: await count("tax_region", { country_code: "in" }),
        stockLocations: await count("stock_location"),
        deliveryOptions: await count("shipping_option", { provider_id: "shop_delivery" }),
        fulfillmentSets: await count("fulfillment_set"),
      }
    }

    it("creates the base data once, and a second run changes nothing (idempotent)", async () => {
      const container = getContainer()
      await seedBase({ container, args: [] })
      const first = await counts()
      expect(first).toEqual({
        salesChannels: 1,
        publishableKeys: 1,
        regions: 1,
        taxRegions: 1,
        stockLocations: 1,
        deliveryOptions: 2,
        fulfillmentSets: 1,
      })

      await seedBase({ container, args: [] })
      expect(await counts()).toEqual(first)

      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: channels } = await query.graph({
        entity: "sales_channel",
        fields: ["name", "stock_locations.name", "publishable_api_keys.title"],
      })
      expect(channels).toEqual([
        expect.objectContaining({
          name: "Website",
          stock_locations: [expect.objectContaining({ name: "Najafgarh store" })],
          publishable_api_keys: [expect.objectContaining({ title: "Website storefront" })],
        }),
      ])
      const { data: prefs } = await query.graph({
        entity: "price_preference",
        fields: ["attribute", "value", "is_tax_inclusive"],
        filters: { attribute: "region_id" },
      })
      expect(prefs).toEqual([expect.objectContaining({ is_tax_inclusive: true })])
      const { data: rates } = await query.graph({ entity: "tax_rate", fields: ["rate", "code"] })
      expect(rates).toEqual([expect.objectContaining({ rate: 3, code: "GST3" })])

      const { data: locations } = await query.graph({
        entity: "stock_location",
        fields: ["name", "fulfillment_providers.id"],
      })
      expect(locations).toEqual([
        expect.objectContaining({
          fulfillment_providers: expect.arrayContaining([
            expect.objectContaining({ id: "manual_manual" }),
            expect.objectContaining({ id: "shop_delivery" }),
          ]),
        }),
      ])
    })

    it("India is paid through Razorpay only, so no unpaid order can be placed (rule 3, CO-06)", async () => {
      const container = getContainer()
      // A database made by the first version of the seed had Medusa's auto-approving system provider
      await createRegionsWorkflow(container).run({
        input: {
          regions: [
            {
              name: "India",
              currency_code: "inr",
              countries: ["in"],
              payment_providers: ["pp_system_default"],
            },
          ],
        },
      })
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const providers = async () =>
        (await query.graph({ entity: "region", fields: ["name", "payment_providers.id"] })).data
      expect(await providers()).toEqual([
        expect.objectContaining({
          payment_providers: [expect.objectContaining({ id: "pp_system_default" })],
        }),
      ])

      await seedBase({ container, args: [] })
      expect(await providers()).toEqual([
        expect.objectContaining({
          name: "India",
          payment_providers: [expect.objectContaining({ id: "pp_razorpay_india" })],
        }),
      ])
    })

    it("the storefront API answers with the India region in rupees", async () => {
      const container = getContainer()
      await seedBase({ container, args: [] })
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: keys } = await query.graph({
        entity: "api_key",
        fields: ["token"],
        filters: { type: "publishable" },
      })
      const token = keys[0]?.token ?? ""

      const response = await api.get("/store/regions", {
        headers: { "x-publishable-api-key": token },
      })
      expect(response.status).toBe(200)
      expect(response.data.regions).toEqual([
        expect.objectContaining({
          name: "India",
          currency_code: "inr",
          countries: [expect.objectContaining({ iso_2: "in" })],
        }),
      ])
    })
  },
})
