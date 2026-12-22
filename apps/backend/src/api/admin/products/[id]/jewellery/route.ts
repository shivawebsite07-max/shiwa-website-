/** GET and POST /admin/products/:id/jewellery: the jewellery details of a product and its sizes (Task 3.1). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"

import { sizeSuffix } from "../../../../../lib/catalogue"
import { sqlFrom, type Sql } from "../../../../../lib/db"
import { fromMedusaAmount } from "../../../../../lib/money"
import { JEWELLERY_MODULE } from "../../../../../modules/jewellery"
import type JewelleryModuleService from "../../../../../modules/jewellery/service"
import {
  productDetailsSchema,
  variantDetailsSchema,
} from "../../../../../modules/jewellery/validation"
import { saveJewelleryDetailsWorkflow } from "../../../../../workflows/catalogue/save-jewellery-details"
import { adminId, notFound, parse } from "../../../../_lib"

const paramsSchema = z.object({ id: z.string().regex(/^\w{1,64}$/) }).strict()
const bodySchema = z
  .object({
    details: productDetailsSchema,
    // The suffix follows from the size (SJ-BG-0310-2.6), so it is never typed
    variants: z.array(variantDetailsSchema.omit({ code_suffix: true })).max(50),
  })
  .strict()

type VariantRow = { id: string; title: string; sku: string | null; amount: string | null }

async function readProduct(sql: Sql, id: string) {
  const [product] = await sql<{ id: string; title: string; handle: string }>(
    "select id, title, handle from product where id = ? and deleted_at is null",
    [id],
  )
  if (!product) throw notFound("The product")
  const variants = await sql<VariantRow>(
    `select v.id, v.title, v.sku, p.amount::text as amount from product_variant v
     left join product_variant_price_set l on l.variant_id = v.id and l.deleted_at is null
     left join lateral (select amount from price where price_set_id = l.price_set_id and deleted_at is null
       and currency_code = 'inr' and price_list_id is null and coalesce(rules_count, 0) = 0
       order by amount limit 1) p on true
     where v.product_id = ? and v.deleted_at is null order by v.variant_rank, v.id`,
    [id],
  )
  return { product, variants }
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(paramsSchema, req.params)
  const { product, variants } = await readProduct(sqlFrom(req.scope), id)
  const jewellery = req.scope.resolve<JewelleryModuleService>(JEWELLERY_MODULE)
  const [details] = await jewellery.listProductDetails({ product_id: id })
  const variantDetails = await jewellery.listVariantDetails({ product_id: id }, { take: 100 })
  res.json({
    product,
    details: details ?? null,
    variants: variants.map(({ amount, ...variant }) => ({
      ...variant,
      price_paise: amount === null ? null : fromMedusaAmount(amount),
      details: variantDetails.find((d) => d.variant_id === variant.id) ?? null,
    })),
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { id } = parse(paramsSchema, req.params)
  const body = parse(bodySchema, req.body)
  const { variants } = await readProduct(sqlFrom(req.scope), id)
  const own = new Set(variants.map((v) => v.id))
  if (body.variants.some((v) => !own.has(v.variant_id))) throw notFound("The variant")
  if (body.variants.length !== own.size) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Every size needs its MRP and size.")
  }
  await saveJewelleryDetailsWorkflow(req.scope).run({
    input: {
      input: {
        product_id: id,
        details: body.details,
        variants: body.variants.map((v) => ({
          ...v,
          code_suffix: body.variants.length > 1 ? sizeSuffix(v.size) : null,
        })),
      },
      by: { source: "admin", changed_by: adminId(req) },
    },
  })
  return GET(req, res)
}
