/** GET and POST /admin/login-codes: limits for login codes, and how many were sent today (PRD §12). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { loginsOf } from "../../../auth/codes"
import { whatsAppProvider } from "../../../lib/whatsapp/config"
import { SETTINGS, getSetting, saveSetting } from "../../../settings"
import { adminId, parse } from "../../_lib"

async function answer(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({
    settings: await getSetting(req.scope, "login_codes"),
    today: await loginsOf(req.scope).codesToday(),
    /** "test inbox": messages are only shown on the shop's own computer until Phase 10 */
    whatsapp: whatsAppProvider(process.env) === "off" ? "off" : "test inbox",
  })
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  await answer(req, res)
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const settings = parse(SETTINGS.login_codes.required(), req.body)
  if (settings.whatsapp_login && whatsAppProvider(process.env) === "off") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "WhatsApp is not connected, so WhatsApp login can't be switched on.",
    )
  }
  await saveSetting(req.scope, "login_codes", settings, adminId(req) ?? "admin")
  await answer(req, res)
}
