/**
 * GET /store/consent: the version of the privacy notice to show next to a consent box.
 * POST { analytics_cookies, ads_cookies, notice_version?, anonymous_id? }: a visitor's cookie choice (GL-06). It
 * belongs to the browser, also when somebody is logged in. The storefront keeps the choice and the id in a cookie.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { letterId } from "../../../lib/letter-id"
import { noticeVersion, saveChoices } from "../../../privacy/consent"
import { CURRENT_NOTICE } from "../../../privacy/notice"
import { parse } from "../../_lib"

export function GET(_req: MedusaRequest, res: MedusaResponse): void {
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({ notice_version: CURRENT_NOTICE })
}

/** Both choices are required, so a box the visitor never saw can't count as a yes or no. */
const bodySchema = z
  .object({
    analytics_cookies: z.boolean(),
    ads_cookies: z.boolean(),
    notice_version: noticeVersion,
    anonymous_id: z
      .string()
      .regex(/^anon_[a-p]{32}$/)
      .optional(),
  })
  .strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const {
    notice_version,
    anonymous_id = letterId("anon"),
    ...choices
  } = parse(bodySchema, req.body)
  await saveChoices(req, { anonymous_id }, choices, { source: "banner", notice_version })
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({ anonymous_id, ...choices })
}
