/// <reference types="jest" />
/**
 * Second audit of Phases 1 to 5 (26 Dec 2026), C.5. Decision 9: an unpaid order closes 60 minutes after Pay, and a payment that is started
 * later makes no order at the old price. The clock was read from the hold, and every new tap on Pay makes the hold longer. So the first window
 * could be paid at its old price for as long as somebody went on tapping. Now each attempt has its own end (docs/adr/0033).
 */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { closeUnpaidOrders, expireHolds } from "../../src/checkout/expire-holds"
import { holdOfCart } from "../../src/checkout/holds"
import { sqlFrom } from "../../src/lib/db"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { payableCart } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { razorpayNow } from "../helpers/razorpay"
import { createSale, endSale } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop } = shopVisitors(api, getContainer)
    const confirm = (id: string) => confirmOrderFromPayment(getContainer(), id, "webhook")
    const newCart = (phone = newPhone()) =>
      payableCart(getContainer(), shop(), [[shop().variantId, 1]], address(phone), {
        email: newEmail(),
      })
    async function tapPay(cart: string): Promise<{ order_id: string; amount_paise: number }> {
      const { status, data } = await startPaying(cart)
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.razorpay
    }
    /** 50 minutes after the last tap: the pieces are free again, the order isn't closed yet */
    async function fiftyMinutesLater() {
      await sql(
        "update checkout_hold set expires_at = now() - interval '35 minutes', check_at = null",
      )
      await expireHolds(getContainer())
      expect(await closeUnpaidOrders(getContainer())).toBe(0)
    }
    /** Pay was tapped so many days ago. The database lets nobody change that, so the test lifts its guard for a moment */
    async function tappedDaysAgo(gatewayOrder: string, days: number) {
      await sql("alter table checkout_attempt disable trigger checkout_attempt_rules")
      await sql(
        `update checkout_attempt set created_at = now() - interval '${days} days', updated_at = now() - interval '${days} days' where gateway_order_id = ?`,
        [gatewayOrder],
      )
      await sql(
        `update checkout_attempt set held_until = held_until - interval '${days} days' where gateway_order_id = ?`,
        [gatewayOrder],
      )
      await sql("alter table checkout_attempt enable trigger checkout_attempt_rules")
    }
    const paidOrders = () =>
      sql<{ amount: number; discount: number }>(
        `select a.amount_paise::int as amount, (a.snapshot->>'discount_total_paise')::int as discount
         from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.status in ('paid', 'on_hold') order by s.created_at`,
      )

    it("decision 9: the price of a sale can't be kept for days by tapping Pay again before the hour is over", async () => {
      const container = getContainer()
      const sale = await createSale(container, [{ variant_id: shop().variantId, amount: 500 }], {
        starts_at: new Date(Date.now() - 60_000),
      })
      const cart = await newCart()
      const first = await tapPay(cart)
      const hold = (await holdOfCart(sqlFrom(container), cart))?.id
      await fiftyMinutesLater()
      await endSale(container, sale, new Date(Date.now() - 1000))
      for (let tap = 0; tap < 3; tap++) {
        expect((await tapPay(cart)).amount_paise).toBeGreaterThan(first.amount_paise)
        await fiftyMinutesLater()
      }
      const last = await tapPay(cart)
      expect((await holdOfCart(sqlFrom(container), cart))?.id).toBe(hold)
      await tappedDaysAgo(first.order_id, 2)

      // Razorpay's order has no end: whoever has kept the id of the first window opens it again and pays the old price
      expect(await confirm(razorpayNow().pay(first.order_id).id)).toBe("too_late")
      expect((await paidOrders()).filter(({ amount }) => amount < last.amount_paise)).toEqual([])
    })

    /** A sale has ended while the first window was open; the customer has a second window with the new price */
    async function twoWindows() {
      const container = getContainer()
      const sale = await createSale(container, [{ variant_id: shop().variantId, amount: 500 }], {
        starts_at: new Date(Date.now() - 60_000),
      })
      const cart = await newCart()
      const first = await tapPay(cart)
      await fiftyMinutesLater()
      await endSale(container, sale, new Date(Date.now() - 1000))
      const second = await tapPay(cart)
      expect(second.amount_paise).toBeGreaterThan(first.amount_paise)
      return { cart, first, second }
    }

    it("the old window is paid too late while the new one is open: that money goes back, and the new one goes on", async () => {
      const container = getContainer()
      const { cart, first, second } = await twoWindows()
      await sql("alter table checkout_attempt disable trigger checkout_attempt_rules")
      await sql("update checkout_attempt set held_until = held_until - interval '11 minutes'")
      await sql("alter table checkout_attempt enable trigger checkout_attempt_rules")
      expect(await confirm(razorpayNow().pay(first.order_id).id)).toBe("too_late")
      expect(await holdOfCart(sqlFrom(container), cart)).toMatchObject({ status: "active" })
      const { state } = (await send(`GET /store/carts/${cart}/payment-status`)).data.payment
      expect(state).toBe("open")
      // The refused payment doesn't keep the hold alive for ever either
      await sql(
        "update checkout_hold set check_at = null, expires_at = now() - interval '1 minute'",
      )
      await expireHolds(container)
      expect(await holdOfCart(sqlFrom(container), cart)).toMatchObject({ status: "expired" })
      expect(await confirm(razorpayNow().pay(second.order_id).id)).toBe("confirmed")
      expect((await paidOrders()).map(({ amount }) => amount)).toEqual([second.amount_paise])
      expect(await sql("select reason from refund_request")).toEqual([{ reason: "paid_too_late" }])
    })

    it("the old window is paid within its own hour: the customer gets the order at the price they saw", async () => {
      const { first } = await twoWindows()
      expect(await confirm(razorpayNow().pay(first.order_id).id)).toBe("confirmed")
      expect((await paidOrders()).map(({ amount }) => amount)).toEqual([first.amount_paise])
    })

    it("the end of a replaced window can't be moved any more, not even in the database", async () => {
      const { first, second } = await twoWindows()
      const move = (order: string) =>
        sql(
          "update checkout_attempt set held_until = now() + interval '1 day' where gateway_order_id = ?",
          [order],
        )
      await expect(move(first.order_id)).rejects.toThrow("can not be changed")
      const ends = await sql<{ status: string; set: boolean }>(
        "select status, held_until is not null as set from checkout_attempt where gateway_order_id in (?, ?) order by created_at",
        [first.order_id, second.order_id],
      )
      expect(ends).toEqual([
        { status: "superseded", set: true },
        { status: "open", set: false },
      ])
    })

    it("a discount code that ended two days ago can't be kept alive in the same way", async () => {
      const container = getContainer()
      const coupon = newCouponSchema.parse({
        code: "HALF50",
        title: "Half price",
        offer: { kind: "percent", value_bp: 5000 },
      })
      await createCoupon(container, coupon, "test")
      const cart = await newCart()
      expect((await send(`POST /store/carts/${cart}/coupon`, {}, { code: "HALF50" })).status).toBe(
        200,
      )
      const first = await tapPay(cart)
      await fiftyMinutesLater()
      await sql("update coupon_terms set active = false")
      await send(`DELETE /store/carts/${cart}/coupon`)
      const last = await tapPay(cart)
      expect(last.amount_paise).toBeGreaterThan(first.amount_paise)
      await tappedDaysAgo(first.order_id, 2)
      expect(await confirm(razorpayNow().pay(first.order_id).id)).toBe("too_late")
      expect((await paidOrders()).filter(({ discount }) => discount > 0)).toEqual([])
    })
  },
})
