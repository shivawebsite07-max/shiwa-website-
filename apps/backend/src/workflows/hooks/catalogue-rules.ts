/**
 * Our rules inside Medusa's own product and category workflows (Tasks 3.1, 3.2). They run whichever way a product
 * is changed (admin screen, API, import), and an error here makes Medusa undo the whole change.
 * Medusa allows one handler per hook, so all of ours live here.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createProductVariantsWorkflow,
  deleteProductCategoriesWorkflow,
  deleteProductsWorkflow,
  updateProductCategoriesWorkflow,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows"

import { categoryPaths, productPaths, recordPaths, undoPaths } from "../../catalogue/paths"
import { RESERVED_TOP_LEVEL } from "../../lib/catalogue"
import { sqlFrom } from "../../lib/db"
import { REDIRECTS_MODULE } from "../../modules/redirects"
import type RedirectsModuleService from "../../modules/redirects/service"
import type { PathChange } from "../../modules/redirects/service"
import { assertWithinMrp } from "../catalogue/steps"

/** The import raises price and MRP together, so it makes the check itself once both are saved. */
export const SKIP_MRP_CHECK = "shiva_skip_mrp_check"

async function assertHandlesEndWithCode(container: MedusaContainer, ids: string[]): Promise<void> {
  const wrong = await sqlFrom(container)<{ handle: string; product_code: string }>(
    `select p.handle, d.product_code from product p join jewellery_product_details d on d.product_id = p.id
     where p.id = any(?) and p.deleted_at is null and p.handle not like '%' || lower(d.product_code)`,
    [ids],
  )
  if (wrong[0]) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `The handle "${wrong[0].handle}" must end with the product code: …-${wrong[0].product_code.toLowerCase()}`,
    )
  }
}

async function variantIdsOf(container: MedusaContainer, productIds: string[]): Promise<string[]> {
  const rows = await sqlFrom(container)<{ id: string }>(
    "select id from product_variant where product_id = any(?) and deleted_at is null",
    [productIds],
  )
  return rows.map((row) => row.id)
}

async function undo(
  changes: PathChange[] | undefined,
  { container }: { container: MedusaContainer },
) {
  if (changes) await undoPaths(container, changes)
}

createProductsWorkflow.hooks.productsCreated(async ({ products }, { container }) => {
  const ids = products.map((p) => p.id)
  await assertWithinMrp(container, await variantIdsOf(container, ids))
  const paths = await productPaths(container, ids)
  return new StepResponse(undefined, await recordPaths(container, paths))
}, undo)

updateProductsWorkflow.hooks.productsUpdated(
  async ({ products, additional_data }, { container }) => {
    const ids = products.map((p) => p.id)
    await assertHandlesEndWithCode(container, ids)
    if (!additional_data?.[SKIP_MRP_CHECK]) {
      await assertWithinMrp(container, await variantIdsOf(container, ids))
    }
    return new StepResponse(
      undefined,
      await recordPaths(container, await productPaths(container, ids)),
    )
  },
  undo,
)

createProductVariantsWorkflow.hooks.productVariantsCreated(
  async ({ product_variants }, { container }) => {
    await assertWithinMrp(
      container,
      product_variants.map((v) => v.id),
    )
    return new StepResponse(undefined)
  },
)

updateProductVariantsWorkflow.hooks.productVariantsUpdated(
  async ({ product_variants, additional_data }, { container }) => {
    if (!additional_data?.[SKIP_MRP_CHECK]) {
      await assertWithinMrp(
        container,
        product_variants.map((v) => v.id),
      )
    }
    return new StepResponse(undefined)
  },
)

deleteProductsWorkflow.hooks.productsDeleted(async ({ ids }, { container }) => {
  const redirects = container.resolve<RedirectsModuleService>(REDIRECTS_MODULE)
  for (const id of ids) await redirects.forgetEntity("product", id)
  return new StepResponse(undefined)
})

async function recordCategories(container: MedusaContainer): Promise<PathChange[]> {
  const paths = await categoryPaths(container)
  const taken = paths.find((p) =>
    (RESERVED_TOP_LEVEL as readonly string[]).includes(p.path.slice(1, -1)),
  )
  if (taken) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${taken.path} is a page of the shop, so a category can't use that address.`,
    )
  }
  return recordPaths(container, paths)
}

createProductCategoriesWorkflow.hooks.categoriesCreated(
  async (_input, { container }) => new StepResponse(undefined, await recordCategories(container)),
  undo,
)

updateProductCategoriesWorkflow.hooks.categoriesUpdated(
  async (_input, { container }) => new StepResponse(undefined, await recordCategories(container)),
  undo,
)

deleteProductCategoriesWorkflow.hooks.categoriesDeleted(async ({ ids }, { container }) => {
  const redirects = container.resolve<RedirectsModuleService>(REDIRECTS_MODULE)
  for (const id of ids) await redirects.forgetEntity("category", id)
  return new StepResponse(undefined)
})
