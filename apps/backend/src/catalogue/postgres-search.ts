/**
 * Search on PostgreSQL (Task 3.6; SR-01..SR-03, T01, T02; docs/adr/0011).
 *
 * 1. A product code opens the product. 2. Full-text search on name, kind and facts, where every word is widened
 * with its synonyms. 3. Only if that finds nothing: the same words by similar spelling (trigrams).
 * What the shopper types only ever travels as bound values, split into plain words first.
 */
import { categoryPath, parseCodeQuery, productPath } from "../lib/catalogue"
import type { Sql, SqlValue } from "../lib/db"
import { loadSynonyms } from "./indexer"
import { listProducts } from "./listing"
import type { SearchAnswer, SearchProvider, SearchRequest, Suggestions } from "./search-provider"
import { expandQuery, queryWords, type QueryUnit } from "./search-text"

/** Enough to rank; nobody pages further in a shop of this size. */
const MAX_MATCHES = 500
/** How alike two spellings must be (0-1). 0.45 accepts "neckles" and "jhumkaa", not "ring" for "earring". */
const SIMILAR = 0.45

type Bound = { sql: string; values: SqlValue[] }

/** Any of the phrases; the last typed word may be unfinished when `prefix` is set. */
function unitQuery(unit: QueryUnit, prefix: boolean): Bound {
  const parts = unit.anyOf.map(() => "phraseto_tsquery('english', ?)")
  const values: SqlValue[] = [...unit.anyOf]
  // Words hold only letters and digits here (queryWords), so ':*' can't be mixed with other operators
  const last = unit.typed.split(" ").at(-1) ?? ""
  if (prefix && last.length >= 2) {
    parts.push("to_tsquery('simple', ? || ':*')")
    values.push(last)
  }
  return { sql: `(${parts.join(" || ")})`, values }
}

export class PostgresSearchProvider implements SearchProvider {
  constructor(private readonly sql: Sql) {}

  async search({ query, salesChannelIds, limit, offset }: SearchRequest): Promise<SearchAnswer> {
    const code = parseCodeQuery(query)
    if (code) {
      const found = await this.findByCode(code.code, code.number, salesChannelIds)
      const [only] = found
      if (only && found.length === 1) {
        return { kind: "redirect", product: { ...only, path: productPath(only.handle) } }
      }
      if (found.length > 1) {
        // "0142" exists as a necklace and as a bangle (owner, 21 Dec 2026): show just those
        return this.cards(
          found.map((p) => p.id),
          salesChannelIds,
          limit,
          offset,
          false,
        )
      }
    }

    const words = queryWords(query)
    if (words.length === 0) return { kind: "results", products: [], total: 0, fuzzy: false }
    const units = expandQuery(words, await loadSynonyms(this.sql))
    const exact = await this.fullText(units, salesChannelIds, false)
    if (exact.length > 0) return this.cards(exact, salesChannelIds, limit, offset, false)
    const similar = await this.similar(units, salesChannelIds)
    return this.cards(similar, salesChannelIds, limit, offset, similar.length > 0)
  }

  async suggest(query: string, salesChannelIds: string[]): Promise<Suggestions> {
    const code = parseCodeQuery(query)
    const words = queryWords(query)
    if (!code && words.join("").length < 2) return { products: [], categories: [] }
    const units = expandQuery(words, await loadSynonyms(this.sql))

    let ids = code
      ? (await this.findByCode(code.code, code.number, salesChannelIds)).map((p) => p.id)
      : []
    if (ids.length === 0) ids = await this.fullText(units, salesChannelIds, true)
    if (ids.length === 0) ids = await this.similar(units, salesChannelIds)
    const [{ products }, categories] = await Promise.all([
      listProducts(this.sql, { salesChannelIds, productIds: ids }, {}, { limit: 6, offset: 0 }),
      this.categories(units),
    ])
    return {
      products: products.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        path: p.path,
        image: p.images[0] ?? null,
        price: p.price,
        mrp: p.mrp,
        currency_code: p.currency_code,
      })),
      categories,
    }
  }

  private findByCode(code: string | null, number: string, channels: string[]) {
    return this.sql<{ id: string; code: string; handle: string }>(
      `select product_id as id, product_code as code, handle from catalogue_product
       where sales_channel_ids && ?::text[] and ${code ? "product_code = ?" : "code_number = ?"}
       order by product_code`,
      [channels, code ?? number],
    )
  }

  private async fullText(
    units: QueryUnit[],
    channels: string[],
    prefix: boolean,
  ): Promise<string[]> {
    const parts = units.map((unit, index) => unitQuery(unit, prefix && index === units.length - 1))
    // The words as typed count more than their synonyms: "polki" lists polki pieces before other kundan work
    const typed = units.map((unit) => unit.typed).join(" ")
    const rows = await this.sql<{ product_id: string }>(
      `with q as (select ${parts.map((p) => p.sql).join(" && ")} as wide, plainto_tsquery('english', ?) as typed)
       select d.product_id
       from q, search_document d join catalogue_product p on p.product_id = d.product_id
       where d.document @@ q.wide and p.sales_channel_ids && ?::text[]
       order by ts_rank(d.document, q.wide) + 2 * ts_rank(d.document, q.typed) desc,
                p.is_bestseller desc, p.sales_count desc, p.created_at desc, p.product_id
       limit ?`,
      [...parts.flatMap((p) => p.values), typed, channels, MAX_MATCHES],
    )
    return rows.map((row) => row.product_id)
  }

  /** Every typed word (or a synonym) must be in the product, exactly or in a similar spelling. */
  private async similar(units: QueryUnit[], channels: string[]): Promise<string[]> {
    const checks = units.map((unit) => {
      const exact = unitQuery(unit, false)
      return {
        match: `(d.document @@ ${exact.sql} or word_similarity(?, d.fuzzy_text) >= ${SIMILAR})`,
        matchValues: [...exact.values, unit.typed],
        score: "word_similarity(?, d.fuzzy_text)",
        scoreValues: [unit.typed],
      }
    })
    const rows = await this.sql<{ product_id: string }>(
      `select d.product_id
       from search_document d join catalogue_product p on p.product_id = d.product_id
       where ${checks.map((c) => c.match).join(" and ")} and p.sales_channel_ids && ?::text[]
       order by ${checks.map((c) => c.score).join(" + ")} desc,
                p.is_bestseller desc, p.sales_count desc, p.product_id
       limit ?`,
      [
        ...checks.flatMap((c) => c.matchValues),
        channels,
        ...checks.flatMap((c) => c.scoreValues),
        MAX_MATCHES,
      ],
    )
    return rows.map((row) => row.product_id)
  }

  /** Live cards for the matches. The listing puts pieces that can be bought first and keeps the ranking. */
  private async cards(
    ids: string[],
    salesChannelIds: string[],
    limit: number,
    offset: number,
    fuzzy: boolean,
  ): Promise<SearchAnswer> {
    if (ids.length === 0) return { kind: "results", products: [], total: 0, fuzzy }
    const page = await listProducts(
      this.sql,
      { salesChannelIds, productIds: ids },
      {},
      { limit, offset },
    )
    return { kind: "results", ...page, fuzzy }
  }

  private async categories(units: QueryUnit[]): Promise<Suggestions["categories"]> {
    const parts = units.map((unit, index) => unitQuery(unit, index === units.length - 1))
    if (parts.length === 0) return []
    const rows = await this.sql<{ name: string; handle: string; parent: string | null }>(
      `select c.name, c.handle, parent.handle as parent
       from product_category c left join product_category parent on parent.id = c.parent_category_id
       where c.deleted_at is null and c.is_active and not c.is_internal
         and to_tsvector('english', regexp_replace(c.name, '[^[:alnum:]]+', ' ', 'g')) @@ (${parts.map((p) => p.sql).join(" && ")})
       order by (parent.id is not null), c.rank, c.id limit 3`,
      parts.flatMap((p) => p.values),
    )
    return rows.map((row) => ({
      name: row.name,
      handle: row.handle,
      path: categoryPath(row.parent ? [row.parent, row.handle] : [row.handle]),
    }))
  }
}
