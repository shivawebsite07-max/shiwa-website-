/** POST /admin/shop-settings/:name: saves one whole group, and records who changed it (Task 5.1). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { SETTINGS, allSettings, saveSetting, type SettingName } from "../../../../settings"
import { adminId, notFound, parse } from "../../../_lib"

const isEditable = (name: string | undefined): name is Exclude<SettingName, "login_codes"> =>
  name !== undefined && name !== "login_codes" && Object.keys(SETTINGS).includes(name)

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { name } = req.params
  if (!isEditable(name)) throw notFound("This group of settings")
  // Every value has to be sent: a forgotten one must not silently jump back to its default
  const { value, version } = parse(
    z.object({ value: SETTINGS[name].required(), version: z.number().int().min(0) }).strict(),
    req.body,
  )
  await saveSetting(req.scope, name, value as never, adminId(req) ?? "admin", version)
  res.json({ setting: (await allSettings(req.scope))[name] })
}
