import { MedusaService } from "@medusajs/framework/utils"

import { CheckoutAttempt } from "./models/attempt"
import { CartGiftWrap, CartShownPrice } from "./models/cart-extras"

/** Owns the tables. Reading and writing are SQL statements in src/checkout. */
class CheckoutModuleService extends MedusaService({
  CartGiftWrap,
  CartShownPrice,
  CheckoutAttempt,
}) {}

export default CheckoutModuleService
