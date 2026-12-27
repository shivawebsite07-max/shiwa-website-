/**
 * The cart of an exchange belongs to the shop until it is paid (Task 7.4; ADR 0037): its pieces, address and delivery can't be changed, because it is
 * paid with what came back and its delivery is free. Runs after guardOwnership.
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { exchangeOfCart } from "../../checkout/exchange-cart"
import { sqlFrom } from "../../lib/db"

/** What a customer still has to do to pay the difference */
const ALLOWED = ["pay", "payment-callback", "tax-identity", "order-access", "consent"]

export async function lockExchangeCarts(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next()
  const [, , id = "", step = ""] = `${req.baseUrl}${req.path}`.replace(/^\/+/, "").split("/")
  if (!id || ALLOWED.includes(step.toLowerCase())) return next()
  if (!(await exchangeOfCart(sqlFrom(req.scope), decodeURIComponent(id)))) return next()
  res.status(409).json({
    type: "exchange",
    message:
      "This is the replacement for the piece you sent back, so it can't be changed. To buy something else, please use a new cart.",
  })
}
