/** GET /admin/shop-settings: every group with its values and version (Task 5.1, AD-13, AD-22). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PAN_ABOVE_PAISE, allSettings } from "../../../settings"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  // Login codes have their own page, with today's counts
  const { login_codes: _, ...settings } = await allSettings(req.scope)
  res.json({ settings, fixed: { pan_required_above_paise: PAN_ABOVE_PAISE } })
}
