import { model } from "@medusajs/framework/utils"

/** A permanent (301) redirect from an old address of the shop to the current one (PRD §13, §19 SEO, T26). */
const Redirect = model.define(
  { name: "redirect", tableName: "shop_redirect" },
  {
    id: model.id({ prefix: "redir" }).primaryKey(),
    from_path: model.text().unique(),
    to_path: model.text().index(),
    status: model.number().default(301),
    /** Admin user id, or "system" when a rename made it. */
    created_by: model.text().default("system"),
  },
)

export default Redirect
