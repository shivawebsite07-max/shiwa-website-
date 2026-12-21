import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { updatePriceListsWorkflow, createPriceListsWorkflow } from "@medusajs/medusa/core-flows"

import { shopContext } from "../../src/catalogue/import/current"
import { refreshProducts } from "../../src/catalogue/indexer"
import { syncPriceHistory } from "../../src/catalogue/price-history"
import type { ProductInput } from "../../src/lib/catalogue"
import { productHandle } from "../../src/lib/catalogue"
import { sqlFrom } from "../../src/lib/db"
import type { ChangedBy } from "../../src/modules/jewellery/service"
import seedBase from "../../src/scripts/seed-base"
import seedCatalogue from "../../src/scripts/seed-catalogue"
import {
  prepareSave,
  saveCatalogueProductWorkflow,
} from "../../src/workflows/catalogue/save-catalogue-product"

export async function seedShop(
  container: MedusaContainer,
): Promise<{ key: string; channelId: string }> {
  await seedBase({ container, args: [] })
  await seedCatalogue({ container, args: [] })
  const [row] = await sqlFrom(container)<{ token: string; channel: string }>(
    `select k.token, s.default_sales_channel_id as channel from api_key k, store s where k.type = 'publishable'`,
  )
  return { key: row?.token ?? "", channelId: row?.channel ?? "" }
}

/** A complete, fake sheet product. */
export function sheetProduct(code: string, changes: Partial<ProductInput> = {}): ProductInput {
  const name = changes.name ?? `Test piece ${code}`
  return {
    code,
    handle: productHandle(name, code),
    name,
    category: "Necklace Sets",
    subCategory: "Rani Haar",
    variantGroup: null,
    styles: ["Rajwadi"],
    occasions: ["Festive"],
    finish: "Gold plated",
    baseMetal: "Brass alloy",
    stones: ["Kundan"],
    colours: ["Red"],
    setContents: "1 necklace",
    netQuantity: "1 piece",
    weightDecigrams: 500,
    dimensions: null,
    closure: null,
    sizes: [{ size: "Free size", stock: 5 }],
    antiTarnish: false,
    mrpPaise: 200_000,
    pricePaise: 150_000,
    hsn: "7117",
    gstRateBp: 300,
    country: { code: "IN", name: "India" },
    makerImporter: "Fake Maker, 1 Test Road, New Delhi 110001",
    returnable: true,
    madeToOrderDays: null,
    images: [],
    videoUrl: null,
    description: "A fake product for tests.",
    careNotes: "Keep dry.",
    seoTitle: null,
    seoDescription: null,
    ...changes,
  }
}

export const TEST_ADMIN: ChangedBy = { source: "import", changed_by: "test" }

/** Creates or updates a product through the real workflow and refreshes the index. Returns the product id. */
export async function saveProduct(
  container: MedusaContainer,
  wanted: ProductInput,
  { publish = true, refresh = true } = {},
): Promise<string> {
  const prepared = await prepareSave(container, await shopContext(container), wanted)
  const { result } = await saveCatalogueProductWorkflow(container).run({
    input: {
      wanted,
      staged: [],
      publish,
      by: TEST_ADMIN,
      shop: prepared.shop,
      current: prepared.current ?? null,
    },
  })
  await syncPriceHistory(container, await variantIds(container, result.product_id), {
    by: TEST_ADMIN,
  })
  if (refresh) await refreshProducts(container, [result.product_id])
  return result.product_id
}

export async function variantIds(container: MedusaContainer, productId: string): Promise<string[]> {
  const rows = await sqlFrom(container)<{ id: string }>(
    "select id from product_variant where product_id = ? and deleted_at is null order by variant_rank",
    [productId],
  )
  return rows.map((row) => row.id)
}

/** A sale made the way the owner makes one: a Medusa price list. Amounts in rupees. */
export async function createSale(
  container: MedusaContainer,
  prices: { variant_id: string; amount: number }[],
  { starts_at, ends_at }: { starts_at?: Date; ends_at?: Date } = {},
): Promise<string> {
  const { result } = await createPriceListsWorkflow(container).run({
    input: {
      price_lists_data: [
        {
          title: "Test sale",
          description: "Test sale",
          status: "active",
          type: "sale",
          ...(starts_at ? { starts_at: starts_at.toISOString() } : {}),
          ...(ends_at ? { ends_at: ends_at.toISOString() } : {}),
          prices: prices.map((p) => ({ ...p, currency_code: "inr" })),
        },
      ] as never,
    },
  })
  return result[0]?.id as string
}

export async function endSale(
  container: MedusaContainer,
  id: string,
  ends_at: Date,
): Promise<void> {
  await updatePriceListsWorkflow(container).run({
    input: { price_lists_data: [{ id, ends_at: ends_at.toISOString() }] as never },
  })
}

/** Waits for work done by the event queue. */
export async function eventually<T>(
  check: () => Promise<T>,
  { timeoutMs = 20_000 } = {},
): Promise<T> {
  const end = Date.now() + timeoutMs
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > end) throw error
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
}

/** The message of a refused change ("" if it was accepted). Workflow errors come from another Jest realm. */
export async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work
    return ""
  } catch (error) {
    return String((error as { message?: string }).message ?? error)
  }
}

/** Headers of a fake admin user, for the admin API. */
export async function adminHeaders(
  container: MedusaContainer,
): Promise<{ headers: { authorization: string }; userId: string }> {
  const user = await container
    .resolve(Modules.USER)
    .createUsers({ email: `admin-${Date.now()}@example.com` })
  const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
    provider_identities: [{ provider: "emailpass", entity_id: user.email }],
    app_metadata: { user_id: user.id },
  })
  const { http } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
  const token = generateJwtToken(
    { actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} },
    { secret: http.jwtSecret as string, expiresIn: "1h" },
  )
  return { headers: { authorization: `Bearer ${token}` }, userId: user.id }
}
