/** POST /admin/product-codes { prefix: "NS" }: gives out the next free code (Task 3.2). Each code only once. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { CODE_PREFIXES } from "../../../lib/catalogue"
import { JEWELLERY_MODULE } from "../../../modules/jewellery"
import type JewelleryModuleService from "../../../modules/jewellery/service"
import { parse } from "../../_lib"

const bodySchema = z.object({ prefix: z.enum(CODE_PREFIXES) }).strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { prefix } = parse(bodySchema, req.body)
  const code = await req.scope
    .resolve<JewelleryModuleService>(JEWELLERY_MODULE)
    .nextProductCode(prefix)
  res.status(201).json({ code })
}
