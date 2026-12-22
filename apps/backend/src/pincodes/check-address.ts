/** Checks an address on the server and fills in what comes from its pincode (Task 4.4; CO-04, docs/adr/0016). */
import { addressProblems, addressSchema } from "../lib/address"
import type { Sql } from "../lib/db"
import { findPincode, hasPincodes } from "./lookup"

export type CheckedAddress =
  { address: Record<string, unknown> } | { problems: Record<string, string> }

export const unknownPincode = (pincode: string): string =>
  `We can't find the pincode ${pincode}. Please check it.`

/** Without the list no address can be checked: a mistake of ours, reported as a server error. */
export async function findPincodeOrFail(sql: Sql, pincode: string) {
  const place = await findPincode(sql, pincode)
  if (!place && !(await hasPincodes(sql))) {
    throw new Error("The pincode list is empty. Run pnpm pincodes:import (docs/pincode-list.md).")
  }
  return place
}

export async function checkAddress(sql: Sql, input: unknown): Promise<CheckedAddress> {
  const result = addressSchema.safeParse(input)
  if (!result.success) return { problems: addressProblems(result.error) }
  const { metadata, city, province: _province, country_code: _country, ...address } = result.data
  const place = await findPincodeOrFail(sql, address.postal_code)
  if (!place) return { problems: { postal_code: unknownPincode(address.postal_code) } }
  return {
    address: {
      ...address,
      city: city || place.city,
      province: place.state,
      country_code: "in",
      // Empty rather than left out, so that an earlier landmark goes away
      metadata: { landmark: metadata?.landmark ?? "", state_gst_code: place.state_gst_code },
    },
  }
}
