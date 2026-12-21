import { model } from "@medusajs/framework/utils"

/** Words that mean the same in a search: jhumka, jhumki, jhumke (SR-03). Edited in admin. */
const SearchSynonym = model.define(
  { name: "searchSynonym", tableName: "search_synonym" },
  {
    id: model.id({ prefix: "syn" }).primaryKey(),
    /** The usual spelling; names the group in admin. */
    label: model.text().unique(),
    terms: model.array(),
    is_active: model.boolean().default(true),
  },
)

export default SearchSynonym
