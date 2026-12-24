import { MedusaService } from "@medusajs/framework/utils"

import { CheckoutAttempt } from "./models/attempt"
import { CartGiftWrap, CartShownPrice } from "./models/cart-extras"
import { CheckoutHold, CheckoutHoldLine } from "./models/hold"
import { PaymentEvent } from "./models/payment-event"

/** Owns the tables. Reading and writing are SQL statements in src/checkout. */
class CheckoutModuleService extends MedusaService({
  CartGiftWrap,
  CartShownPrice,
  CheckoutAttempt,
  CheckoutHold,
  CheckoutHoldLine,
  PaymentEvent,
}) {}

export default CheckoutModuleService
