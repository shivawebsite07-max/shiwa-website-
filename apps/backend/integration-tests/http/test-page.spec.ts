/// <reference types="jest" />
/** What the test page for payments reads (Task 6.9; docs/adr/0031): only for testing, only one's own cart, nothing about a person. */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { payableCart } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { razorpayNow } from "../helpers/razorpay"
import { MARKER, shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, address, shop, logIn } = shopVisitors(api, getContainer)
    const records = (cart: string, headers = {}) =>
      send(`GET /store/dev/checkouts/${cart}`, headers)
    const before = { DEV_HARNESS: process.env.DEV_HARNESS, APP_ENV: process.env.APP_ENV }
    beforeEach(() => {
      process.env.DEV_HARNESS = "true"
    })
    afterEach(() => {
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
    })
    const readyCart = (phone: string, email: string, who = {}) =>
      payableCart(getContainer(), shop(), [[shop().variantId, 1]], address(phone), {
        email,
        ...who,
      })

    it("shows hold, attempt, payment, order and ledger of one cart, and nobody's name, phone or email", async () => {
      const [phone, email] = [newPhone(), newEmail()]
      const cart = await readyCart(phone, email)
      expect((await records(cart)).data).toMatchObject({
        records: { holds: [], order: [] },
        razorpay_keys: true,
      })
      const { order_id, amount_paise } = (await startPaying(cart)).data.payment.razorpay
      const payment = razorpayNow().pay(order_id)
      expect(await confirmOrderFromPayment(getContainer(), payment.id, "webhook")).toBe("confirmed")
      const { status, data } = await records(cart)
      expect(status).toBe(200)
      expect(data.records).toMatchObject({
        holds: [{ status: "converted" }],
        pieces: [{ quantity: 1, in_shop: expect.any(Number), reserved: expect.any(Number) }],
        attempts: [{ status: "accepted", gateway_order_id: order_id, amount_paise }],
        payments: [{ payment_id: payment.id, outcome: "accepted", source: "webhook" }],
        order: [{ payment_method: "online", status: "paid" }],
        ledger: [{ type: "payment_captured", amount_paise, reference: payment.id }],
        refunds: [],
        open_points: [],
      })
      expect(data.records.history.at(-1)).toMatchObject({ to_status: "paid" })
      const text = JSON.stringify(data)
      for (const secret of [phone.slice(-10), email, MARKER]) expect(text).not.toContain(secret)
    })

    it("doesn't exist in production or when it isn't switched on", async () => {
      const cart = await readyCart(newPhone(), newEmail())
      expect((await records(cart)).status).toBe(200)
      process.env.APP_ENV = "production"
      expect((await records(cart)).status).toBe(404)
      process.env.APP_ENV = "staging"
      expect((await records(cart)).status).toBe(200)
      process.env.DEV_HARNESS = "false"
      expect((await records(cart)).status).toBe(404)
      delete process.env.DEV_HARNESS
      expect((await records(cart)).status).toBe(404)
    })

    it("a customer's cart only opens with their login; unknown questions are refused", async () => {
      const me = await logIn()
      const cart = await readyCart(newPhone(), me.email, { customer_id: me.id })
      expect((await records(cart)).status).toBe(404)
      expect((await records(cart, me.headers)).status).toBe(200)
      expect((await records("cart_01NOBODY")).status).toBe(404)
      expect((await send(`GET /store/dev/checkouts/${cart}?all=1`, me.headers)).status).toBe(400)
    })
  },
})
