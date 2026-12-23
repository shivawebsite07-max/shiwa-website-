/// <reference types="jest" />
/** How a guest opens their own order: after buying, and by tracking (Task 4.3; TR-01; docs/adr/0015). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { accountOf } from "../../src/auth/account"
import { orderAccess } from "../../src/auth/order-access"
import { saveSetting, SETTINGS } from "../../src/settings"
import { IP_HEADER, codeFor, newEmail, newIp, newPhone } from "../helpers/login"
import { buy, fullCart } from "../helpers/orders"
import { MARKER, shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, logIn, address, shop } = shopVisitors(api, getContainer)

    describe("a guest", () => {
      const guest = (phone = newPhone(), email: string | undefined = newEmail()) => ({
        ...(email ? { email } : {}),
        address: address(phone),
      })

      it("buys, opens that one order with the pass, and nothing else", async () => {
        const cart = await fullCart(getContainer(), shop(), guest())
        const access = `POST /store/carts/${cart.cartId}/order-access`
        expect((await send(access, {}, {})).status).toBe(404)
        const done = await send(`POST /store/carts/${cart.cartId}/complete`, {}, {})
        expect([done.status, done.data.type]).toEqual([200, "order"])

        const { data } = await send(access, {}, {})
        expect(data.order_id).toBe(done.data.order.id)
        const open = (id: string, headers: Headers) => send(`GET /store/orders/${id}`, headers)
        const pass = { "x-order-token": data.token as string }
        expect((await open(data.order_id, pass)).data.order.id).toBe(data.order_id)

        const other = await buy(getContainer(), shop(), guest())
        expect((await open(other.orderId, pass)).status).toBe(404)
        expect((await open(data.order_id, {})).status).toBe(404)
        const forged = { "x-order-token": data.token.replace(data.order_id, other.orderId) }
        expect((await open(other.orderId, forged)).status).toBe(404)
        const old = orderAccess(data.order_id, 30, Date.now() - 31 * 60_000).token
        expect((await open(data.order_id, { "x-order-token": old })).status).toBe(404)
      })

      it("sees the order as long as the owner set in admin", async () => {
        const on = SETTINGS.login_codes.parse({ order_details_minutes: 10 })
        await saveSetting(getContainer(), "login_codes", on, "test")
        const { cartId } = await buy(getContainer(), shop(), guest())
        const { data } = await send(`POST /store/carts/${cartId}/order-access`, {}, {})
        const minutes = (Date.parse(data.expires_at) - Date.now()) / 60_000
        expect(minutes).toBeGreaterThan(9.5)
        expect(minutes).toBeLessThanOrEqual(10)
      })

      it("keeps a cart by its id until 30 minutes after buying", async () => {
        const { cartId } = await buy(getContainer(), shop(), guest())
        const status = async (route: string) => (await send(route, {}, {})).status
        expect(await status(`GET /store/carts/${cartId}`)).toBe(200)
        await sql("update cart set completed_at = now() - interval '31 minutes' where id = ?", [
          cartId,
        ])
        expect(await status(`GET /store/carts/${cartId}`)).toBe(404)
        expect(await status(`POST /store/carts/${cartId}/complete`)).toBe(404)
        expect(await status(`POST /store/carts/${cartId}/order-access`)).toBe(404)
      })

      it("may use the email of an account at checkout, without getting into it or being locked out", async () => {
        const a = await logIn()
        await send("POST /store/customers/me/addresses", a.headers, address())
        const { data } = await send("POST /store/carts", {}, { region_id: shop().regionId })
        const mine = `/store/carts/${data.cart.id}`
        const typed = await send(`POST ${mine}`, {}, { email: a.email })
        expect([typed.status, typed.data.cart.email]).toEqual([200, a.email])
        const fields = "customer_id,*customer,*customer.addresses,*customer.orders"
        const seen = await send(`GET ${mine}?fields=${fields}`)
        expect(seen.status).toBe(200)
        expect(seen.data.cart.customer_id).not.toBe(a.id)
        expect(JSON.stringify(seen.data)).not.toContain(MARKER)
      })

      describe("tracks an order (TR-01)", () => {
        const track = (body: object, step = "") => send(`POST /store/orders/track${step}`, {}, body)

        it("sees only the status with order number and phone; the details open after a code by email", async () => {
          const [phone, email] = [newPhone(), newEmail()]
          const { number, orderId } = await buy(getContainer(), shop(), guest(phone, email))
          const who = { order_number: `SJ${number}`, phone: `+91 ${phone}` }
          const seen = await track(who)
          expect(seen.data).toEqual({
            order: { number: Number(number), placed_at: expect.any(String), status: "placed" },
            code_goes_to: expect.stringMatching(/^pr\*{3}@example\.com$/),
          })

          const asked = await track({ ...who, turnstile_token: "person" }, "/code")
          expect([asked.status, asked.data.sent_to]).toEqual([200, seen.data.code_goes_to])
          const code = await codeFor({ email })
          const { request_id } = asked.data
          const wrong = code === "123456" ? "654321" : "123456"
          expect((await track({ ...who, request_id, code: wrong }, "/verify")).data.type).toBe(
            "wrong_code",
          )
          const { data } = await track({ ...who, request_id, code }, "/verify")
          expect(data).toEqual({
            order_id: orderId,
            token: expect.any(String),
            expires_at: expect.any(String),
          })
          const minutes = (Date.parse(data.expires_at) - Date.now()) / 60_000
          expect(minutes).toBeGreaterThan(28)
          expect(minutes).toBeLessThanOrEqual(30)
          const opened = await send(`GET /store/orders/${orderId}`, { "x-order-token": data.token })
          expect(opened.data.order.shipping_address.first_name).toBe(MARKER)
          // One use only
          expect((await track({ ...who, request_id, code }, "/verify")).status).toBe(400)
        })

        it("a code opens only the order it was asked for, and is no login code", async () => {
          const [phone, email] = [newPhone(), newEmail()]
          const first = await buy(getContainer(), shop(), guest(phone, email))
          const second = await buy(getContainer(), shop(), guest(phone, email))
          const asked = await track(
            { order_number: first.number, phone, turnstile_token: "person" },
            "/code",
          )
          const typed = { request_id: asked.data.request_id, code: await codeFor({ email }) }
          const other = await track({ order_number: second.number, phone, ...typed }, "/verify")
          expect(other.data.type).toBe("wrong_code")
          const login = await send("POST /store/auth/otp/verify", {}, { email, ...typed })
          expect(login.data.type).toBe("wrong_code")
        })

        it("gives the same answer for a wrong number and a wrong phone, and sends nothing", async () => {
          const phone = newPhone()
          const { number } = await buy(getContainer(), shop(), guest(phone))
          const wrongPhone = await track({ order_number: number, phone: newPhone() })
          const wrongNumber = await track({ order_number: "999999", phone })
          expect(wrongPhone.status).toBe(404)
          expect(wrongPhone.data).toEqual(wrongNumber.data)
          for (const step of ["/code", "/verify"]) {
            const more =
              step === "/code"
                ? { turnstile_token: "person" }
                : { request_id: `code_${"a".repeat(32)}`, code: "123456" }
            const answer = await track({ order_number: number, phone: newPhone(), ...more }, step)
            expect(answer.status).toBe(404)
          }
          expect(await sql("select id from login_code")).toEqual([])
          for (const body of [
            { order_number: "x", phone },
            { order_number: number, phone: "12" },
          ]) {
            expect((await track(body)).status).toBe(400)
          }
        })

        it("an order without an email shows its status only, until WhatsApp codes are switched on", async () => {
          const phone = newPhone()
          const { number, orderId } = await buy(getContainer(), shop(), {
            address: address(phone),
            ...(await withoutEmail()),
          })
          const who = { order_number: number, phone }
          expect((await track(who)).data.code_goes_to).toBeNull()
          expect((await track({ ...who, turnstile_token: "person" }, "/code")).status).toBe(400)

          const on = SETTINGS.login_codes.parse({ whatsapp_login: true })
          await saveSetting(getContainer(), "login_codes", on, "test")
          expect((await track(who)).data.code_goes_to).toMatch(/^\d{2}\*{6}\d{2}$/)
          const asked = await track({ ...who, turnstile_token: "person" }, "/code")
          const typed = { request_id: asked.data.request_id, code: await codeFor({ phone }) }
          expect((await track({ ...who, ...typed }, "/verify")).data.order_id).toBe(orderId)
        })

        /** Medusa wants an email or a customer to buy; a phone-only customer has no email. */
        const withoutEmail = async () => {
          const receiver = { channel: "whatsapp" as const, to: `+91${newPhone()}` }
          return { customer_id: (await accountOf(getContainer(), receiver)).customer_id }
        }

        it("shows shipped, delivered and cancelled", async () => {
          const phone = newPhone()
          const { number, orderId } = await buy(getContainer(), shop(), guest(phone))
          const status = async () =>
            (await track({ order_number: number, phone })).data.order.status
          const [provider] = await sql<{ id: string }>(
            "select id from fulfillment_provider limit 1",
          )
          const [place] = await sql<{ id: string }>("select id from stock_location limit 1")
          await sql(
            `insert into fulfillment (id, location_id, provider_id, shipped_at) values ('ful_test', ?, ?, now())`,
            [place?.id as string, provider?.id as string],
          )
          await sql(
            `insert into order_fulfillment (id, order_id, fulfillment_id) values ('ordful_test', ?, 'ful_test')`,
            [orderId],
          )
          expect(await status()).toBe("shipped")
          await sql("update fulfillment set delivered_at = now()")
          expect(await status()).toBe("delivered")
          await sql(`update "order" set status = 'canceled' where id = ?`, [orderId])
          expect(await status()).toBe("cancelled")
        })

        it("allows 10 tries a minute from one address", async () => {
          const ip = { [IP_HEADER]: newIp() }
          const body = { order_number: "999999", phone: newPhone() }
          const answers: number[] = []
          for (let i = 0; i < 11; i++) {
            answers.push((await send("POST /store/orders/track", ip, body)).status)
          }
          expect(answers).toEqual([...Array<number>(10).fill(404), 429])
        })
      })
    })
  },
})
