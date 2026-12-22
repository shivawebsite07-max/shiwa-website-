import { model } from "@medusajs/framework/utils"

/**
 * What people search for (SR-05, SR-06). No personal data: no IP, customer or raw text that looks like a phone
 * number or email; the session is a one-way hash that changes every day.
 */
const SearchLog = model.define(
  { name: "searchLog", tableName: "search_log" },
  {
    id: model.id({ prefix: "slog" }).primaryKey(),
    query: model.text(),
    results_count: model.number(),
    clicked_product_id: model.text().nullable(),
    session_hash: model.text().nullable(),
  },
)

export default SearchLog
