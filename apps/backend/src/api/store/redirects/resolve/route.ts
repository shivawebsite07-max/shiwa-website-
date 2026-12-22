/**
 * GET /store/redirects/resolve?path=/product/old-name-sj-ns-0142/ (Task 3.2, T26). The storefront asks this when a
 * page isn't found: { redirect: { to_path, status: 301 } }, or { redirect: null } for a real 404.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { REDIRECTS_MODULE } from "../../../../modules/redirects"
import type RedirectsModuleService from "../../../../modules/redirects/service"
import { cachePublicly, parse } from "../../../_lib"

const querySchema = z.object({ path: z.string().min(1).max(500) }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { path } = parse(querySchema, req.query)
  const redirect = await req.scope
    .resolve<RedirectsModuleService>(REDIRECTS_MODULE)
    .resolvePath(path)
  cachePublicly(req, res, ["redirects"])
  res.json({ redirect })
}
