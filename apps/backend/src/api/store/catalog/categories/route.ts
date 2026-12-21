/** GET /store/catalog/categories: the menu tree with page addresses (PRD §13). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { LISTING_TAG } from "../../../../catalogue/events"
import { categoryPath } from "../../../../lib/catalogue"
import { sqlFrom } from "../../../../lib/db"
import { cachePublicly, parse } from "../../../_lib"

type Row = { id: string; parent: string | null; name: string; handle: string; description: string }

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const rows = await sqlFrom(req.scope)<Row>(
    `select id, parent_category_id as parent, name, handle, description from product_category
     where deleted_at is null and is_active and not is_internal order by rank, id`,
  )
  const branch = (parent: string | null, above: string[]): unknown[] =>
    rows
      .filter((row) => row.parent === parent)
      .map(({ id, name, handle, description }) => ({
        id,
        name,
        handle,
        description,
        path: categoryPath([...above, handle]),
        children: branch(id, [...above, handle]),
      }))
  cachePublicly(req, res, [LISTING_TAG])
  res.json({ categories: branch(null, []) })
}
