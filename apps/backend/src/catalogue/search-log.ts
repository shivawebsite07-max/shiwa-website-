/** What visitors search for (SR-05, SR-06). No names, numbers, addresses or accounts are stored. */
import { generateEntityId } from "@medusajs/framework/utils"

import type { Sql } from "../lib/db"
import { isLoggable, queryWords } from "./search-text"
import { readSetting } from "../settings"

/** Returns the id with which a later click can be added, or null when the text wasn't stored. */
export async function logSearch(
  sql: Sql,
  text: string,
  resultsCount: number,
  visitor: string,
): Promise<string | null> {
  const query = queryWords(text).join(" ")
  if (!query || !isLoggable(text)) return null
  const id = generateEntityId(undefined, "slog")
  await sql("insert into search_log (id, query, results_count, session_hash) values (?, ?, ?, ?)", [
    id,
    query,
    resultsCount,
    visitor,
  ])
  return id
}

export async function logClick(sql: Sql, searchId: string, productId: string): Promise<void> {
  await sql(
    `update search_log set clicked_product_id = ?, updated_at = now()
     where id = ? and clicked_product_id is null and created_at > now() - interval '1 day'
       and exists (select 1 from catalogue_product where product_id = ?)`,
    [productId, searchId, productId],
  )
}

/** Searches several different visitors made and that found something. One person can't put words on the site. */
export async function popularSearches(sql: Sql, limit: number): Promise<string[]> {
  const settings = await readSetting(sql, "catalogue")
  const rows = await sql<{ query: string }>(
    `select query from search_log
     where created_at > now() - make_interval(days => ?) and results_count > 0
     group by query having count(distinct session_hash) >= ?
     order by count(distinct session_hash) desc, query limit ?`,
    [settings.popular_search_days, settings.popular_search_min_visitors, limit],
  )
  return rows.map((row) => row.query)
}

export type SearchReport = {
  top: { query: string; searches: number; visitors: number; clicks: number }[]
  /** Searches that found nothing: new stock ideas and missing synonyms */
  zero_results: { query: string; searches: number; visitors: number; last_searched: Date }[]
}

export async function searchReport(sql: Sql, days: number): Promise<SearchReport> {
  const top = await sql<SearchReport["top"][number]>(
    `select query, count(*)::int as searches, count(distinct session_hash)::int as visitors,
            count(clicked_product_id)::int as clicks
     from search_log where created_at > now() - make_interval(days => ?)
     group by query order by searches desc, query limit 50`,
    [days],
  )
  // Counted by the latest try: after a synonym is added, a word that works again leaves this list
  const zero = await sql<SearchReport["zero_results"][number]>(
    `select query, count(*)::int as searches, count(distinct session_hash)::int as visitors,
            max(created_at) as last_searched
     from search_log where created_at > now() - make_interval(days => ?)
     group by query having (array_agg(results_count order by created_at desc))[1] = 0
     order by searches desc, query limit 50`,
    [days],
  )
  return { top, zero_results: zero }
}
