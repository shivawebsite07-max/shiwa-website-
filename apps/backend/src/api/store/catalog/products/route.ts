/**
 * GET /store/catalog/products (Task 3.5; PL-01..PL-07, PD-08). Our own route next to Medusa's /store/products,
 * because Medusa can't filter by jewellery attributes, sort by real stock or count filters (docs/adr/0008).
 * All amounts are whole paise.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { LISTING_TAG } from "../../../../catalogue/events"
import {
  SORTS,
  countFacets,
  listProducts,
  type Filters,
  type Scope,
} from "../../../../catalogue/listing"
import { COLOURS, FINISHES, OCCASIONS, SIZES, STONES, STYLES } from "../../../../lib/catalogue"
import { sqlFrom } from "../../../../lib/db"
import { CATALOGUE_MODULE } from "../../../../modules/catalogue"
import type CatalogueModuleService from "../../../../modules/catalogue/service"
import { cachePublicly, notFound, parse, salesChannels } from "../../../_lib"

/** ?style=Rajwadi&style=Kundan-Polki or ?style=Rajwadi,Kundan-Polki */
const list = <T extends z.ZodType<string, string>>(item: T) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((value) =>
      [value]
        .flat()
        .flatMap((v) => v.split(","))
        .map((v) => v.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).max(30))
    .optional()
const handle = z.string().regex(/^[a-z0-9-]{1,120}$/)
const whole = (max: number) =>
  z
    .string()
    .regex(/^\d{1,12}$/)
    .transform(Number)
    .refine((v) => v <= max, `must be ${max} or less`)
const yes = z.enum(["true", "false"]).transform((v) => v === "true")

export const listingQuerySchema = z
  .object({
    category: list(handle),
    collection: handle.optional(),
    style: list(z.enum(STYLES)),
    occasion: list(z.enum(OCCASIONS)),
    finish: list(z.enum(FINISHES)),
    stones: list(z.enum(STONES)),
    colour: list(z.enum(COLOURS)),
    size: list(z.enum(SIZES)),
    min_price: whole(10 ** 11).optional(),
    max_price: whole(10 ** 11).optional(),
    min_discount: z.enum(["10", "20", "30"]).transform(Number).optional(),
    in_stock: yes.optional(),
    origin: z.enum(["india", "imported"]).optional(),
    country: list(z.string().regex(/^[A-Z]{2}$/)),
    sort: z.enum(SORTS).optional(),
    limit: whole(48).default(24),
    offset: whole(100_000).default(0),
    /** "false" when loading more of the same list */
    facets: yes.default(true),
  })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { collection, sort, limit, offset, facets, ...chosen } = parse(
    listingQuerySchema,
    req.query,
  )
  const scope: Scope = { salesChannelIds: salesChannels(req) }
  let order = sort
  let page: { handle: string; name: string } | undefined
  if (collection) {
    const catalogue = req.scope.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
    const [row] = await catalogue.listShopCollections({ handle: collection, is_active: true })
    if (!row) throw notFound("The collection")
    scope.rule = row.rule as Filters
    page = { handle: row.handle, name: row.name }
    order ??= z.enum(SORTS).catch("featured").parse(row.default_sort)
  }
  // Fields that weren't sent are undefined and simply don't filter
  const filters = chosen as Filters
  const sql = sqlFrom(req.scope)
  const [found, counts] = await Promise.all([
    listProducts(sql, scope, filters, { sort: order ?? "featured", limit, offset }),
    facets ? countFacets(sql, scope, filters) : undefined,
  ])
  cachePublicly(req, res, [LISTING_TAG])
  res.json({
    products: found.products,
    count: found.total,
    limit,
    offset,
    sort: order ?? "featured",
    ...(page ? { collection: page } : {}),
    ...(counts ? { facets: counts } : {}),
  })
}
