/**
 * POST /store/consent/email { token, marketing_email }: yes or no to offers through the link in our email, for people
 * without an account (CO-09, PRD §20). The answer is the same whether something was stored or not.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { answerLink } from "../../../../privacy/marketing-link"
import { parse } from "../../../_lib"

const bodySchema = z
  .object({ token: z.string().regex(/^[\w-]{40,1000}$/), marketing_email: z.boolean() })
  .strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { token, marketing_email } = parse(bodySchema, req.body)
  await answerLink(req, token, marketing_email)
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({ marketing_email })
}
