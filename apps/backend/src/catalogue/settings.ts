/**
 * Catalogue settings agreed in docs/decisions.md Part 3. TODO(Phase 5, Task 5.1): read these from the store
 * settings module so the owner can change them in admin.
 */
export const CATALOGUE_SETTINGS = {
  /** "New" badge and the New arrivals collection */
  newForDays: 30,
  /** "Only N left" shows when this many or fewer really are left (low-stock threshold: 2 units) */
  lowStockThreshold: 2,
  /** Units of a bestseller kept back from online (decision 18, C4) */
  bestsellerBuffer: 1,
  /** Orders counted for the "Bestselling" sort */
  bestsellingDays: 90,
  /** Popular searches: days looked back, and how many different visitors must have searched for it */
  popularSearchDays: 30,
  popularSearchMinSessions: 3,
  /** PRD §19 data retention: logs are kept for 1 year */
  searchLogKeepDays: 365,
} as const

export const PRIOR_PRICE_DAYS = 30
