/// <reference types="jest" />
/** COD, PAN and order checks on real carts (Task 5.4; CO-07, CO-16, AD-17, PD-09, T13; docs/adr/0021). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { checkCart } from "../../src/checkout/facts"
import { forgetOldChecks, recordRefusal } from "../../src/checkout/signals"
import { readPan } from "../../src/checkout/tax-identity"
import { sqlFrom } from "../../src/lib/db"
import { exportData } from "../../src/privacy/export"
import { SETTINGS, saveSetting } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { IP_HEADER, newIp, newPhone } from "../helpers/login"
import { buy } from "../helpers/orders"
import { adminHeaders, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const PAN = "ABCDE1234F"

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, address, shop, logIn } = shopVisitors(api, getContainer)

    /** A size at this price, in rupees */
    async function piece(code: string, rupees: number): Promise<string> {
      const price = { pricePaise: rupees * 100, mrpPaise: rupees * 100 }
      const id = await saveProduct(getContainer(), sheetProduct(code, price))
      return (await variantIds(getContainer(), id))[0] as string
    }
    type Wish = { place?: object | null; headers?: Headers }
    async function newCart(items: [string, number][], { place = {}, headers = {} }: Wish = {}) {
      const where = place && { ...address(), ...place }
      const { status, data } = await send("POST /store/carts", headers, {
        region_id: shop().regionId,
        email: "buyer@example.com",
        items: items.map(([variant_id, quantity]) => ({ variant_id, quantity })),
        ...(where ? { shipping_address: where, billing_address: where } : {}),
      })
      expect(status).toBe(200)
      return data.cart.id as string
    }
    const rulesOf = async (cart: string, headers: Headers = {}) => {
      const { status, data } = await send(`GET /store/carts/${cart}/checkout-rules`, headers)
      expect(status).toBe(200)
      return data.checkout_rules
    }
    const setCod = (change: object) =>
      saveSetting(getContainer(), "cod", { ...SETTINGS.cod.parse({}), ...change }, "test")
    const reasons = async (cart: string, payment: "cod" | "online", ip = newIp()) =>
      (await checkCart(sqlFrom(getContainer()), cart, { ip, payment }))?.decision.reviewReasons
    const give = (cart: string, body: object) =>
      send(`POST /store/carts/${cart}/tax-identity`, {}, body)
    async function startPaying(cart: string) {
      const { data } = await send("POST /store/payment-collections", {}, { cart_id: cart })
      return send(
        `POST /store/payment-collections/${data.payment_collection.id}/payment-sessions`,
        {},
        { provider_id: "pp_system_default" },
      )
    }
    const choose = (cart: string) =>
      send(`POST /store/carts/${cart}/shipping-methods`, {}, { option_id: shop().optionId })
    /** The way a customer buys, over the shop's own routes */
    async function order(cart: string, ip = newIp()) {
      await choose(cart)
      expect((await startPaying(cart)).status).toBe(200)
      const { data } = await send(`POST /store/carts/${cart}/complete`, { [IP_HEADER]: ip })
      expect(data.type).toBe("order")
      return data.order.id as string
    }

    it("T13: above the COD limit, cash is gone with an explanation; delivery counts, coupons too", async () => {
      const fits = await piece("SJ-NS-0811", 2_500)
      const small = await piece("SJ-NS-0812", 50)
      const cart = await newCart([[fits, 2]])
      expect(await rulesOf(cart)).toEqual({
        cod: { allowed: true, reason: null, reason_code: null },
        tax_identity: { required: false, given: null },
      })
      expect(
        (
          await rulesOf(
            await newCart([
              [fits, 2],
              [small, 1],
            ]),
          )
        ).cod,
      ).toEqual({
        allowed: false,
        reason: "Cash on delivery is available up to ₹5,000. Please pay online.",
        reason_code: "over_limit",
      })
      // ₹950 fits, but with ₹79 delivery it is ₹1,029
      await setCod({ cod_max_order_paise: 1_000_00 })
      const [bangle] = [await piece("SJ-BG-0813", 950)]
      expect((await rulesOf(await newCart([[bangle, 1]]))).cod.reason_code).toBe("over_limit")
      await setCod({ cod_max_order_paise: 1_029_00 })
      expect((await rulesOf(await newCart([[bangle, 1]]))).cod.allowed).toBe(true)
    })

    it("T13: above ₹2 lakh nobody can pay before the PAN is given, and it is stored encrypted", async () => {
      const lakh = await piece("SJ-NS-0814", 1_00_000)
      const small = await piece("SJ-NS-0815", 50)
      const exact = await newCart([[lakh, 2]])
      expect(await rulesOf(exact)).toMatchObject({
        cod: { allowed: false, reason_code: "over_limit" },
        tax_identity: { required: false },
      })
      const notNeeded = await give(exact, { kind: "pan", pan: PAN })
      expect([notNeeded.status, notNeeded.data.message]).toEqual([
        400,
        "This order doesn't need a PAN.",
      ])

      const cart = await newCart([
        [lakh, 2],
        [small, 1],
      ])
      expect((await rulesOf(cart)).tax_identity).toEqual({ required: true, given: null })
      await choose(cart)
      const early = await startPaying(cart)
      expect([early.status, early.data.type]).toEqual([400, "pan_required"])
      for (const wrong of [
        { kind: "pan", pan: "ABCDE12345" },
        { kind: "pan" },
        { kind: "form97" },
        { kind: "form97", no_pan: true, customer_id: "cus_1" },
      ]) {
        const answer = await give(cart, wrong)
        expect(answer.status).toBe(400)
        expect(JSON.stringify(answer.data)).not.toContain("ABCDE12345")
      }

      const none = await give(cart, { kind: "form97", no_pan: true })
      expect(none.data.tax_identity).toEqual({ kind: "form97", masked: null })
      expect(await reasons(cart, "online")).toEqual(["high_value", "form97"])
      // Many clicks at once leave one row
      const { fulfilled } = await runConcurrently(5, () =>
        give(cart, { kind: "pan", pan: "abcde 1234f" }),
      )
      expect(fulfilled.map(({ status }) => status)).toEqual(Array(5).fill(200))
      expect((await rulesOf(cart)).tax_identity).toEqual({
        required: true,
        given: { kind: "pan", masked: "AB*******F" },
      })
      const rows = await sql<{ row: string }>("select to_jsonb(t)::text as row from tax_identity t")
      expect(rows).toHaveLength(1)
      expect(rows[0]?.row).not.toMatch(/ABCDE|1234/)
      expect(await readPan(sqlFrom(getContainer()), cart)).toBe(PAN)

      const orderId = await order(cart)
      expect((await give(cart, { kind: "form97", no_pan: true })).status).toBe(400)
      const { headers } = await adminHeaders(getContainer())
      const shown = await send(`GET /admin/orders/${orderId}/tax-identity`, headers)
      expect(shown.data.tax_identity).toMatchObject({ kind: "pan", masked: "AB*******F" })
      expect((await send(`GET /admin/orders/${orderId}/tax-identity`)).status).toBe(401)

      // An unused PAN goes after a week, the one of an order stays
      await sql("update tax_identity set updated_at = now() - interval '8 days'")
      const unused = await newCart([
        [lakh, 2],
        [small, 1],
      ])
      await give(unused, { kind: "pan", pan: PAN })
      await forgetOldChecks(sqlFrom(getContainer()))
      expect(await sql("select 1 from tax_identity")).toHaveLength(2)
      await sql("update tax_identity set updated_at = now() - interval '8 days'")
      expect(await forgetOldChecks(sqlFrom(getContainer()))).toBe(1)
      expect(await readPan(sqlFrom(getContainer()), cart)).toBe(PAN)
    })

    it("says where cash is possible (PD-09), and switches and settings work at once", async () => {
      const cart = await newCart([[shop().variantId, 1]])
      const at = async (pin: string) =>
        (await send(`GET /store/pincode/${pin}`)).data.pincode.cod_allowed
      expect([await at("110043"), await at("400001")]).toEqual([true, true])
      await setCod({ cod_blocked_pincodes: ["110040-110050"] })
      expect([await at("110043"), await at("400001")]).toEqual([false, true])
      expect((await rulesOf(cart)).cod.reason).toBe(
        "Cash on delivery isn't available at pincode 110043. Please pay online.",
      )
      const switches = SETTINGS.switches.parse({})
      await saveSetting(getContainer(), "switches", { ...switches, cod_enabled: false }, "test")
      expect(await at("400001")).toBe(false)
      expect((await rulesOf(cart)).cod.reason_code).toBe("switched_off")
      const noAddress = await newCart([[shop().variantId, 1]], { place: null })
      await saveSetting(getContainer(), "switches", switches, "test")
      expect((await rulesOf(noAddress)).cod.reason_code).toBe("no_address")
    })

    it("belongs to one cart", async () => {
      const me = await logIn()
      const mine = await newCart([[shop().variantId, 1]], { headers: me.headers })
      await sql("update cart set customer_id = ? where id = ?", [me.id, mine])
      for (const cart of [mine, "cart_unknown"]) {
        expect((await send(`GET /store/carts/${cart}/checkout-rules`)).status).toBe(404)
        expect((await give(cart, { kind: "pan", pan: PAN })).status).toBe(404)
      }
      expect(
        (await send(`GET /store/carts/${mine}/checkout-rules?total=1`, me.headers)).status,
      ).toBe(400)
    })

    it("staff can block and allow cash for a phone number or an account", async () => {
      const { headers, userId } = await adminHeaders(getContainer())
      const block = (who: string, reason = "Refused twice by phone") =>
        send("POST /admin/cod-blocks", headers, { who, reason })
      const phone = newPhone()
      const typed = `${phone.slice(-10, -5)} ${phone.slice(-5)}`
      expect((await send("GET /admin/cod-blocks")).status).toBe(401)
      const cart = await newCart([[shop().variantId, 1]], { place: { phone } })
      const other = await newCart([[shop().variantId, 1]])
      expect((await rulesOf(cart)).cod.allowed).toBe(true)

      const added = await block(typed)
      expect(added.status).toBe(201)
      expect(added.data.cod_blocks).toMatchObject([
        { reason: "Refused twice by phone", created_by: userId, lifted_at: null },
      ])
      expect(JSON.stringify(added.data)).not.toContain(phone.slice(-10))
      expect((await rulesOf(cart)).cod).toEqual({
        allowed: false,
        reason: "Cash on delivery isn't available for this order. Please pay online.",
        reason_code: "customer",
      })
      expect((await rulesOf(other)).cod.allowed).toBe(true)
      expect((await block(phone)).data.message).toBe("Cash on delivery is already blocked here.")
      for (const wrong of ["12345", "nobody@example.com"]) {
        expect((await block(wrong)).status).toBe(400)
      }
      expect((await block(newPhone(), "x")).status).toBe(400)

      const lift = `POST /admin/cod-blocks/${added.data.cod_blocks[0].id}/lift`
      expect((await send(lift, headers, {})).data.cod_blocks[0].lifted_by).toBe(userId)
      expect((await send(lift, headers, {})).status).toBe(404)
      expect((await rulesOf(cart)).cod.allowed).toBe(true)
      expect((await block(phone)).status).toBe(201)

      // An account, also with a new phone number
      const me = await logIn()
      const mine = await newCart([[shop().variantId, 1]], { headers: me.headers })
      await sql("update cart set customer_id = ? where id = ?", [me.id, mine])
      expect((await block(me.email.toUpperCase())).status).toBe(201)
      expect((await rulesOf(mine, me.headers)).cod.reason_code).toBe("customer")
    })

    it("stops after two refused parcels; the same parcel counts once", async () => {
      const phone = newPhone()
      const db = sqlFrom(getContainer())
      const bought = async (n: number) =>
        buy(getContainer(), shop(), { email: `b${n}@example.com`, address: address(phone) })
      const [first, second] = [await bought(1), await bought(2)]
      const cart = await newCart([[shop().variantId, 1]], { place: { phone } })
      await runConcurrently(5, () => recordRefusal(db, first.orderId))
      expect((await rulesOf(cart)).cod.allowed).toBe(true)
      await recordRefusal(db, second.orderId)
      expect((await rulesOf(cart)).cod.reason_code).toBe("customer")
      await expect(recordRefusal(db, "order_unknown")).rejects.toThrow("was not found")
    })

    it("AD-17: finds the third order in a day from one phone, address or connection", async () => {
      const phone = newPhone()
      const home = { address_1: "H-12", address_2: "Main Road" }
      const ip = newIp()
      const wear = await piece("SJ-NS-0816", 1_200)
      const cart = (place: object) => newCart([[wear, 1]], { place })
      await order(await cart({ phone, ...home }), ip)
      // Trying to order isn't an order
      const tried = await cart({ phone, ...home })
      await send(`POST /store/carts/${tried}/complete`, { [IP_HEADER]: ip })
      expect(await reasons(await cart({ phone, ...home }), "online", ip)).toEqual([])
      await order(await cart({ phone, address_1: "h 12", address_2: "main road" }), ip)

      expect(await reasons(await cart({ phone, ...home }), "online", ip)).toEqual([
        "many_orders_phone",
        "many_orders_address",
        "many_orders_network",
      ])
      expect(await reasons(await cart({ phone, address_1: "9" }), "online")).toEqual([
        "many_orders_phone",
      ])
      expect(await reasons(await cart({}), "online", ip)).toEqual(["many_orders_network"])
      await sql("update order_cart set created_at = now() - interval '25 hours'")
      expect(await reasons(await cart({ phone, ...home }), "online", ip)).toEqual([])

      const dear = await newCart([[wear, 3]])
      expect(await reasons(dear, "cod")).toEqual(["first_cod"])
      expect(await reasons(dear, "online")).toEqual([])
    })

    it("AD-17: remembers a blocked pincode for a day, also when the address is changed", async () => {
      await setCod({ cod_blocked_pincodes: ["400001"] })
      const phone = newPhone()
      const mumbai = { phone, postal_code: "400001", city: "Mumbai" }
      const cart = await newCart([[shop().variantId, 1]], { place: mumbai })
      expect(await reasons(cart, "online")).toEqual(["blocked_pincode"])
      const moved = { shipping_address: address(phone) }
      expect((await send(`POST /store/carts/${cart}`, {}, moved)).status).toBe(200)
      expect((await rulesOf(cart)).cod.allowed).toBe(true)
      expect(await reasons(cart, "online")).toEqual(["blocked_pincode"])
      await sql("update blocked_pincode_attempt set updated_at = now() - interval '25 hours'")
      expect(await reasons(cart, "online")).toEqual([])
    })

    it("the database refuses open PANs, half-filled blocks and phone numbers", async () => {
      const pan = `insert into tax_identity (id, cart_id, kind, sealed, masked) values`
      await expect(sql(`${pan} ('t1', 'c1', 'pan', null, null)`)).rejects.toThrow("is_sealed")
      await expect(sql(`${pan} ('t1', 'c1', 'pan', 'x', '${PAN}')`)).rejects.toThrow("masked")
      const block = `insert into cod_block (id, customer_id, phone_hash, label, reason, created_by) values`
      await expect(sql(`${block} ('b', null, null, '***', 'x', 'x')`)).rejects.toThrow(
        "one_subject",
      )
      await expect(sql(`${block} ('b', null, '9812345610', '***', 'x', 'x')`)).rejects.toThrow(
        "only_hash",
      )
    })

    it("shows a customer their own entries in the copy of their data", async () => {
      const me = await logIn()
      const copy = await exportData(getContainer(), me.id)
      expect(copy).toMatchObject({
        pan: [],
        cash_on_delivery: { blocked_by_staff: false, refused_parcels: 0 },
      })
    })
  },
})
