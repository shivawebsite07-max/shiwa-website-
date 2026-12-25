import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import {
  describeAboveMrp,
  findImpossiblePrices,
  findPricesAboveMrp,
} from "../../catalogue/mrp-check"
import { productHandle, variantSku, type Size } from "../../lib/catalogue"
import { sqlFrom } from "../../lib/db"
import { JEWELLERY_MODULE } from "../../modules/jewellery"
import type JewelleryModuleService from "../../modules/jewellery/service"
import type { ChangedBy } from "../../modules/jewellery/service"
import type { SaveDetailsInput } from "../../modules/jewellery/validation"

/** Refuses a price above the MRP, below ₹1 or with part of a paisa. */
export async function assertWithinMrp(
  container: MedusaContainer,
  variantIds: string[],
): Promise<void> {
  const sql = sqlFrom(container)
  const above = await findPricesAboveMrp(sql, variantIds)
  const impossible = await findImpossiblePrices(sql, variantIds)
  const problem = describeAboveMrp(above) || impossible.join("; ")
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
}

/** Fails the workflow (and so undoes it) if a selling price is above the MRP or can't be a price. */
export const assertWithinMrpStep = createStep(
  "assert-within-mrp",
  async ({ variantIds }: { variantIds: string[] }, { container }) => {
    await assertWithinMrp(container, variantIds)
    return new StepResponse(undefined)
  },
)

export const saveJewelleryDetailsStep = createStep(
  "save-jewellery-details",
  async ({ input, by }: { input: SaveDetailsInput; by: ChangedBy }, { container }) => {
    const jewellery = container.resolve<JewelleryModuleService>(JEWELLERY_MODULE)
    const { changed, before } = await jewellery.saveDetails(input, by)
    return new StepResponse({ changed }, before)
  },
  async (before, { container }) => {
    if (!before) return
    await container.resolve<JewelleryModuleService>(JEWELLERY_MODULE).restoreDetails(before)
  },
)

/** What is still missing of the code on the product itself. Changes nothing. */
export const planCodesStep = createStep(
  "plan-codes",
  async ({ productId }: { productId: string }, { container }) => {
    const sql = sqlFrom(container)
    const [product] = await sql<{ handle: string; code: string }>(
      `select p.handle, d.product_code as code from product p
       join jewellery_product_details d on d.product_id = p.id where p.id = ?`,
      [productId],
    )
    const variants = await sql<{ id: string; sku: string | null; size: Size }>(
      `select v.id, v.sku, d.size from product_variant v join jewellery_variant_details d on d.variant_id = v.id
       where v.product_id = ? and v.deleted_at is null`,
      [productId],
    )
    const complete = !product || product.handle.endsWith(product.code.toLowerCase())
    return new StepResponse({
      products: complete
        ? []
        : [{ id: productId, handle: productHandle(product.handle, product.code) }],
      variants: product
        ? variants
            .filter((variant) => !variant.sku)
            .map(({ id, size }) => ({ id, sku: variantSku(product.code, size, variants.length) }))
        : [],
    })
  },
)
