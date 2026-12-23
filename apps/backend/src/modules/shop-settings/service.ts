import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import SettingChange from "./models/setting-change"

type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }

/** Saved values only; what may be saved and the defaults are in src/settings. */
class ShopSettingsModuleService extends MedusaService({ SettingChange }) {
  @InjectTransactionManager()
  async current(key: string, @MedusaContext() context: Context = {}): Promise<unknown> {
    const sql = context.transactionManager as unknown as SqlManager
    const [row] = await sql.execute<{ value: unknown }[]>(
      "select value from shop_setting_change where key = ? order by position desc limit 1",
      [key],
    )
    return row?.value
  }

  @InjectTransactionManager()
  async change(
    key: string,
    value: unknown,
    changedBy: string,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    const sql = context.transactionManager as unknown as SqlManager
    await sql.execute(
      "insert into shop_setting_change (id, key, value, changed_by) values (?, ?, ?::jsonb, ?)",
      [generateEntityId(undefined, "sset"), key, JSON.stringify(value), changedBy],
    )
  }
}

export default ShopSettingsModuleService
