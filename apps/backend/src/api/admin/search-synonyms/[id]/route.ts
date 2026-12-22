/** POST (change) and DELETE /admin/search-synonyms/:id. The search is rebuilt in the background. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { REINDEX_EVENT, emitEvent } from "../../../../catalogue/events"
import { CATALOGUE_MODULE } from "../../../../modules/catalogue"
import type CatalogueModuleService from "../../../../modules/catalogue/service"
import { parse } from "../../../_lib"
import { synonymSchema } from "../route"

const paramsSchema = z.object({ id: z.string().regex(/^\w{1,64}$/) }).strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(paramsSchema, req.params)
  const input = parse(synonymSchema, req.body)
  const catalogue = req.scope.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
  await catalogue.retrieveSearchSynonym(id)
  const label = input.terms[0] as string
  const [same] = await catalogue.listSearchSynonyms({ label })
  if (same && same.id !== id) {
    throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, `There is already a group "${label}".`)
  }
  const synonym = await catalogue.updateSearchSynonyms({ id, ...input, label })
  await emitEvent(req.scope, REINDEX_EVENT, {})
  res.json({ synonym })
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(paramsSchema, req.params)
  const catalogue = req.scope.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
  await catalogue.retrieveSearchSynonym(id)
  // Kept as a deleted row, so the seed doesn't bring it back
  await catalogue.softDeleteSearchSynonyms([id])
  await emitEvent(req.scope, REINDEX_EVENT, {})
  res.json({ id, deleted: true })
}
