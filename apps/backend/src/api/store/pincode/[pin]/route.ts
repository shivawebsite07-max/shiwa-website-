/**
 * GET /store/pincode/:pin (Tasks 4.4 and 5.3; CO-03, PD-09): city and state for the address form, and when a parcel
 * would arrive. The place comes from our own copy of India Post's list, never from another company's service.
 * `?variant_id=`: the dates for this size, which may be made to order. Without it: for a piece on the shelf.
 * `cod_allowed`: whether cash is possible at this pincode; the amount and the customer are judged at checkout. 400: not a pincode. 404: no such pincode or size.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { pincodeSchema } from "../../../../lib/address"
import { codPossibleAt } from "../../../../checkout/facts"
import { sqlFrom } from "../../../../lib/db"
import { findPincodeOrFail, unknownPincode } from "../../../../pincodes/check-address"
import { deliveryOf, findPieces } from "../../../../shipping/parcel"
import { notFound, parse, salesChannels } from "../../../_lib"

const querySchema = z.object({ variant_id: z.string().min(1).max(100).optional() }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const pin = pincodeSchema.safeParse(req.params.pin)
  if (!pin.success) {
    res.status(400).json({ type: "invalid_data", message: pin.error.issues[0]?.message })
    return
  }
  const { variant_id } = parse(querySchema, req.query)
  const sql = sqlFrom(req.scope)
  const pincode = await findPincodeOrFail(sql, pin.data)
  if (!pincode) {
    res.status(404).json({ type: "not_found", message: unknownPincode(pin.data) })
    return
  }
  let piece = { ready: true, lead_days: 0, weight_g: 0 }
  if (variant_id) {
    const found = (await findPieces(sql, salesChannels(req), new Map([[variant_id, 1]]))).get(
      variant_id,
    )
    if (!found) throw notFound("Size")
    piece = found
  }
  const { deliverable, options } = await deliveryOf(sql, { subtotal_paise: 0, ...piece }, pin.data)
  const cod_allowed = await codPossibleAt(sql, pin.data, piece.weight_g)
  // Dates change during the day, so no copy may stay anywhere
  res.setHeader("Cache-Control", "no-store")
  res.json({
    pincode: {
      ...pincode,
      deliverable,
      cod_allowed,
      same_day_eligible: options.some((option) => option.code === "same_day"),
    },
    // The fee depends on the whole cart, so it isn't given here
    delivery: options.map(({ fee_paise: _, ...option }) => option),
  })
}
