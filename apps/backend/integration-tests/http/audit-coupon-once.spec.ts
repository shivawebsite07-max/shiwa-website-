/// <reference types="jest" />
/**
 * Second audit of Phases 1 to 5 (26 Dec 2026), C.5; T35. ADR 0032, point 4: "A coupon is used by every payment that can still arrive". But a
 * payment can arrive until the order closes (60 minutes after Pay), and the coupon is free again after 15 minutes: `USES` in
 * src/offers/facts.ts leaves out holds that are `expired`. So a coupon that works once works in one cart after the other, and all of them
 * can still be paid. These tests FAIL until `expired` holds count as well.
 */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { expireHolds } from "../../src/checkout/expire-holds"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { payableCart, setStock } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { razorpayNow } from "../helpers/razorpay"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop } = shopVisitors(api, getContainer)

    /** Three carts one after the other: choose the coupon, tap Pay, leave the window open, wait 15 minutes. Then all three are paid. */
    async function threeWindows(terms: object, samePhone: boolean) {
      const container = getContainer()
      await setStock(container, shop().variantId, 9)
      const offer = { kind: "percent", value_bp: 5000 }
      const coupon = newCouponSchema.parse({ code: "ONCE50", title: "Once", offer, ...terms })
      await createCoupon(container, coupon, "test")
      const phone = newPhone()
      const windows: string[] = []
      for (let i = 0; i < 3; i++) {
        const to = address(samePhone ? phone : newPhone())
        const items: [string, number][] = [[shop().variantId, 1]]
        const cart = await payableCart(container, shop(), items, to, { email: newEmail() })
        await send(`POST /store/carts/${cart}/coupon`, {}, { code: "ONCE50" })
        const { status, data } = await startPaying(cart)
        if (status === 200) windows.push(data.payment.razorpay.order_id)
        await sql(
          "update checkout_hold set expires_at = now() - interval '1 minute', check_at = null where status = 'active'",
        )
        await expireHolds(container)
      }
      for (const window of windows) {
        await confirmOrderFromPayment(container, razorpayNow().pay(window).id, "webhook")
      }
      return sql(
        `select o.id from order_ops o join checkout_attempt a on a.id = o.attempt_id
         where o.status in ('paid', 'on_hold') and (a.snapshot->>'discount_total_paise')::int > 0`,
      )
    }

    it("T35: a coupon that works once per customer gives its discount once, also when the first windows are older than 15 minutes", async () => {
      expect(await threeWindows({ per_customer_limit: 1 }, true)).toHaveLength(1)
    })

    it("T35: a coupon that works once in all gives its discount once, also to different customers", async () => {
      expect(await threeWindows({ total_limit: 1 }, false)).toHaveLength(1)
    })
  },
})
