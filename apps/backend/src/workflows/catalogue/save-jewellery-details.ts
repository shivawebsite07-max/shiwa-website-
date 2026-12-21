import { ProductWorkflowEvents } from "@medusajs/framework/utils"
import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
  type WorkflowData,
} from "@medusajs/framework/workflows-sdk"
import {
  emitEventStep,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows"

import type { ChangedBy } from "../../modules/jewellery/service"
import type { SaveDetailsInput } from "../../modules/jewellery/validation"
import { assertWithinMrpStep, planCodesStep, saveJewelleryDetailsStep } from "./steps"

/** Saves jewellery details (admin). Refuses an MRP below the current selling price; all or nothing. */
export const saveJewelleryDetailsWorkflow = createWorkflow(
  "save-jewellery-details-workflow",
  (data: WorkflowData<{ input: SaveDetailsInput; by: ChangedBy }>) => {
    const saved = saveJewelleryDetailsStep(data)
    const variantIds = transform({ data }, ({ data }) =>
      data.input.variants.map((variant) => variant.variant_id),
    )
    assertWithinMrpStep({ variantIds })

    // A product made by hand in admin gets its code into its address and its (empty) SKUs
    const plan = planCodesStep({ productId: data.input.product_id })
    when("add-code-to-handle", { plan }, ({ plan }) => plan.products.length > 0).then(() => {
      updateProductsWorkflow.runAsStep({ input: { products: plan.products } })
    })
    when("add-skus", { plan }, ({ plan }) => plan.variants.length > 0).then(() => {
      updateProductVariantsWorkflow.runAsStep({ input: { product_variants: plan.variants } })
    })
    when({ saved }, ({ saved }) => saved.changed).then(() => {
      // The usual product event, so every index and page that depends on the product is refreshed
      emitEventStep({
        eventName: ProductWorkflowEvents.UPDATED,
        data: transform({ data }, ({ data }) => [{ id: data.input.product_id }]),
      })
    })
    return new WorkflowResponse(saved)
  },
)
