/**
 * Base store setup (Task 1.2). Safe to run any number of times: it finds each record by name and
 * creates it only if it is missing, or brings it back to the values below.
 *
 * Run: pnpm db:seed   (or: cd apps/backend && pnpm exec medusa exec ./src/scripts/seed-base.ts)
 *
 * Creates or updates:
 * - Store "Shiva Jewel" with INR as the only currency, prices tax-inclusive (PRD §20, GST-inclusive MRP)
 * - Sales channel "Website" (Medusa's "Default Sales Channel" is renamed to it on first run)
 * - Publishable API key "Website storefront", linked to the Website channel (Medusa's
 *   "Default Publishable API Key" is renamed to it on first run)
 * - Region "India" (currency inr, country in, tax-inclusive prices, no payment provider until Razorpay)
 * - Tax region "in" with our GST provider (Task 5.2, docs/adr/0019); its 3% is only for something without its own rate
 * - Stock location "Najafgarh store", linked to the Website channel and the manual fulfilment provider
 * - Delivery inside India: "Standard delivery" and "Same-day / next-day delivery", priced from Shop settings
 *   (Task 5.3, docs/adr/0020)
 * - A small sample of pincodes when there is no list yet, only in development (Task 4.4, docs/pincode-list.md)
 *
 * Medusa APIs used here were checked against the installed 2.25.1 package docs and types.
 */
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createStoresWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateApiKeysWorkflow,
  updateRegionsWorkflow,
  updateSalesChannelsWorkflow,
  updateStoresWorkflow,
  updateTaxRatesWorkflow,
  updateTaxRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../lib/db"
import { INDIA_REGION_STORE_POLICIES } from "../lib/region-store-policies"
import { loadSampleIfEmpty } from "../pincodes/import"
import { DELIVERY_PROVIDER_ID } from "../shipping/parcel"
import { GST_PROVIDER_ID } from "../tax/facts"

export const BASE = {
  storeName: "Shiva Jewel",
  currency: "inr",
  salesChannelName: "Website",
  medusaDefaultSalesChannelName: "Default Sales Channel",
  apiKeyTitle: "Website storefront",
  medusaDefaultApiKeyTitle: "Default Publishable API Key",
  regionName: "India",
  countryCode: "in",
  taxRate: { name: "GST where a product has no rate of its own", code: "GST3", rate: 3 },
  stockLocationName: "Najafgarh store",
  // The shop's public business address (PRD §2).
  stockLocationAddress: {
    address_1: "324 Nawada Bazar",
    city: "New Delhi",
    province: "Delhi",
    postal_code: "110043",
    country_code: "IN",
  },
  manualFulfillmentProviderId: "manual_manual",
  // No payment provider until Razorpay (Phase 2A). Medusa's "pp_system_default" approves payments by itself,
  // which would let anyone place an unpaid order (CLAUDE.md rule 3), so the seed also removes it.
  paymentProviderIds: [] as string[],
} as const

/** IDs of a linked relation returned by query.graph (typed loosely until Medusa generates types). */
function linkedIds(relation: unknown): string[] {
  if (!Array.isArray(relation)) return []
  return relation
    .map((r: unknown) => (r && typeof r === "object" && "id" in r ? String(r.id) : null))
    .filter((id): id is string => id !== null)
}

export default async function seedBase({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)

  // 1. Sales channel "Website"
  const { data: channels } = await query.graph({
    entity: "sales_channel",
    fields: ["id", "name"],
  })
  let channelId = channels.find((c) => c.name === BASE.salesChannelName)?.id
  const medusaDefault = channels.find((c) => c.name === BASE.medusaDefaultSalesChannelName)
  if (!channelId && medusaDefault) {
    await updateSalesChannelsWorkflow(container).run({
      input: { selector: { id: medusaDefault.id }, update: { name: BASE.salesChannelName } },
    })
    channelId = medusaDefault.id
    logger.info(
      `seed-base: renamed "${BASE.medusaDefaultSalesChannelName}" to "${BASE.salesChannelName}"`,
    )
  }
  if (!channelId) {
    const { result } = await createSalesChannelsWorkflow(container).run({
      input: { salesChannelsData: [{ name: BASE.salesChannelName }] },
    })
    channelId = result[0]?.id
    logger.info(`seed-base: created sales channel "${BASE.salesChannelName}"`)
  }
  if (!channelId)
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "seed-base: sales channel missing after create",
    )

  // 2. Publishable API key for the storefront, linked to the Website channel
  const { data: keys } = await query.graph({
    entity: "api_key",
    fields: ["id", "title", "type", "token", "revoked_at", "sales_channels.id"],
    filters: { type: "publishable" },
  })
  const existingKey =
    keys.find((k) => k.title === BASE.apiKeyTitle && !k.revoked_at) ??
    keys.find((k) => k.title === BASE.medusaDefaultApiKeyTitle && !k.revoked_at)
  let keyId: string
  let keyToken: string
  let keyChannelIds: string[]
  if (existingKey) {
    keyId = existingKey.id
    keyToken = existingKey.token
    keyChannelIds = linkedIds(existingKey.sales_channels)
    if (existingKey.title !== BASE.apiKeyTitle) {
      await updateApiKeysWorkflow(container).run({
        input: { selector: { id: keyId }, update: { title: BASE.apiKeyTitle } },
      })
      logger.info(`seed-base: renamed "${BASE.medusaDefaultApiKeyTitle}" to "${BASE.apiKeyTitle}"`)
    }
  } else {
    const { result } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [{ title: BASE.apiKeyTitle, type: "publishable", created_by: "seed-base" }],
      },
    })
    const created = result[0]
    if (!created)
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "seed-base: API key missing after create",
      )
    keyId = created.id
    keyToken = created.token
    keyChannelIds = []
    logger.info(`seed-base: created publishable API key "${BASE.apiKeyTitle}"`)
  }
  if (!keyChannelIds.includes(channelId)) {
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: keyId, add: [channelId] },
    })
  }

  // 3. Region "India", tax-inclusive INR prices
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "name", "currency_code", "countries.iso_2"],
  })
  let regionId = regions.find((r) => r.name === BASE.regionName)?.id
  if (!regionId) {
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: BASE.regionName,
            currency_code: BASE.currency,
            countries: [BASE.countryCode],
            is_tax_inclusive: true,
            automatic_taxes: true,
            payment_providers: BASE.paymentProviderIds,
            metadata: { ...INDIA_REGION_STORE_POLICIES },
          },
        ],
      },
    })
    regionId = result[0]?.id
    logger.info(`seed-base: created region "${BASE.regionName}"`)
  } else {
    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: regionId },
        update: {
          currency_code: BASE.currency,
          countries: [BASE.countryCode],
          is_tax_inclusive: true,
          automatic_taxes: true,
          payment_providers: BASE.paymentProviderIds,
        },
      },
    })
  }
  if (!regionId)
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "seed-base: region missing after create",
    )

  // 4. Tax region for India, worked out by our own GST provider
  const { data: taxRegions } = await query.graph({
    entity: "tax_region",
    fields: ["id", "province_code", "provider_id", "tax_rates.id", "tax_rates.name"],
    filters: { country_code: BASE.countryCode },
  })
  const india = taxRegions.find((t) => !t.province_code)
  if (!india) {
    await createTaxRegionsWorkflow(container).run({
      input: [
        {
          country_code: BASE.countryCode,
          provider_id: GST_PROVIDER_ID,
          default_tax_rate: { ...BASE.taxRate },
        },
      ],
    })
    logger.info(`seed-base: created tax region "${BASE.countryCode}" at ${BASE.taxRate.rate}%`)
  } else if (india.provider_id !== GST_PROVIDER_ID) {
    // A database from before Task 5.2 used Medusa's own provider, with one rate for everything
    await updateTaxRegionsWorkflow(container).run({
      input: [{ id: india.id, provider_id: GST_PROVIDER_ID }],
    })
    const placeholder = india.tax_rates?.find((rate: { name: string } | null) =>
      rate?.name.includes("placeholder"),
    )
    if (placeholder) {
      await updateTaxRatesWorkflow(container).run({
        input: { selector: { id: placeholder.id }, update: { name: BASE.taxRate.name } },
      })
    }
    logger.info("seed-base: tax region now uses the GST provider")
  }

  // 5. Stock location "Najafgarh store", linked to the channel and to manual fulfilment
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "sales_channels.id", "fulfillment_providers.id"],
  })
  const existingLocation = locations.find((l) => l.name === BASE.stockLocationName)
  let locationId: string
  let locationChannelIds: string[]
  let locationProviderIds: string[]
  if (existingLocation) {
    locationId = existingLocation.id
    locationChannelIds = linkedIds(existingLocation.sales_channels)
    locationProviderIds = linkedIds(existingLocation.fulfillment_providers)
  } else {
    const { result } = await createStockLocationsWorkflow(container).run({
      input: {
        locations: [{ name: BASE.stockLocationName, address: { ...BASE.stockLocationAddress } }],
      },
    })
    const created = result[0]
    if (!created)
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        "seed-base: stock location missing after create",
      )
    locationId = created.id
    locationChannelIds = []
    locationProviderIds = []
    logger.info(`seed-base: created stock location "${BASE.stockLocationName}"`)
  }
  if (!locationChannelIds.includes(channelId)) {
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: locationId, add: [channelId] },
    })
  }
  if (!locationProviderIds.includes(BASE.manualFulfillmentProviderId)) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: BASE.manualFulfillmentProviderId },
    })
  }

  await seedDelivery(container, locationId)

  // 6. Store: name, INR only (tax-inclusive), defaults
  const { data: stores } = await query.graph({ entity: "store", fields: ["id", "name"] })
  const storeData = {
    name: BASE.storeName,
    supported_currencies: [
      { currency_code: BASE.currency, is_default: true, is_tax_inclusive: true },
    ],
    default_sales_channel_id: channelId,
    default_region_id: regionId,
    default_location_id: locationId,
  }
  const store = stores[0]
  if (store) {
    await updateStoresWorkflow(container).run({
      input: { selector: { id: store.id }, update: storeData },
    })
  } else {
    await createStoresWorkflow(container).run({ input: { stores: [storeData] } })
    logger.info(`seed-base: created store "${BASE.storeName}"`)
  }

  if (await loadSampleIfEmpty(container)) {
    logger.info("seed-base: loaded a sample of pincodes. For all of India: docs/pincode-list.md")
  }

  // The publishable key is public by design (it is sent by every browser), so printing it is safe.
  // The storefront needs it as NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY.
  logger.info(`seed-base: done. Storefront publishable key: ${keyToken}`)
}

/** Names are only shown to staff; customers see the label from src/shipping/options.ts. */
const DELIVERY_OPTIONS = [
  {
    code: "standard",
    name: "Standard delivery",
    description: "By courier, all over India",
    rule: "standard_possible",
  },
  {
    code: "same_day",
    name: "Same-day / next-day delivery",
    description: "By us, in Delhi NCR",
    rule: "same_day_possible",
  },
]
const DELIVERY_SET = "Delivery in India"

/** 5b. The two ways of delivery. Prices and rules aren't here: see src/shipping (Task 5.3). */
async function seedDelivery(container: MedusaContainer, locationId: string): Promise<void> {
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const sql = sqlFrom(container)

  const relations = ["service_zones"]
  let [set] = await fulfillment.listFulfillmentSets({ name: DELIVERY_SET }, { relations })
  set ??= await fulfillment.createFulfillmentSets({
    name: DELIVERY_SET,
    type: "shipping",
    service_zones: [
      { name: "India", geo_zones: [{ type: "country", country_code: BASE.countryCode }] },
    ],
  })
  const zoneId = set.service_zones[0]?.id
  if (!zoneId) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `seed-base: "${DELIVERY_SET}" has no zone`,
    )
  }
  const [linked] = await sql(
    "select 1 from location_fulfillment_set where fulfillment_set_id = ? and deleted_at is null",
    [set.id],
  )
  const [provider] = await sql(
    `select 1 from location_fulfillment_provider
     where stock_location_id = ? and fulfillment_provider_id = ? and deleted_at is null`,
    [locationId, DELIVERY_PROVIDER_ID],
  )
  const location = { [Modules.STOCK_LOCATION]: { stock_location_id: locationId } }
  if (!linked) {
    await link.create({ ...location, [Modules.FULFILLMENT]: { fulfillment_set_id: set.id } })
  }
  if (!provider) {
    await link.create({
      ...location,
      [Modules.FULFILLMENT]: { fulfillment_provider_id: DELIVERY_PROVIDER_ID },
    })
  }

  // Medusa makes a default profile itself; the products belong to it
  let [profile] = await fulfillment.listShippingProfiles({ type: "default" })
  if (!profile) {
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: "Default Shipping Profile", type: "default" }] },
    })
    profile = result[0]
  }
  const existing = await fulfillment.listShippingOptions({ service_zone: { id: zoneId } })
  const missing = DELIVERY_OPTIONS.filter(
    ({ code }) => !existing.some((option) => option.data?.id === code),
  )
  if (!missing.length || !profile) return
  const profileId = profile.id
  await createShippingOptionsWorkflow(container).run({
    input: missing.map(({ code, name, description, rule }) => ({
      name,
      price_type: "calculated" as const,
      service_zone_id: zoneId,
      shipping_profile_id: profileId,
      provider_id: DELIVERY_PROVIDER_ID,
      data: { id: code },
      type: { label: name, description, code },
      rules: [
        { attribute: rule, operator: "eq" as const, value: "true" },
        { attribute: "enabled_in_store", operator: "eq" as const, value: "true" },
        { attribute: "is_return", operator: "eq" as const, value: "false" },
      ],
    })),
  })
  logger(container).info(`seed-base: created ${missing.map((o) => `"${o.name}"`).join(" and ")}`)
}

const logger = (container: MedusaContainer) => container.resolve(ContainerRegistrationKeys.LOGGER)
