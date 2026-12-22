/** GET and POST /admin/search-synonyms: words that mean the same in a search (SR-03, Task 3.6). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { REINDEX_EVENT, emitEvent } from "../../../catalogue/events"
import { cleanTerms } from "../../../catalogue/search-text"
import { CATALOGUE_MODULE } from "../../../modules/catalogue"
import type CatalogueModuleService from "../../../modules/catalogue/service"
import { parse } from "../../_lib"

export const synonymSchema = z
  .object({
    /** The first word names the group */
    terms: z
      .array(z.string().max(60))
      .max(40)
      .transform(cleanTerms)
      .refine((terms) => terms.length >= 2, "needs at least 2 different words"),
    is_active: z.boolean().default(true),
  })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const synonyms = await req.scope
    .resolve<CatalogueModuleService>(CATALOGUE_MODULE)
    .listSearchSynonyms({}, { order: { label: "ASC" }, take: 1000 })
  res.json({ synonyms })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const input = parse(synonymSchema, req.body)
  const catalogue = req.scope.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
  const label = input.terms[0] as string
  const [same] = await catalogue.listSearchSynonyms({ label })
  if (same) {
    throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, `There is already a group "${label}".`)
  }
  const synonym = await catalogue.createSearchSynonyms({ ...input, label })
  await emitEvent(req.scope, REINDEX_EVENT, {})
  res.status(201).json({ synonym })
}
