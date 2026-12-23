import type { MedusaContainer } from "@medusajs/framework/types"

import { accountOf } from "../../src/auth/account"
import { openSession } from "../../src/auth/session"
import { sqlFrom } from "../../src/lib/db"
import { OwnerAlerts } from "../../src/lib/telegram"
import { IP_HEADER, fakeTurnstile, newEmail, newIp, newPhone, quiet } from "./login"
import { openCheckout, type Checkout } from "./orders"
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
  beforeEach(async () => {
    fakeTurnstile()
    alerts = jest.spyOn(OwnerAlerts.prototype, "send").mockResolvedValue({ status: "disabled" })
    const container = getContainer()
    const seeded = await seedShop(container)
    key = seeded.key
    const checkout = await openCheckout(container)
    const productId = await saveProduct(container, sheetProduct("SJ-NS-0901"))
    const [variantId = ""] = await variantIds(container, productId)
    shop = { ...checkout, variantId, channelId: seeded.channelId }
  })
  afterEach(() => jest.restoreAllMocks())

  return {
    shop: () => shop,
    alerts: () => alerts,
    sql: <Row>(text: string, values: string[] = []) => sqlFrom(getContainer())<Row>(text, values),
    /** For example send("GET /store/orders/order_1", { authorization: "…" }) */
    send: (route: string, headers: Headers = {}, data?: unknown) => {
      const [method = "", url = ""] = route.split(" ")
      return api.request({
        method,
        url,
        ...(data === undefined ? {} : { data }),
        headers: { "x-publishable-api-key": key, [IP_HEADER]: newIp(), ...headers },
        ...quiet,
      })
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
