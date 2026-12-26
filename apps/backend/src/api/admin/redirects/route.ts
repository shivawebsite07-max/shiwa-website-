/** GET and POST /admin/redirects: old addresses and where they go (Task 3.2). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { REDIRECTS_MODULE } from "../../../modules/redirects"
import type RedirectsModuleService from "../../../modules/redirects/service"
import { adminId, parse } from "../../_lib"

const querySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    /** A part of the old or the new address */
    q: z.string().trim().max(200).default(""),
  })
  .strict()
const bodySchema = z
  .object({ from_path: z.string().min(1).max(500), to_path: z.string().min(1).max(500) })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { limit, offset, q } = parse(querySchema, req.query)
  const part = { $ilike: `%${q.replace(/[\\%_]/g, "\\$&")}%` }
  const [redirects, count] = await req.scope
    .resolve<RedirectsModuleService>(REDIRECTS_MODULE)
    .listAndCountRedirects(q ? { $or: [{ from_path: part }, { to_path: part }] } : {}, {
      take: limit,
      skip: offset,
      order: { created_at: "DESC" },
    })
  res.json({ redirects, count, limit, offset })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { from_path, to_path } = parse(bodySchema, req.body)
  const redirect = await req.scope
    .resolve<RedirectsModuleService>(REDIRECTS_MODULE)
    .addRedirect(from_path, to_path, adminId(req) ?? "admin")
  res.status(201).json({ redirect })
}
