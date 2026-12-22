/**
 * POST /store/carts/:id/consent { marketing_email?: true, marketing_whatsapp?: true, notice_version }: the separate,
 * unticked marketing boxes at checkout, also for guests (CO-09). Only a ticked box is sent: leaving one empty is not
 * a withdrawal. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { noticeVersion, saveChoices } from "../../../../../privacy/consent"
import { parse } from "../../../../_lib"

const bodySchema = z
  .object({
    marketing_email: z.literal(true).optional(),
    marketing_whatsapp: z.literal(true).optional(),
    notice_version: noticeVersion,
  })
  .strict()
  .refine((body) => body.marketing_email || body.marketing_whatsapp, {
    message: "Choose marketing_email or marketing_whatsapp",
  })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { notice_version, ...choices } = parse(bodySchema, req.body)
  const [cart] = await sqlFrom(req.scope)<{ customer_id: string | null }>(
    "select customer_id from cart where id = ?",
    [String(req.params.id)],
  )
  if (!cart?.customer_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Enter your email address first.")
  }
  await saveChoices(req, { customer_id: cart.customer_id }, choices, {
    source: "checkout",
    notice_version,
  })
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({ ok: true })
}
