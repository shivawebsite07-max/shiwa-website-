import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import SettingChange from "./models/setting-change"

type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }

/** Saves changes; what may be saved, the defaults and reading are in src/settings. */
class ShopSettingsModuleService extends MedusaService({ SettingChange }) {
  /** One change at a time per key, so the version check and the recorded old value are always right. */
  @InjectTransactionManager()
  async change(
    key: string,
    value: unknown,
    changedBy: string,
    { standard, version }: { standard: unknown; version?: number },
    @MedusaContext() context: Context = {},
  ): Promise<"saved" | "unchanged" | "outdated"> {
    const sql = context.transactionManager as unknown as SqlManager
    await sql.execute("select pg_advisory_xact_lock(hashtext('shop_setting'), hashtext(?))", [key])
    const [now] = await sql.execute<{ value: unknown; position: number }[]>(
      "select value, position from shop_setting_change where key = ? order by position desc limit 1",
      [key],
    )
    if (version !== undefined && version !== (now?.position ?? 0)) return "outdated"
    const rows = await sql.execute<unknown[]>(
      `insert into shop_setting_change (id, key, value, previous, changed_by)
       select ?, ?, new.value, new.previous, ?
       from (select ?::jsonb as value, ?::jsonb as previous) new
       where new.value is distinct from new.previous
       returning id`,
      [
        generateEntityId(undefined, "sset"),
        key,
        changedBy,
        JSON.stringify(value),
        JSON.stringify(now?.value ?? standard),
      ],
    )
    return rows.length ? "saved" : "unchanged"
  }
}

export default ShopSettingsModuleService
