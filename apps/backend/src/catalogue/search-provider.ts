import type { Card } from "./listing"

export type SearchRequest = {
  query: string
  salesChannelIds: string[]
  limit: number
  offset: number
}

export type SearchAnswer =
  /** The search was a product code: open this product (SR-02, T01) */
  | { kind: "redirect"; product: { id: string; code: string; handle: string; path: string } }
  | {
      kind: "results"
      products: Card[]
      total: number
      /** True when nothing matched exactly and similar spellings are shown */
      fuzzy: boolean
    }

export type Suggestions = {
  products: {
    id: string
    code: string
    name: string
    path: string
    image: string | null
    price: number
    mrp: number
    currency_code: "inr"
  }[]
  categories: { name: string; handle: string; path: string }[]
}

/**
 * Everything the shop needs from a search engine. PostgreSQL does it at launch; Meilisearch can take over at about
 * 2,000 products (PRD §7, Phase 17) by writing another class with these methods (docs/adr/0011).
 */
export interface SearchProvider {
  search(request: SearchRequest): Promise<SearchAnswer>
  suggest(query: string, salesChannelIds: string[]): Promise<Suggestions>
}
