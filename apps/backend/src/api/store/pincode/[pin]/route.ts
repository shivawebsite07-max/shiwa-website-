/**
 * GET /store/pincode/:pin (Task 4.4; CO-03, PD-09): city and state for the address form. From our own copy of India
 * Post's list, never from another company's service. `deliverable`, `cod_allowed` and `same_day_eligible` are null
 * (not known) until Phases 9 and 5. 400: not a pincode. 404: no such pincode.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { pincodeSchema } from "../../../../lib/address"
import { sqlFrom } from "../../../../lib/db"
import { findPincodeOrFail, unknownPincode } from "../../../../pincodes/check-address"
import { cachePublicly } from "../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const pin = pincodeSchema.safeParse(req.params.pin)
  if (!pin.success) {
    res.status(400).json({ type: "invalid_data", message: pin.error.issues[0]?.message })
    return
  }
  const pincode = await findPincodeOrFail(sqlFrom(req.scope), pin.data)
  if (!pincode) {
    res.status(404).json({ type: "not_found", message: unknownPincode(pin.data) })
    return
  }
  cachePublicly(req, res, ["pincodes"])
  res.json({ pincode })
}
