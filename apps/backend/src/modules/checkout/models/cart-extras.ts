import { model } from "@medusajs/framework/utils"

/** Gift wrap that a customer added to a cart (Task 5.6, CT-08). Its order is found through Medusa's order_cart table. */
export const CartGiftWrap = model.define(
  { name: "cartGiftWrap", tableName: "cart_gift_wrap" },
  {
    id: model.id({ prefix: "gwrap" }).primaryKey(),
    cart_id: model.text().unique(),
    /** For the card. Written by the customer, so it is personal data */
    message: model.text().nullable(),
  },
)

/** The price at which a customer put a piece into the cart, until they accept another one by starting to pay (CO-15) */
export const CartShownPrice = model.define(
  { name: "cartShownPrice", tableName: "cart_shown_price" },
  {
    id: model.id({ prefix: "sprice" }).primaryKey(),
    cart_id: model.text().index(),
    line_id: model.text().unique(),
    /** BIGINT in the migration, like every amount in our tables */
    price_paise: model.number(),
  },
)
