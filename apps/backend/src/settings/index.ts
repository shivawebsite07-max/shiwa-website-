/** Shop settings the owner can change without a new release (rule 13), with their limits and defaults. */
import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"

import { SHOP_SETTINGS_MODULE } from "../modules/shop-settings"
import type ShopSettingsModuleService from "../modules/shop-settings/service"

const count = (max: number, standard: number) => z.number().int().min(1).max(max).default(standard)

export const SETTINGS = {
  /** Defaults agreed by the owner: docs/decisions.md Part 3. A daily number of 0 stops that channel. */
  login_codes: z
    .object({
      per_receiver_10_min: count(10, 3),
      per_receiver_day: count(50, 10),
      per_ip_hour: count(1000, 20),
      email_per_day: z.number().int().min(0).max(10_000).default(300),
      whatsapp_per_day: z.number().int().min(0).max(10_000).default(500),
      /** Off until the shop's WhatsApp is connected (Phase 10) */
      whatsapp_login: z.boolean().default(false),
    })
    .strict(),
}

export type SettingName = keyof typeof SETTINGS
export type Setting<Name extends SettingName> = z.output<(typeof SETTINGS)[Name]>

const moduleOf = (container: MedusaContainer): ShopSettingsModuleService =>
  container.resolve(SHOP_SETTINGS_MODULE)

/** The value now. Missing parts take their default. */
export async function getSetting<Name extends SettingName>(
  container: MedusaContainer,
  name: Name,
): Promise<Setting<Name>> {
  const saved = await moduleOf(container).current(name)
  return SETTINGS[name].parse(saved ?? {}) as Setting<Name>
}

export async function saveSetting<Name extends SettingName>(
  container: MedusaContainer,
  name: Name,
  value: Setting<Name>,
  changedBy: string,
): Promise<void> {
  await moduleOf(container).change(name, SETTINGS[name].parse(value), changedBy)
}
