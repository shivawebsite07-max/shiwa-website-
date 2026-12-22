/** GET /store/catalog/collections: "Other ways to shop" for the menu and home page (PRD §13). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { LISTING_TAG } from "../../../../catalogue/events"
import { CATALOGUE_MODULE } from "../../../../modules/catalogue"
import type CatalogueModuleService from "../../../../modules/catalogue/service"
import { cachePublicly, parse } from "../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const rows = await req.scope
    .resolve<CatalogueModuleService>(CATALOGUE_MODULE)
    .listShopCollections({ is_active: true }, { order: { rank: "ASC" }, take: 200 })
  cachePublicly(req, res, [LISTING_TAG])
  res.json({
    collections: rows.map(({ handle, name, kind }) => ({ handle, name, kind })),
  })
}
