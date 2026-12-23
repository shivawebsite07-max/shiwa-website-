/// <reference types="jest" />
/** Independent review, Phase 4: each test shows a problem and fails until it is fixed (carts and the storefront). */
import { readFileSync } from "node:fs"
import path from "node:path"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { newEmail } from "../helpers/login"
import { fullCart } from "../helpers/orders"
import { MARKER, shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const storefront = (file: string) =>
  readFileSync(path.join(__dirname, "../../../storefront/src", file), "utf8")

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, address, shop } = shopVisitors(api, getContainer)

    it("C1: a cart link made by a stranger can't be used to read what the visitor types at checkout", async () => {
      // The attacker makes a cart and keeps its id
      const made = await send("POST /store/carts", {}, { region_id: shop().regionId })
      const cartId: string = made.data.cart.id
      // GET /<country>/cart/resume/<id> puts exactly this cart in the visitor's cookie, without asking
      const resume = storefront("app/[countryCode]/(main)/cart/resume/[cartId]/route.ts")
      const linkOpensIt = resume.includes("await activateCart(cartId)")
      // The visitor fills in the checkout, from another address
      const typed = { email: newEmail(), shipping_address: address() }
      expect((await send(`POST /store/carts/${cartId}`, {}, typed)).status).toBe(200)
      // The attacker looks at his cart
      const { data } = await send(`GET /store/carts/${cartId}`)
      const attackerReadsIt =
        data.cart?.email === typed.email && data.cart?.shipping_address?.first_name === MARKER
      expect({ exploitable: linkOpensIt && attackerReadsIt }).toEqual({ exploitable: false })
    })

    it("C2: after the purchase the stranger can't take the order pass with the same cart id", async () => {
      const cart = await fullCart(getContainer(), shop(), { email: newEmail(), address: address() })
      const bought = await send(`POST /store/carts/${cart.cartId}/complete`, {}, {})
      expect(bought.data.type).toBe("order")
      const orderId: string = bought.data.order.id
      const resume = storefront("app/[countryCode]/(main)/cart/resume/[cartId]/route.ts")
      const linkOpensIt = resume.includes("await activateCart(cartId)")
      const pass = await send(`POST /store/carts/${cart.cartId}/order-access`, {}, {})
      const seen = await send(`GET /store/orders/${orderId}`, {
        "x-order-token": String(pass.data.token),
      })
      expect({ exploitable: linkOpensIt && seen.status === 200 }).toEqual({ exploitable: false })
    })

    it("C3: the storefront doesn't store customers' and carts' answers in its shared cache", () => {
      const cached = ["customer", "cart", "fulfillment"].filter((file) =>
        storefront(`lib/data/${file}.ts`).includes('cache: "force-cache"'),
      )
      expect(cached).toEqual([])
    })
  },
})
