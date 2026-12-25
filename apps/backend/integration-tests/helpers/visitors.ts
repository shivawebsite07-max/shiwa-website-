import type { MedusaContainer } from "@medusajs/framework/types"

import { accountOf } from "../../src/auth/account"
import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { openSession } from "../../src/auth/session"
import { sqlFrom } from "../../src/lib/db"
import { OwnerAlerts } from "../../src/lib/telegram"
import { IP_HEADER, fakeTurnstile, newEmail, newIp, newPhone, quiet } from "./login"
import { openCheckout, type Checkout } from "./orders"
import { fakeRazorpay, razorpayNow } from "./razorpay"
import { saveProduct, seedShop, sheetProduct, variantIds } from "./shop"

/** The first name in every test address, so it shows wherever somebody's data leaks. */
export const MARKER = "Asha-Secret"
export type Headers = Record<string, string>

type Api = { request: (config: object) => Promise<{ status: number; data: any }> }

/** Before each test: a shop where people can buy one piece. Gives what visitors need to use it. */
export function shopVisitors(api: Api, getContainer: () => MedusaContainer) {
  let key = ""
  let shop: Checkout
  let alerts: jest.SpyInstance
  let razorpay: ReturnType<typeof fakeRazorpay>
  beforeEach(async () => {
    fakeTurnstile()
    razorpay = fakeRazorpay()
    alerts = jest.spyOn(OwnerAlerts.prototype, "send").mockResolvedValue({ status: "disabled" })
    const container = getContainer()
    const seeded = await seedShop(container)
    key = seeded.key
    const checkout = await openCheckout(container)
    const productId = await saveProduct(container, sheetProduct("SJ-NS-0901"))
    const [variantId = ""] = await variantIds(container, productId)
    shop = { ...checkout, variantId, channelId: seeded.channelId }
  })
  afterEach(() => {
    razorpay.stop()
    jest.restoreAllMocks()
  })

  /** For example send("GET /store/orders/order_1", { authorization: "…" }) */
  const send = (route: string, headers: Headers = {}, data?: unknown) => {
    const [method = "", url = ""] = route.split(" ")
    return api.request({
      method,
      url,
      ...(data === undefined ? {} : { data }),
      headers: { "x-publishable-api-key": key, [IP_HEADER]: newIp(), ...headers },
      ...quiet,
    })
  }

  /** Taps Pay with the total that the customer has just seen */
  async function startPaying(
    cart: string,
    headers: Headers = {},
    method: "online" | "cod" = "online",
  ) {
    const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=${method}`, headers))
      .data
    const seen = { ...headers, [TOTAL_VERSION_HEADER]: totals?.version ?? "" }
    return send(`POST /store/carts/${cart}/pay`, seen, { method })
  }

  return {
    shop: () => shop,
    alerts: () => alerts,
    sql: <Row>(text: string, values: string[] = []) => sqlFrom(getContainer())<Row>(text, values),
    send,
    startPaying,
    /** Taps Pay, pays, and comes back from Razorpay's window. A refusal at Pay is the answer. */
    async pay(cart: string, headers: Headers = {}) {
      const started = await startPaying(cart, headers)
      if (started.status !== 200) return started
      const razorpay = razorpayNow()
      const payment = razorpay.pay(started.data.payment.razorpay.order_id)
      return send(`POST /store/carts/${cart}/payment-callback`, headers, razorpay.callback(payment))
    },
    address: (phone = newPhone()) => ({
      first_name: MARKER,
      last_name: "Test",
      address_1: "1",
      address_2: "Test Road",
      city: "New Delhi",
      postal_code: "110043",
      country_code: "in",
      phone,
    }),
    async logIn() {
      const email = newEmail()
      const account = await accountOf(getContainer(), { channel: "email", to: email })
      const token = await openSession(getContainer(), account)
      return {
        id: account.customer_id,
        identity: account.auth_identity_id,
        email,
        headers: { authorization: `Bearer ${token}` },
      }
    },
  }
}
