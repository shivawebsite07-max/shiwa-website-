/// <reference types="jest" />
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
