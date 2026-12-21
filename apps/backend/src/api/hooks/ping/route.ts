/**
 * GET /hooks/ping (Task 2A.4): a harmless test route for the webhook tunnel. If
 * `curl https://<tunnel address>/hooks/ping` answers {"ok":true,...}, Razorpay, Shiprocket and Meta can reach
 * this computer's /hooks/* routes. It reads nothing and changes nothing. The real webhook routes
 * (/hooks/razorpay, /hooks/courier, /hooks/whatsapp) come in Phases 6, 9 and 10, each with its signature check.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

const querySchema = z.object({}).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  if (!querySchema.safeParse(req.query).success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This route takes no query parameters.")
  }
  res.setHeader("Cache-Control", "no-store")
  res.json({ ok: true, service: "shiva-jewel-backend", time: new Date().toISOString() })
}
