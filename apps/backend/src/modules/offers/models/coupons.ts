/** Tables for coupons (Task 5.5, docs/adr/0022). The code and the amount are in Medusa's promotion. */
import { model } from "@medusajs/framework/utils"

/** When a coupon may be used. Medusa only knows the code and how much it takes off. */
export const CouponTerms = model.define(
  { name: "couponTerms", tableName: "coupon_terms" },
  {
    id: model.id({ prefix: "coup" }).primaryKey(),
    promotion_id: model.text().unique(),
    /** Shown to customers next to the code */
    title: model.text(),
    active: model.boolean().default(true),
    /** Shown in the lists of offers. Others work only for people who know the code. */
    listed: model.boolean().default(false),
    starts_at: model.dateTime().nullable(),
    ends_at: model.dateTime().nullable(),
    /** Pieces, GST included, before the coupon */
    /** BIGINT in the database, see the migration */
    min_order_paise: model.number().default(0),
    first_order_only: model.boolean().default(false),
    online_only: model.boolean().default(false),
    per_customer_limit: model.number().nullable(),
    total_limit: model.number().nullable(),
    /** Empty = every piece. Subcategories count too. */
    category_ids: model.array(),
    created_by: model.text(),
    /** What a coupon for one person was given for, e.g. a payment. Unique: never a second one for the same thing. */
    given_for: model.text().unique().nullable(),
  },
)

/**
 * The coupon of a cart: at most one. While `held_until` is in the future, or once the cart is an order, it counts as
 * a use of the coupon.
 */
export const CartCoupon = model.define(
  { name: "cartCoupon", tableName: "cart_coupon" },
  {
    id: model.id({ prefix: "ccoup" }).primaryKey(),
    cart_id: model.text().unique(),
    promotion_id: model.text().index(),
    held_until: model.dateTime().nullable(),
    customer_id: model.text().index().nullable(),
    phone_hash: model.text().index().nullable(),
    /** Only filled when the cart itself is deleted (a customer who is erased) */
    order_id: model.text().nullable(),
  },
)
