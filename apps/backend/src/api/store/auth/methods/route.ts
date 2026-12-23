/** GET /store/auth/methods: whether the login page offers email, WhatsApp or both (AC-01). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { loginMethods } from "../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json(await loginMethods(req.scope))
}
