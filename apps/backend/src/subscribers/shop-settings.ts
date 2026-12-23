import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { ALL_TAGS, REVALIDATE_EVENT, emitEvent } from "../catalogue/events"
import { refreshAllProducts, refreshSalesCounts } from "../catalogue/indexer"
import { sqlFrom } from "../lib/db"
import { SETTING_CHANGED_EVENT, getSetting, type SettingName } from "../settings"

/** Values the listing keeps ready (stock buffer, units sold, New arrivals) follow the settings (Task 5.1). */
export default async function shopSettingsChanged({
  event: { data },
  container,
}: SubscriberArgs<{ name: SettingName }>): Promise<void> {
  if (data.name !== "catalogue") return
  const { new_for_days } = await getSetting(container, "catalogue")
  await sqlFrom(container)(
    `update shop_collection set rule = jsonb_set(rule, '{new_within_days}', to_jsonb(?::int)), updated_at = now()
     where handle = 'new-arrivals' and rule->'new_within_days' is not null`,
    [new_for_days],
  )
  await refreshAllProducts(container)
  await refreshSalesCounts(container)
  await emitEvent(container, REVALIDATE_EVENT, { tags: ALL_TAGS })
}

export const config: SubscriberConfig = {
  event: SETTING_CHANGED_EVENT,
  context: { subscriberId: "shop-settings-catalogue" },
}
