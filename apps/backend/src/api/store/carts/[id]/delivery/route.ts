/**
 * GET /store/carts/:id/delivery (Task 5.3; CO-05, CT-06, PD-09): the ways of delivery with cost and date, and how much
 * is missing for free shipping. `?pincode=` estimates for a cart that has no address yet; once it has one, the address
 * decides. guardOwnership has checked the cart. To choose: POST /store/carts/:id/shipping-methods { option_id: id }.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { pincodeSchema } from "../../../../../lib/address"
import { sqlFrom } from "../../../../../lib/db"
import { findPincodeOrFail, unknownPincode } from "../../../../../pincodes/check-address"
import { DELIVERY_PROVIDER_ID, cartParcel, deliveryOf } from "../../../../../shipping/parcel"
import { parse } from "../../../../_lib"

const querySchema = z.object({ pincode: pincodeSchema.optional() }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const typed = parse(querySchema, req.query)
  const sql = sqlFrom(req.scope)
  const parcel = await cartParcel(sql, String(req.params.id))
  if (!parcel) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cart not found")
  const pincode = parcel.pincode ?? typed.pincode ?? null
  if (!parcel.pincode && pincode && !(await findPincodeOrFail(sql, pincode))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, unknownPincode(pincode))
  }
  const delivery = await deliveryOf(sql, parcel, pincode)
  const ids = await sql<{ id: string; code: string }>(
    "select id, data->>'id' as code from shipping_option where provider_id = ? and deleted_at is null",
    [DELIVERY_PROVIDER_ID],
  )
  res.setHeader("Cache-Control", "no-store")
  res.json({
    delivery: {
      ...delivery,
      options: parcel.empty
        ? []
        : delivery.options.map((option) => ({
            id: ids.find(({ code }) => code === option.code)?.id ?? null,
            ...option,
          })),
    },
  })
}
