/// <reference types="jest" />
/** Independent review, Phase 4: each test showed a problem that is fixed now (carts and the storefront). */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { newEmail } from "../helpers/login"
import { fullCart } from "../helpers/orders"
import { MARKER, shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const SRC = path.join(__dirname, "../../../storefront/src")
const storefront = (file: string) => readFileSync(path.join(SRC, file), "utf8")
/**
 * Storefront files that take a cart id from the address of a page or call, and then put a cart in the visitor's cookie.
 * The browser tests (apps/storefront/e2e/cart-links.spec.ts) check the same from outside.
 */
const opensCartsFromLinks = () =>
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /(route|page)\.tsx?$/.test(file))
    .filter((file) => {
      const text = storefront(file)
      const fromAddress =
        /\[cart_?id\]/i.test(file) || /(searchParams|params|form\w*)\W+get\(["']cart/i.test(text)
      return fromAddress && /activateCart|setCartId/.test(text)
    })

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, address, shop } = shopVisitors(api, getContainer)

    it("C1: a cart link made by a stranger can't be used to read what the visitor types at checkout", async () => {
      // The attacker makes a cart and keeps its id
      const made = await send("POST /store/carts", {}, { region_id: shop().regionId })
      const cartId: string = made.data.cart.id
      // GET /<country>/cart/resume/<id> put exactly this cart in the visitor's cookie, without asking
      const linkOpensIt = opensCartsFromLinks().length > 0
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
      const linkOpensIt = opensCartsFromLinks().length > 0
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
