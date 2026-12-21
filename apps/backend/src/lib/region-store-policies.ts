/**
 * Store policy values kept in each region's `metadata`. The Medusa Next.js starter renders the
 * shipping/returns pages and structured data from these keys, and they can be changed in the admin
 * (Settings → Regions → Metadata).
 *
 * Values for India come from docs/decisions.md. They are display values for the starter's pages,
 * not the rules the server enforces: the shipping fee and return window are enforced by the
 * settings module (Phase 5) and the returns logic (Phase 7).
 * `shipping_rate` is in rupees (Medusa stores amounts in major units).
 */
export type RegionStorePolicies = {
  return_window_days: number
  free_returns: boolean
  shipping_rate: number
  handling_days_min: number
  handling_days_max: number
  transit_days_min: number
  transit_days_max: number
}

export const INDIA_REGION_STORE_POLICIES: RegionStorePolicies = {
  return_window_days: 7, // decision 12
  free_returns: false, // change-of-mind returns give exchange or credit (decision 12)
  shipping_rate: 79, // ₹79 below the ₹999 free-shipping threshold (decision 9)
  handling_days_min: 0, // placeholder until Phase 9 dispatch rules
  handling_days_max: 1,
  transit_days_min: 3, // PRD CO-05: Standard delivery 3–7 days
  transit_days_max: 7,
}

/** Kept under the starter's name: its region-store-policies migration script imports it. */
export const DEFAULT_REGION_STORE_POLICIES = INDIA_REGION_STORE_POLICIES
