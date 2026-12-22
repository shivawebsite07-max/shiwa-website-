/** POST /admin/products/:id/duplicate: a draft copy with a new code, no photos and no stock (Task 3.3). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"

import { readCurrentProducts, shopContext } from "../../../../../catalogue/import/current"
import { productHandle, readProductCode } from "../../../../../lib/catalogue"
import { sqlFrom } from "../../../../../lib/db"
import { JEWELLERY_MODULE } from "../../../../../modules/jewellery"
import type JewelleryModuleService from "../../../../../modules/jewellery/service"
import {
  prepareSave,
  saveCatalogueProductWorkflow,
} from "../../../../../workflows/catalogue/save-catalogue-product"
import { adminId, notFound, parse } from "../../../../_lib"

const paramsSchema = z.object({ id: z.string().regex(/^\w{1,64}$/) }).strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(paramsSchema, req.params)
  parse(z.object({}).strict(), req.body ?? {})
  const jewellery = req.scope.resolve<JewelleryModuleService>(JEWELLERY_MODULE)
  const [details] = await jewellery.listProductDetails({ product_id: id })
  if (!details) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Save this product's jewellery details first; then it can be copied.",
    )
  }
  const shop = await shopContext(req.scope)
  const products = await readCurrentProducts(sqlFrom(req.scope), shop.locationId, [
    details.product_code,
  ])
  const original = products.get(details.product_code)
  const parts = readProductCode(details.product_code)
  if (!original || original.deleted || !parts) throw notFound("The product")
  if (!original.product.category) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Put this product in one of the shop's sub-categories first; then it can be copied.",
    )
  }
  const code = await jewellery.nextProductCode(parts.prefix)
  const wanted = {
    ...original.product,
    code,
    handle: productHandle(original.product.name, code),
    // Its own photos, video and stock count are still to come
    images: [],
    videoUrl: null,
    sizes: original.product.sizes.map((s) => ({ ...s, stock: 0 })),
  }
  const prepared = await prepareSave(req.scope, shop, wanted)
  const { result } = await saveCatalogueProductWorkflow(req.scope).run({
    input: {
      wanted,
      staged: [],
      publish: false,
      by: { source: "admin", changed_by: adminId(req) },
      shop: prepared.shop,
      current: null,
    },
  })
  res.status(201).json({ product: { id: result.product_id, code, handle: wanted.handle } })
}
