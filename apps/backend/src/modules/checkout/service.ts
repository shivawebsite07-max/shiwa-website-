import { MedusaService } from "@medusajs/framework/utils"

import { CartGiftWrap, CartShownPrice } from "./models/cart-extras"

/** Owns the tables. Reading and writing are single SQL statements in src/checkout. */
class CheckoutModuleService extends MedusaService({ CartGiftWrap, CartShownPrice }) {}

export default CheckoutModuleService
