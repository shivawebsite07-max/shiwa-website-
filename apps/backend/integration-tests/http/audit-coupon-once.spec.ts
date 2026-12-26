/// <reference types="jest" />
/**
 * Second audit of Phases 1 to 5 (26 Dec 2026), C.5; T35, OF-01, AD-08. A payment can arrive until the order closes (60 minutes after Pay), and
 * the coupon is free again after 15 minutes. So a coupon that works once was given in one cart after the other, and all of them could be paid.
 * Now the coupon is like the pieces: after its 15 minutes a payment only counts if there is still a use left (docs/adr/0033).
 */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { expireHolds } from "../../src/checkout/expire-holds"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { checkPayment } from "../../src/reconciliation/one-payment"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { razorpayNow } from "../helpers/razorpay"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop } = shopVisitors(api, getContainer)

    const PERCENT = { kind: "percent", value_bp: 5000 }
    async function coupon(code: string, terms: object) {
      const input = newCouponSchema.parse({ code, title: code, offer: PERCENT, ...terms })
      await createCoupon(getContainer(), input, "test")
    }
    const newCart = (phone = newPhone()) =>
      payableCart(getContainer(), shop(), [[shop().variantId, 1]], address(phone), {
        email: newEmail(),
      })
    const use = async (cart: string, code: string) =>
      (await send(`POST /store/carts/${cart}/coupon`, {}, { code })).status
    async function tapPay(cart: string): Promise<string> {
      const { status, data } = await startPaying(cart)
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.razorpay.order_id
    }
    /** The 15 minutes of everybody are over, the hour isn't */
    async function sixteenMinutes() {
      await sql(
        "update checkout_hold set expires_at = now() - interval '1 minute', check_at = null where status = 'active'",
      )
      await expireHolds(getContainer())
    }
    const confirm = (id: string) => confirmOrderFromPayment(getContainer(), id, "webhook")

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

    it("a late payment whose coupon nobody else has used is a normal order, with the discount", async () => {
      await coupon("LATEOK", { total_limit: 1 })
      const cart = await newCart()
      expect(await use(cart, "LATEOK")).toBe(200)
      const window = await tapPay(cart)
      await sixteenMinutes()
      expect(await confirm(razorpayNow().pay(window).id)).toBe("confirmed")
      expect(
        await sql(
          "select code from cart_coupon c join promotion p on p.id = c.promotion_id where c.order_id is not null",
        ),
      ).toEqual([{ code: "LATEOK" }])
      const next = await newCart()
      const refused = await send(`POST /store/carts/${next}/coupon`, {}, { code: "LATEOK" })
      expect(refused).toMatchObject({ status: 400, data: { code: "limit_reached" } })
    })

    it("the coupon was used up in the meantime: money back, told once, the piece is free, and the other order stays", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 3)
      await coupon("LATEGONE", { total_limit: 1 })
      const [late, fast] = [await newCart(), await newCart()]
      await use(late, "LATEGONE")
      const window = await tapPay(late)
      await sixteenMinutes()
      expect(await use(fast, "LATEGONE")).toBe(200)
      expect(await confirm(razorpayNow().pay(await tapPay(fast)).id)).toBe("confirmed")

      const payment = razorpayNow().pay(window)
      for (let time = 0; time < 2; time++) expect(await confirm(payment.id)).toBe("coupon_used")
      expect(await sql("select reason, payment_id, status from refund_request")).toEqual([
        { reason: "paid_coupon_used", payment_id: payment.id, status: "requested" },
      ])
      expect(await sql("select type from checkout_exception")).toEqual([
        { type: "paid_coupon_used" },
      ])
      expect(
        await sql("select channel from message_log where template = 'payment_returned'"),
      ).toHaveLength(2)
      const { state } = (await send(`GET /store/carts/${late}/payment-status`)).data.payment
      expect(state).toBe("money_back")
      expect((await checkPayment(container, payment.id)).result).toBe("coupon_used")
      const states = await sql<{ status: string }>("select status from order_ops order by status")
      expect(states.map(({ status }) => status)).toEqual(["closed", "paid"])
      expect(await stockOf(container, shop().variantId)).toMatchObject({ promised: 1, counter: 1 })
      // Without the coupon, the same cart can be bought
      await send(`DELETE /store/carts/${late}/coupon`)
      expect(await confirm(razorpayNow().pay(await tapPay(late)).id)).toBe("confirmed")
    })

    it("two late payments at the same moment for the last use: one order, one refund", async () => {
      await setStock(getContainer(), shop().variantId, 9)
      await coupon("LATERACE", { total_limit: 1 })
      const windows: string[] = []
      for (let i = 0; i < 4; i++) {
        const cart = await newCart()
        expect(await use(cart, "LATERACE")).toBe(200)
        windows.push(await tapPay(cart))
        await sixteenMinutes()
      }
      const payments = windows.map((window) => razorpayNow().pay(window).id)
      const { fulfilled, rejected } = await runConcurrently(payments.length, ({ index }) =>
        confirm(payments[index] as string),
      )
      expect(rejected).toEqual([])
      expect(fulfilled.sort()).toEqual(["confirmed", "coupon_used", "coupon_used", "coupon_used"])
      expect(await sql("select id from refund_request")).toHaveLength(3)
      expect(await sql(`select id from "order" where not is_draft_order`)).toHaveLength(1)
    })

    it("a coupon for the first order: not in a late payment after another order of the same person", async () => {
      await setStock(getContainer(), shop().variantId, 9)
      await coupon("FIRSTONE", { first_order_only: true })
      const phone = newPhone()
      const [late, other] = [await newCart(phone), await newCart(phone)]
      expect(await use(late, "FIRSTONE")).toBe(200)
      const window = await tapPay(late)
      await sixteenMinutes()
      expect(await confirm(razorpayNow().pay(await tapPay(other)).id)).toBe("confirmed")
      expect(await confirm(razorpayNow().pay(window).id)).toBe("coupon_used")
    })

    it("the coupon was switched off or has ended: whoever saw the discount still gets it", async () => {
      await coupon("LATEOFF", { per_customer_limit: 1 })
      const cart = await newCart()
      await use(cart, "LATEOFF")
      const window = await tapPay(cart)
      await sixteenMinutes()
      await sql("update coupon_terms set active = false, ends_at = now()")
      expect(await confirm(razorpayNow().pay(window).id)).toBe("confirmed")
    })
  },
})
