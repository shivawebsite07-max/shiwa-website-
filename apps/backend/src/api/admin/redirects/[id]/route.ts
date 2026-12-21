import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { REDIRECTS_MODULE } from "../../../../modules/redirects"
import type RedirectsModuleService from "../../../../modules/redirects/service"
import { parse } from "../../../_lib"

/** DELETE /admin/redirects/:id. The old address answers "page not found" afterwards. */
export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(z.object({ id: z.string().regex(/^\w{1,64}$/) }).strict(), req.params)
  const redirects = req.scope.resolve<RedirectsModuleService>(REDIRECTS_MODULE)
  // Answers 404 for an unknown id
  await redirects.retrieveRedirect(id)
  await redirects.deleteRedirects([id])
  res.json({ id, deleted: true })
}
