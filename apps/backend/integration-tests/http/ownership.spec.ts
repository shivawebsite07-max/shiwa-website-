/// <reference types="jest" />
/** Nobody opens somebody else's data (Task 4.3; PRD §12, T34, TR-01; docs/adr/0015). */
// First, before the app starts
import { storeRoutes } from "../helpers/routes"

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { STORE_ACCESS, type Access, type OwnedId } from "../../src/api/_guards/access"
import { loginsOf } from "../../src/auth/codes"
import { ATTEMPTS_PER_HOUR } from "../../src/lib/security-log"
import { CURRENT_NOTICE } from "../../src/privacy/notice"
import { IP_HEADER, newIp } from "../helpers/login"
import { buy, fullCart } from "../helpers/orders"
import { MARKER, shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

/** Ways from public data to a person: Medusa's `fields` follows links between its tables. */
const EXPANSIONS = [
  "*customer",
  "*customers.addresses",
  "*orders.shipping_address",
  "*order.shipping_address",
  "*cart.shipping_address",
  "*carts.shipping_address,*cart_items.cart.shipping_address",
  "*variants.order_items.order.shipping_address,*products.variants.cart_items.cart",
]

/** Medusa's ids, and ours from `letterId()`: 128 random bits as letters */
const LONG_ID = /^[a-z_]+_(?:[0-9A-HJKMNP-TV-Z]{26}|[a-p]{32})$/
const NOT_FOUND = { type: "not_found", message: "Not found" }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, logIn, address, shop, alerts } = shopVisitors(api, getContainer)

    /** A customer with one of everything */
    async function customerWithData() {
      const me = await logIn()
      const buyer = { customer_id: me.id, email: me.email, address: address() }
      const { data } = await send("POST /store/customers/me/addresses", me.headers, address())
      const cart = await fullCart(getContainer(), shop(), buyer)
      const bought = await buy(getContainer(), shop(), buyer)
      const [invoice] = await sql<{ id: string }>("select id from invoice where order_id = ?", [
        bought.orderId,
      ])
      const ids: Record<OwnedId["kind"], string> = {
        address: data.customer.addresses[0].id,
        cart: cart.cartId,
        cart_item: cart.itemId,
        cart_address: cart.addressId,
        order: bought.orderId,
        tax_document: invoice?.id ?? "",
      }
      return { ...me, ids, bought }
    }
    type Customer = Awaited<ReturnType<typeof customerWithData>>

    /** The request a route needs, with these ids in it. Fields besides the ids are only for the owner's own try. */
    const FIELDS: Record<string, object> = {
      "POST /store/customers/me": { first_name: MARKER },
      "POST /store/customers/me/addresses/:address_id": { ...address(), city: "Delhi" },
      "POST /store/carts": {},
      "POST /store/carts/:id": { metadata: { note: "test" } },
      "POST /store/carts/:id/consent": { marketing_email: true, notice_version: CURRENT_NOTICE },
      "POST /store/carts/:id/line-items/:line_id": { quantity: 2 },
      "POST /store/carts/:id/tax-identity": { kind: "form97", no_pan: true },
      "POST /store/carts/:id/coupon": { code: "UNKNOWN" },
      "POST /store/carts/:id/gift-wrap": { message: "Test" },
      "POST /store/carts/:id/pay": { method: "online" },
      "POST /store/carts/:id/payment-callback": {
        razorpay_payment_id: "pay_Fake000001",
        razorpay_order_id: "order_Fake000001",
        razorpay_signature: "0".repeat(64),
      },
    }
    function request(route: string, owns: OwnedId[], ids: Customer["ids"]) {
      const inParams = new Map(owns.filter((o) => o.from === "params").map((o) => [o.name, o]))
      const [method = "", path = ""] = route.split(" ")
      let url = path.replace(/:(\w+)/g, (_, name: string) => {
        const owned = inParams.get(name)
        return owned ? ids[owned.kind] : shop().optionId
      })
      const body: Record<string, unknown> = { ...FIELDS[route] }
      if (route === "POST /store/carts/:id/line-items") {
        Object.assign(body, { variant_id: shop().variantId, quantity: 1 })
      }
      if (route.endsWith("/shipping-methods")) body.option_id = shop().optionId
      for (const { from, name, kind } of owns) {
        if (from === "query") url += `?${name}=${ids[kind]}`
        if (from === "body") body[name] = kind === "cart_address" ? { id: ids[kind] } : ids[kind]
      }
      return { route: `${method} ${url}`, body: method === "GET" ? undefined : body }
    }
    const ownedRoutes = () =>
      Object.entries(STORE_ACCESS).flatMap(([route, access]) =>
        "owns" in access && access.owns ? [{ route, access, owns: access.owns }] : [],
      )

    describe("every route of the shop", () => {
      it("is in the table with its rule, and the table names no route that doesn't exist", () => {
        const routes = storeRoutes()
        expect(routes.length).toBeGreaterThan(50)
        expect(Object.keys(STORE_ACCESS).sort()).toEqual(routes)
      })

      it("checks every id in its address, unless it is one of the reviewed open ones", () => {
        const unchecked = storeRoutes().filter((route) => {
          const access = STORE_ACCESS[route] as Access
          if ("closed" in access) return false
          const checked = ("owns" in access ? (access.owns ?? []) : [])
            .filter(({ from }) => from === "params")
            .map(({ name }) => `:${name}`)
          return (route.match(/:\w+/g) ?? []).some((name) => !checked.includes(name))
        })
        // Adding a line here means: a person looked at the route and it shows nothing personal
        expect(unchecked).toEqual([
          "GET /store/catalog/products/:handle",
          "GET /store/collections/:id",
          "GET /store/currencies/:code",
          "GET /store/pincode/:pin",
          "GET /store/product-categories/:id",
          "GET /store/product-options/:id",
          "GET /store/product-tags/:id",
          "GET /store/product-types/:id",
          "GET /store/product-variants/:id",
          "GET /store/products/:id",
          "GET /store/regions/:id",
          "GET /store/return-reasons/:id",
          // The delivery option; the cart in the body is checked
          "POST /store/shipping-options/:id/calculate",
        ])
      })

      it("T34: refuses customer A's ids to customer B and to visitors, exactly like unknown ids", async () => {
        const a = await customerWithData()
        const b = await customerWithData()
        const before = await stateOf(a)
        const problems: string[] = []
        for (const { route, access, owns } of ownedRoutes()) {
          const login = "login" in access
          // Each id alone must be enough to refuse: the others are B's own
          for (const { kind } of owns) {
            const mixed = { ...b.ids, [kind]: a.ids[kind] }
            const foreign = request(route, owns, mixed)
            const unknown = request(route, owns, { ...b.ids, [kind]: `${kind}_unknown` })
            const answers = [
              await send(foreign.route, b.headers, foreign.body),
              await send(unknown.route, b.headers, unknown.body),
            ]
            for (const { status, data } of answers) {
              if (status !== 404 || JSON.stringify(data) !== JSON.stringify(NOT_FOUND)) {
                problems.push(`${route} (${kind}) as B: ${status}`)
              }
            }
          }
          const all = request(route, owns, a.ids)
          const visitor = await send(all.route, {}, all.body)
          if (visitor.status !== (login ? 401 : 404)) {
            problems.push(`${route} as visitor: ${visitor.status}`)
          }
        }
        expect(problems).toEqual([])
        expect(await stateOf(a)).toEqual(before)
      })

      it("lets customer A use their own ids, so the test above proves something", async () => {
        const a = await customerWithData()
        const problems: string[] = []
        // Any change to the cart replaces its payment session, so that one comes first
        const last = (route: string) =>
          route.endsWith("/:session_id") ? 0 : /^DELETE|complete$/.test(route) ? 2 : 1
        const routes = ownedRoutes().sort((x, y) => last(x.route) - last(y.route))
        for (const { route, owns } of routes) {
          if (route.startsWith("POST /store/carts/:id/order-access")) continue
          // A new cart has no address of its own yet
          const used = route === "POST /store/carts" ? [] : owns
          const own = request(route, used, a.ids)
          const { status, data } = await send(own.route, a.headers, own.body)
          const gone = status === 404 && data.message === NOT_FOUND.message
          if (gone || status === 401 || status >= 500) {
            problems.push(`${route}: ${status} ${JSON.stringify(data)}`)
          }
        }
        expect(problems).toEqual([])
      })

      it("never shows customer A's data to anybody else, whatever ids are sent along", async () => {
        const a = await customerWithData()
        const b = await logIn()
        const before = await stateOf(a)
        const leaks: string[] = []
        const everything = {
          id: a.ids.order,
          order_id: a.ids.order,
          cart_id: a.ids.cart,
          customer_id: a.id,
          email: a.email,
        }
        const query = new URLSearchParams(everything).toString()
        for (const route of storeRoutes()) {
          const [method, path = ""] = route.split(" ")
          for (const target of path.includes(":") ? Object.values(a.ids) : [""]) {
            const url = path.replace(/:\w+/g, target)
            for (const headers of [{}, b.headers]) {
              const answers = [
                await send(`${method} ${url}`, headers, method === "GET" ? undefined : everything),
                await send(`${method} ${url}?${query}`, headers, method === "GET" ? undefined : {}),
              ]
              // Medusa lets the visitor name more fields; none may lead to somebody else
              if (method === "GET") {
                for (const fields of EXPANSIONS) {
                  answers.push(await send(`GET ${url}?fields=${fields}`, headers))
                }
              }
              for (const { status, data } of answers) {
                const text = JSON.stringify(data ?? "")
                if (status >= 500) leaks.push(`${route}: ${status}`)
                if (text.includes(MARKER)) leaks.push(`${route}: shows A's data`)
              }
            }
          }
        }
        expect(leaks).toEqual([])
        expect(await stateOf(a)).toEqual(before)
      })
    })

    const stateOf = async ({ id, ids }: Customer) =>
      sql(
        `select (select to_jsonb(c) - 'updated_at' from cart c where c.id = ?) as cart,
          (select jsonb_agg(to_jsonb(i) - 'updated_at') from cart_line_item i where i.cart_id = ?) as items,
          (select to_jsonb(d) from cart_address d where d.id = ?) as cart_address,
          (select jsonb_agg(to_jsonb(d)) from customer_address d where d.customer_id = ?) as addresses,
          (select jsonb_agg(to_jsonb(h)) from checkout_hold h where h.cart_id = ?) as holds,
          (select to_jsonb(o) from "order" o where o.id = ?) as "order",
          (select to_jsonb(u) from customer u where u.id = ?) as customer`,
        [ids.cart, ids.cart, ids.cart_address, id, ids.cart, ids.order, id],
      )

    describe("tricks with the address", () => {
      it("capitals, a slash at the end, HEAD and coded letters change nothing", async () => {
        const a = await customerWithData()
        const b = await logIn()
        const { order, cart } = a.ids
        for (const route of [
          `GET /store/ORDERS/${order}`,
          `GET /Store/Orders/${order}/`,
          `HEAD /store/orders/${order}`,
          `GET /store/orders/%6F${order.slice(1)}`,
          `GET /store//orders/${order}`,
          `GET /store/./orders/${order}`,
          `GET /store/orders/${order}%2F`,
          `GET /store/shipping-options?cart_id[]=${cart}`,
          `GET /store/shipping-options?cart_id=x&cart_id=${cart}`,
          `GET /store/shipping-options?$or[0][cart_id]=${cart}`,
          `GET /store/shipping-options`,
          `PUT /store/orders/${order}`,
        ]) {
          expect([route, (await send(route, b.headers)).status]).toEqual([route, 404])
        }
        // Broken coding: refused before any route, and no server error
        expect((await send("GET /store/orders/%E0%A4%A", b.headers)).status).toBe(400)
        // The owner may write it in capitals too
        expect((await send(`GET /store/ORDERS/${order}/`, a.headers)).status).toBe(200)
      })

      it("another cart's address can't be taken by its id, in any form", async () => {
        const a = await customerWithData()
        const own = await fullCart(getContainer(), shop(), { address: address() })
        const theirs = a.ids.cart_address
        for (const name of ["shipping_address", "billing_address"]) {
          for (const value of [theirs, { id: theirs }, { id: theirs, city: "Changed" }]) {
            for (const route of ["POST /store/carts", `POST /store/carts/${own.cartId}`]) {
              const { status, data } = await send(route, {}, { [name]: value })
              expect([route, status, data]).toEqual([route, 404, NOT_FOUND])
            }
          }
        }
        const { status } = await send(
          `POST /store/carts/${own.cartId}`,
          {},
          { shipping_address: { id: own.addressId, ...address(), city: "Gurugram" } },
        )
        expect(status).toBe(200)
      })

      it("a login that was ended opens nothing", async () => {
        const a = await customerWithData()
        await loginsOf(getContainer()).endSessions(a.id, null)
        expect((await send(`GET /store/orders/${a.ids.order}`, a.headers)).status).toBe(404)
        expect((await send(`GET /store/carts/${a.ids.cart}`, a.headers)).status).toBe(404)
        expect((await send("GET /store/orders", a.headers)).status).toBe(401)
      })
    })

    it("lists only the customer's own orders and addresses, also when asked for others", async () => {
      const a = await customerWithData()
      const b = await customerWithData()
      for (const query of [
        "",
        `?customer_id=${a.id}`,
        `?id=${a.ids.order}`,
        `?id[]=${a.ids.order}`,
      ]) {
        const { data } = await send(`GET /store/orders${query}`, b.headers)
        const ids = (data.orders ?? []).map((order: { id: string }) => order.id)
        expect(ids.filter((id: string) => id !== b.ids.order)).toEqual([])
      }
      const { data } = await send("GET /store/customers/me/addresses", b.headers)
      expect(data.addresses.map((found: { id: string }) => found.id)).toEqual([b.ids.address])
    })

    it("ids can't be counted up: they are long and random", async () => {
      const { ids } = await customerWithData()
      for (const id of Object.values(ids)) expect(id).toMatch(LONG_ID)
    })

    describe("attempts", () => {
      it("are logged without ids or personal data, and many of them reach the owner", async () => {
        const a = await customerWithData()
        const b = await logIn()
        const logger = getContainer().resolve(ContainerRegistrationKeys.LOGGER)
        const lines: string[] = []
        jest.spyOn(logger, "warn").mockImplementation((line: unknown) => {
          lines.push(String(line))
          return logger
        })
        const ip = newIp()
        const attempt = () =>
          send(`GET /store/orders/${a.ids.order}`, { ...b.headers, [IP_HEADER]: ip })
        for (let i = 1; i < ATTEMPTS_PER_HOUR; i++) await attempt()
        expect(alerts()).not.toHaveBeenCalled()
        const seen = lines.filter((line) => line.startsWith("Security: not_yours "))
        expect(seen).toHaveLength(ATTEMPTS_PER_HOUR - 1)
        expect(JSON.parse(seen[0]?.slice("Security: not_yours ".length) as string)).toEqual({
          route: "GET /store/orders/:id",
          kind: "order",
          answer: "foreign",
          customerId: b.id,
          visitor: expect.stringMatching(/^[0-9a-f]{12}$/),
          request: expect.any(String),
        })
        for (const secret of [a.ids.order, a.email, b.email, ip]) {
          expect(seen.join()).not.toContain(secret)
        }
        await attempt()
        expect(alerts()).toHaveBeenCalledTimes(1)
        expect(alerts().mock.calls[0]?.[0]).toMatchObject({ severity: "warning" })
      })

      it("an old cart after a logout is no reason for an alert", async () => {
        const a = await customerWithData()
        const ip = { [IP_HEADER]: newIp() }
        for (let i = 0; i < ATTEMPTS_PER_HOUR + 5; i++) {
          expect((await send(`GET /store/carts/${a.ids.cart}`, ip)).status).toBe(404)
        }
        expect(alerts()).not.toHaveBeenCalled()
      })
    })
  },
})
