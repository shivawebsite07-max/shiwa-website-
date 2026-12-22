/**
 * GET and PUT /store/customers/me/preferences: marketing by email and WhatsApp, on or off at any time (AC-04, HM-11).
 * PUT { marketing_email?, marketing_whatsapp?, notice_version?, source? }; notice_version is needed only to agree.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { noticeVersion, preferencesOf, saveChoices } from "../../../../../privacy/consent"
import { CURRENT_NOTICE } from "../../../../../privacy/notice"
import { parse } from "../../../../_lib"

const bodySchema = z
  .object({
    marketing_email: z.boolean().optional(),
    marketing_whatsapp: z.boolean().optional(),
    notice_version: noticeVersion,
    source: z.enum(["account", "signup_form"]).default("account"),
  })
  .strict()
  .refine((body) => body.marketing_email !== undefined || body.marketing_whatsapp !== undefined, {
    message: "Choose marketing_email or marketing_whatsapp",
  })

async function answer(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({
    preferences: await preferencesOf(req.scope, req.auth_context.actor_id),
    notice_version: CURRENT_NOTICE,
  })
}

export const GET = answer

export async function PUT(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { notice_version, source, ...choices } = parse(bodySchema, req.body)
  await saveChoices(req, { customer_id: req.auth_context.actor_id }, choices, {
    source,
    notice_version,
  })
  await answer(req, res)
}
