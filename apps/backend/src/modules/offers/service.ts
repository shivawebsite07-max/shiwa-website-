import { MedusaService } from "@medusajs/framework/utils"

import { CartCoupon, CouponTerms } from "./models/coupons"

/** Owns the tables. Reading and writing are SQL statements in src/offers. */
class OffersModuleService extends MedusaService({ CartCoupon, CouponTerms }) {}

export default OffersModuleService
