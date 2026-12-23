/**
 * Which delivery options Medusa may offer for a cart (Task 5.3, docs/adr/0020). The options in the database have the
 * rules `standard_possible` / `same_day_possible` = "true"; the answers come from here. Medusa asks again after every
 * change of the cart and takes away a delivery that is no longer possible. Both workflows must give the same answer.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  listShippingOptionsForCartWithPricingWorkflow,
  listShippingOptionsForCartWorkflow,
} from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../../lib/db"
import { cartParcel, deliveryOf } from "../../shipping/parcel"

type Input = { cart: { id?: string } }

async function possible({ cart }: Input, { container }: { container: MedusaContainer }) {
  const sql = sqlFrom(container)
  const parcel = cart.id ? await cartParcel(sql, cart.id) : null
  const codes = parcel
    ? (await deliveryOf(sql, parcel, parcel.pincode)).options.map((option) => option.code)
    : []
  return new StepResponse({
    standard_possible: String(codes.includes("standard")),
    same_day_possible: String(codes.includes("same_day")),
  })
}

listShippingOptionsForCartWithPricingWorkflow.hooks.setShippingOptionsContext(
  async (input, context) => possible(input as Input, context),
)
listShippingOptionsForCartWorkflow.hooks.setShippingOptionsContext(async (input, context) =>
  possible(input as Input, context),
)
