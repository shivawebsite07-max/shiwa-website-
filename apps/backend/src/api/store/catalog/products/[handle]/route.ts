/** GET /store/catalog/products/:handle: everything for a product page (Tasks 3.1, 3.5; PD-03..PD-09). Paise. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { productDetail } from "../../../../../catalogue/detail"
import { productTag } from "../../../../../catalogue/events"
import { sqlFrom } from "../../../../../lib/db"
import { cachePublicly, notFound, parse, salesChannels } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const { handle } = parse(z.object({ handle: z.string().max(200) }).strict(), req.params)
  const product = await productDetail(sqlFrom(req.scope), salesChannels(req), handle)
  if (!product) throw notFound("The product")
  cachePublicly(req, res, ["products", productTag(product.id)])
  res.json({ product })
}
