/// <reference types="jest" />
/**
 * Independent review of Phases 1 to 5 on `main` (Prompt Book C.5, docs/reviews/phase-1-5-audit.md). Each test shows a defect and FAILS until
 * it is corrected; its name says what should be true. The same three faults were found and corrected in Phase 6 (ADR 0032, on its branch), so
 * these tests should pass once that work is merged.
 */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { newEmail, newPhone } from "../helpers/login"
import { withSlowDiscounts } from "../helpers/slow-discounts"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, address, shop } = shopVisitors(api, getContainer)

    async function newCart(quantity: number, phone = newPhone()): Promise<string> {
      const { status, data } = await send(
        "POST /store/carts",
        {},
        {
          region_id: shop().regionId,
          items: [{ variant_id: shop().variantId, quantity }],
          email: newEmail(),
          shipping_address: address(phone),
        },
      )
      expect([status, data.message]).toEqual([200, undefined])
      return data.cart.id
    }
    const totalsOf = async (cart: string) =>
      (await send(`GET /store/carts/${cart}/totals?payment=online`)).data.totals
    const use = (cart: string, code: string) =>
      send(`POST /store/carts/${cart}/coupon`, {}, { code })
    const coupon = (code: string, value_bp: number, terms: object = {}) =>
      createCoupon(
        getContainer(),
        newCouponSchema.parse({
          code,
          title: `Offer ${code}`,
          offer: { kind: "percent", value_bp },
          ...terms,
        }),
        "test",
      )
    /** Starts a payment with the total that the customer has seen */
    async function startWith(cart: string, version: string) {
      const { data } = await send("POST /store/payment-collections", {}, { cart_id: cart })
      return send(
        `POST /store/payment-collections/${data.payment_collection.id}/payment-sessions`,
        { [TOTAL_VERSION_HEADER]: version },
        { provider_id: "pp_system_default" },
      )
    }

    it("BLOCKER 1a, T33: one piece never gets the discount of ten while the quantity changes", async () => {
      await coupon("TEN", 1000)
      const cart = await newCart(1)
      await use(cart, "TEN")
      const honest = (await totalsOf(cart)).grand_total_paise as number
      const line = (await send(`GET /store/carts/${cart}`)).data.cart.items[0].id
      const setTo = (quantity: number) =>
        send(`POST /store/carts/${cart}/line-items/${line}`, {}, { quantity })
      expect((await setTo(5)).status).toBe(200)

      const cheap = new Set<number>()
      const accepted: number[] = []
      await withSlowDiscounts(sql, async () => {
        let done = false
        const change = setTo(1).finally(() => (done = true))
        while (!done) {
          const totals = await totalsOf(cart)
          if (totals?.lines?.[0]?.quantity !== 1 || totals.grand_total_paise >= honest) continue
          if (totals.can_pay) cheap.add(totals.grand_total_paise)
          const paying = await startWith(cart, totals.version)
          if (paying.status === 200) accepted.push(totals.grand_total_paise)
        }
        await change
      })
      expect({ honest, cheap: [...cheap], accepted }).toEqual({ honest, cheap: [], accepted: [] })
    })

    it("BLOCKER 1b, T35: the discount of one coupon never counts under the name of another one", async () => {
      await coupon("HALF", 5000, { per_customer_limit: 1 })
      await coupon("FIVE", 500)
      const cart = await newCart(1)
      await use(cart, "HALF")
      const half = (await totalsOf(cart)).discount_total_paise as number
      expect(half).toBeGreaterThan(0)

      const wrong = new Set<string>()
      await withSlowDiscounts(sql, async () => {
        let done = false
        const swap = use(cart, "FIVE").finally(() => (done = true))
        while (!done) {
          const totals = await totalsOf(cart)
          if (totals?.coupon?.code === "FIVE" && totals.discount_total_paise === half) {
            wrong.add(`FIVE takes off ${half} paise, can_pay ${totals.can_pay}`)
          }
        }
        await swap
      })
      expect([...wrong]).toEqual([])
    })

    it("CRITICAL 2, T35: a coupon that works once can't be paid with twice by taking it off the first cart", async () => {
      await coupon("ONCE50", 5000, { per_customer_limit: 1 })
      const phone = newPhone()
      const first = await newCart(1, phone)
      await use(first, "ONCE50")
      expect((await startWith(first, (await totalsOf(first)).version)).status).toBe(200)
      // The payment window of the first cart stays open. In another tab the coupon is taken off again
      await send(`DELETE /store/carts/${first}/coupon`)

      const second = await newCart(1, phone)
      const used = await use(second, "ONCE50")
      const paying = await startWith(second, (await totalsOf(second)).version)
      // Medusa forgets the first session, but a Razorpay order can't be taken back: its window can still be paid
      expect({ coupon: used.status, payment: paying.status }).not.toEqual({
        coupon: 200,
        payment: 200,
      })
    })
  },
})
