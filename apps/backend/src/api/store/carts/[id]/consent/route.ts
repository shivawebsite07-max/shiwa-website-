/**
 * POST /store/carts/:id/consent { marketing_email?: true, marketing_whatsapp?: true, notice_version }: the separate,
 * unticked marketing boxes at checkout (CO-09). Only a ticked box is sent: leaving one empty is not a withdrawal.
 * guardOwnership has checked the cart.
 *
 * Answers which choices are `saved`, which wait until the guest says yes in the email we send (`to_confirm`), and which
 * need a login (`needs_login`): nothing proves the email or phone number that a guest typed.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { MARKETING, noticeVersion, saveChoices } from "../../../../../privacy/consent"
import { askToConfirm } from "../../../../../privacy/marketing-link"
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
  const [cart] = await sqlFrom(req.scope)<{
    customer_id: string | null
    email: string | null
    has_account: boolean | null
  }>(
    `select c.customer_id, c.email, u.has_account from cart c left join customer u on u.id = c.customer_id
     where c.id = ?`,
    [String(req.params.id)],
  )
  if (!cart?.customer_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Enter your email address first.")
  }
  if (!notice_version) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "notice_version: name the privacy notice that was shown",
    )
  }
  const chosen = MARKETING.filter((purpose) => choices[purpose])
  const answer = { saved: [] as string[], to_confirm: [] as string[], needs_login: [] as string[] }
  if (cart.has_account) {
    const subject = { customer_id: cart.customer_id }
    await saveChoices(req, subject, choices, { source: "checkout", notice_version })
    answer.saved = chosen
  } else {
    for (const purpose of chosen) {
      if (purpose === "marketing_email" && cart.email) {
        await askToConfirm(req, cart.email, notice_version)
        answer.to_confirm.push(purpose)
      } else answer.needs_login.push(purpose)
    }
  }
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json(answer)
}
