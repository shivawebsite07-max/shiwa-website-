/// <reference types="jest" />
/**
 * Second audit of Phases 1 to 5 (26 Dec 2026). The login promises: "A cart that is being paid for on another device stays as it is"
 * (src/auth/cart.ts). Since Phase 6 a payment is no longer linked to the cart, so the login can't see it any more. These tests FAIL until
 * `earlierCart()` asks `checkout_hold` instead of `cart_payment_collection`.
 */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { bringCart } from "../../src/auth/cart"
import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { payableCart, setStock } from "../helpers/holds"
import { razorpayNow } from "../helpers/razorpay"
import { saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    const { startPaying, sql, address, shop, logIn } = shopVisitors(api, getContainer)
    const pieces = (cart: string) =>
      sql<{ variant_id: string; quantity: number }>(
        "select variant_id, quantity::int from cart_line_item where cart_id = ? and deleted_at is null",
        [cart],
      )

    /** The phone: logged in, the payment window is open. The laptop: a guest's cart with another piece. */
    async function phoneAndLaptop() {
      const container = getContainer()
      const other = await saveProduct(container, sheetProduct("SJ-NS-0902"))
      const [otherPiece = ""] = await variantIds(container, other)
      await setStock(container, shop().variantId, 5)
      await setStock(container, otherPiece, 5)
      const me = await logIn()
      const who = { customer_id: me.id, email: me.email }
      const phone = await payableCart(container, shop(), [[shop().variantId, 1]], address(), who)
      const started = await startPaying(phone, me.headers)
      expect(started.status).toBe(200)
      const laptop = await payableCart(container, shop(), [[otherPiece, 1]], address())
      return { me, phone, laptop, otherPiece, gatewayOrder: started.data.payment.razorpay.order_id }
    }

    it("a login on a second device leaves the cart alone that is being paid for on the first one", async () => {
      const { me, phone, laptop, otherPiece } = await phoneAndLaptop()
      expect(await bringCart(getContainer(), me.id, laptop)).toBe(laptop)
      const [cart] = await sql<{ merged_into: string | null }>(
        "select metadata->>'merged_into' as merged_into from cart where id = ?",
        [phone],
      )
      expect(await pieces(laptop)).toEqual([{ variant_id: otherPiece, quantity: 1 }])
      expect(cart?.merged_into).toBeNull()
    })

    it("a piece that was just bought on the phone isn't in the laptop's cart once more", async () => {
      const { me, laptop, gatewayOrder } = await phoneAndLaptop()
      await bringCart(getContainer(), me.id, laptop)
      const paid = razorpayNow().pay(gatewayOrder)
      expect(await confirmOrderFromPayment(getContainer(), paid.id, "webhook")).toBe("confirmed")
      const again = (await pieces(laptop)).filter((line) => line.variant_id === shop().variantId)
      expect(again).toEqual([])
    })
  },
})
