/**
 * Tells Medusa which coupon a cart may use (Task 5.5, docs/adr/0022). Every coupon in Medusa has the rule
 * `chosen_coupon = its code` and counts only pieces with `fits_coupon = "true"`; both answers come only from here.
 * Medusa asks again after every change of the cart, so a coupon goes and comes back by itself.
 */
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../../lib/db"
import { chosenCoupon } from "../../offers/cart-coupon"
import { CHOSEN_COUPON, FITS_COUPON } from "../../offers/coupons"
import { linesFor } from "../../offers/facts"

type Cart = { id: string; items?: { id: string }[] }

updateCartPromotionsWorkflow.hooks.setPromotionContext(async (input, { container }) => {
  const cart = input.cart as Cart
  const sql = sqlFrom(container)
  const chosen = await chosenCoupon(sql, cart.id, null)
  // Free delivery isn't Medusa's: our own delivery fee becomes ₹0
  if (!chosen || chosen.problem || chosen.coupon.kind === "free_shipping") {
    return new StepResponse({})
  }
  const fits = await linesFor(sql, chosen.coupon, chosen.facts.lines)
  return new StepResponse({
    [CHOSEN_COUPON]: chosen.coupon.code,
    items: (cart.items ?? []).map((item) => ({
      ...item,
      [FITS_COUPON]: String(fits.has(item.id)),
    })),
  })
})
