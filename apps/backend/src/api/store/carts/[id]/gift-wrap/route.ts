/**
 * POST /store/carts/:id/gift-wrap { message } and DELETE (Task 5.6; CT-08): a paid extra that only the customer adds.
 * What it costs is in the totals. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  addGiftWrap,
  giftWrapOf,
  giftWrapSchema,
  removeGiftWrap,
} from "../../../../../checkout/gift-wrap"
import { sqlFrom } from "../../../../../lib/db"
import { parse } from "../../../../_lib"

async function answer(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json({ gift_wrap: await giftWrapOf(sqlFrom(req.scope), String(req.params.id)) })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { message } = parse(giftWrapSchema, req.body ?? {})
  await addGiftWrap(sqlFrom(req.scope), String(req.params.id), message)
  await answer(req, res)
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  await removeGiftWrap(sqlFrom(req.scope), String(req.params.id))
  await answer(req, res)
}
