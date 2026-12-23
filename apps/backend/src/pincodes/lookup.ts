import type { PincodeInfo } from "../lib/address"
import type { Sql } from "../lib/db"

const DELHI = "07"

/**
 * City, district and state of a pincode, or null when India Post doesn't have it. Some pincodes cross a border: then
 * the state, and in it the district, with the most delivering offices counts.
 */
export async function findPincode(sql: Sql, pincode: string): Promise<PincodeInfo | null> {
  const [place] = await sql<{ district: string; state: string; state_gst_code: string }>(
    `select district, state, state_gst_code from pincode_office where pincode = ? and deleted_at is null
     group by district, state, state_gst_code
     order by sum(count(*) filter (where delivers)) over (partition by state_gst_code) desc,
       sum(count(*)) over (partition by state_gst_code) desc, state_gst_code,
       count(*) filter (where delivers) desc, count(*) desc, district
     limit 1`,
    [pincode],
  )
  if (!place) return null
  return {
    pincode,
    // The list has no city. The district is close enough to start with, and the customer can change it. In Delhi the
    // districts are parts of the city ("South West").
    city: place.state_gst_code === DELHI ? "New Delhi" : place.district,
    ...place,
    // TODO(Phase 9): Shiprocket's answer. TODO(Phase 5): COD and same-day rules. Until then "not known", never a guess.
    deliverable: null,
    cod_allowed: null,
    same_day_eligible: null,
  }
}

/** False on a new server where nobody has run `pnpm pincodes:import` yet. */
export async function hasPincodes(sql: Sql): Promise<boolean> {
  return (await sql("select 1 from pincode_office limit 1")).length > 0
}
