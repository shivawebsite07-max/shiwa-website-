import { model } from "@medusajs/framework/utils"

/**
 * Every change of a shop setting (rule 13). The newest row per key is the current value; rows are never changed or
 * deleted (a database trigger), so it always shows who changed what.
 */
const SettingChange = model.define(
  { name: "settingChange", tableName: "shop_setting_change" },
  {
    id: model.id({ prefix: "sset" }).primaryKey(),
    /** Counts up, so the newest row is certain */
    position: model.autoincrement(),
    key: model.text(),
    value: model.json(),
    changed_by: model.text(),
  },
)

export default SettingChange
