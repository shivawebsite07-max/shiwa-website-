/// <reference types="jest" />
/** What an order costs, on real carts (Task 5.6; CO-08, CO-15, CT-04, CT-05, CT-08, T33; docs/adr/0023). */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { updateProductVariantsWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { refreshProducts } from "../../src/catalogue/indexer"
import { forgetGiftWraps, forgetOldCartExtras } from "../../src/checkout/gift-wrap"
import { computeCheckoutTotals } from "../../src/checkout/totals"
import { sqlFrom } from "../../src/lib/db"
import { fromMedusaAmount, roundMedusaAmount } from "../../src/lib/money"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { exportData } from "../../src/privacy/export"
import { SETTINGS, saveSetting, type Setting, type SettingName } from "../../src/settings"
import { IP_HEADER, newIp } from "../helpers/login"
import { adminHeaders, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, logIn, alerts } = shopVisitors(api, getContainer)

    async function piece(code: string, rupees: number, more: object = {}) {
      const price = { pricePaise: rupees * 100, mrpPaise: rupees * 100 }
      const id = await saveProduct(getContainer(), sheetProduct(code, { ...price, ...more }))
      return { id, variant: (await variantIds(getContainer(), id))[0] as string }
    }
    async function newCart(items: [string, number][], place: object | null = {}) {
      const where = place && { ...address(), ...place }
      const { status, data } = await send(
        "POST /store/carts",
        {},
        {
          region_id: shop().regionId,
          email: "buyer@example.com",
          items: items.map(([variant_id, quantity]) => ({ variant_id, quantity })),
          ...(where ? { shipping_address: where, billing_address: where } : {}),
        },
      )
      expect(status).toBe(200)
      return data.cart.id as string
    }
    const totalsOf = async (cart: string, query = "") => {
      const { status, data } = await send(`GET /store/carts/${cart}/totals${query}`)
      expect(status).toBe(200)
      return data.totals
    }
    const codes = (totals: { warnings: { code: string }[] }) => totals.warnings.map((w) => w.code)
    const set = <Name extends SettingName>(name: Name, change: object) =>
      saveSetting(
        getContainer(),
        name,
        { ...SETTINGS[name].parse({}), ...change } as Setting<Name>,
        "test",
      )
    const setPrice = (id: string, rupees: number) =>
      updateProductVariantsWorkflow(getContainer()).run({
        input: {
          selector: { id },
          update: { prices: [{ currency_code: "inr", amount: rupees }] },
        },
      })
    async function setStock(variant: string, units: number) {
      const [level] = await sql<{ item: string; place: string }>(
        `select l.inventory_item_id as item, l.location_id as place from inventory_level l
         join product_variant_inventory_item v on v.inventory_item_id = l.inventory_item_id
         where v.variant_id = ? and l.deleted_at is null`,
        [variant],
      )
      await getContainer()
        .resolve(Modules.INVENTORY)
        .updateInventoryLevels([
          {
            inventory_item_id: level?.item as string,
            location_id: level?.place as string,
            stocked_quantity: units,
          },
        ])
    }
    const option = async (name: string) =>
      (
        await sql<{ id: string }>(
          "select id from shipping_option where name = ? and deleted_at is null",
          [name],
        )
      )[0]?.id as string
    const coupon = (code: string, offer: object, terms: object = {}) =>
      createCoupon(
        getContainer(),
        newCouponSchema.parse({ code, title: code, offer, ...terms }),
        "test",
      )
    const PERCENT = { kind: "percent", value_bp: 1000 }

    it("CO-08, CT-04: every part of the price, online and in cash, with GST inside", async () => {
      const ring = await piece("SJ-NS-1201", 500)
      const purse = await piece("SJ-NS-1202", 300, { hsn: "4202", gstRateBp: 1800 })
      const cart = await newCart(
        [
          [ring.variant, 1],
          [purse.variant, 1],
        ],
        { postal_code: "400001", city: "Mumbai" },
      )
      await coupon("TEN", PERCENT)
      await send(`POST /store/carts/${cart}/coupon`, {}, { code: "TEN" })

      const open = await totalsOf(cart)
      expect(open).toMatchObject({
        payment: null,
        currency: "INR",
        subtotal_paise: 80_000,
        discount_total_paise: 8_000,
        prepaid_saving_paise: 0,
        shipping_paise: 7_900,
        shipping_is_estimate: true,
        gift_wrap: null,
        gift_wrap_paise: 0,
        cod_fee_paise: 0,
        grand_total_paise: 79_900,
        coupon: { code: "TEN", label: "10% off", free_delivery: false },
        online_saving_text: "Save ₹50 when you pay online",
        warnings: [],
        can_pay: true,
        changed: false,
        rules: { cod: { allowed: true }, tax_identity: { required: false } },
      })
      const online = await totalsOf(cart, "?payment=online")
      expect(online).toMatchObject({ prepaid_saving_paise: 5_000, grand_total_paise: 74_900 })
      // Added in one request, so their order isn't fixed
      const dearFirst = online.lines.sort(
        (a: any, b: any) => b.line_total_paise - a.line_total_paise,
      )
      expect(dearFirst).toMatchObject([
        { quantity: 1, line_total_paise: 50_000, discount_paise: 5_000, to_pay_paise: 41_875 },
        { tax: { rate_bp: 1800 }, discount_paise: 3_000, prepaid_saving_paise: 1_875 },
      ])
      // ₹418.75 at 3%, ₹251.25 at 18% and ₹79 at 3%, each rounded once
      expect(online.tax).toMatchObject({
        supply: "inter_state",
        total_paise: 1_220 + 3_833 + 230,
        igst_paise: 5_283,
        cgst_paise: 0,
      })
      const cash = await totalsOf(cart, "?payment=cod")
      expect(cash).toMatchObject({ cod_fee_paise: 4_900, grand_total_paise: 84_800 })
      // Nothing that helps to get around the checks of an order
      expect(JSON.stringify(cash)).not.toMatch(/review/i)
      expect((await send(`GET /store/carts/${cart}/totals?total=1`)).status).toBe(400)
    })

    it("cash takes back a coupon that is only for online payment, and its free delivery", async () => {
      const { variant } = await piece("SJ-NS-1211", 500)
      const cart = await newCart([[variant, 1]])
      await coupon("ONLINE", PERCENT, { online_only: true })
      await coupon("SHIP", { kind: "free_shipping" }, { online_only: true })
      await send(`POST /store/carts/${cart}/coupon`, {}, { code: "ONLINE" })
      expect((await totalsOf(cart, "?payment=online")).grand_total_paise).toBe(52_900 - 5_000)
      const cash = await totalsOf(cart, "?payment=cod")
      expect(cash).toMatchObject({
        discount_total_paise: 0,
        coupon: null,
        grand_total_paise: 62_800,
      })
      expect(cash.warnings[0].text).toBe(
        "Coupon ONLINE isn't used. This coupon works only when you pay online.",
      )
      await send(`POST /store/carts/${cart}/coupon`, {}, { code: "SHIP" })
      expect((await totalsOf(cart, "?payment=online")).shipping_paise).toBe(0)
      expect((await totalsOf(cart, "?payment=cod")).shipping_paise).toBe(7_900)
    })

    it("CO-15: a new price is shown with the old one, and must be seen before paying", async () => {
      const { variant } = await piece("SJ-NS-1221", 800)
      const other = await piece("SJ-NS-1222", 100)
      const cart = await newCart([[variant, 1]])
      await coupon("TEN", PERCENT)
      await send(`POST /store/carts/${cart}/coupon`, {}, { code: "TEN" })
      await send(`POST /store/carts/${cart}/shipping-methods`, {}, { option_id: shop().optionId })
      const before = await totalsOf(cart, "?payment=online")
      expect(before).toMatchObject({ subtotal_paise: 80_000, discount_total_paise: 8_000 })
      expect((await totalsOf(cart, `?payment=online&seen=${before.version}`)).changed).toBe(false)

      await setPrice(variant, 750)
      const { data } = await send("POST /store/payment-collections", {}, { cart_id: cart })
      const pay = (version?: string) =>
        send(
          `POST /store/payment-collections/${data.payment_collection.id}/payment-sessions`,
          version ? { [TOTAL_VERSION_HEADER]: version } : {},
          { provider_id: "pp_system_default" },
        )
      const refused = await pay(before.version)
      expect(refused.status).toBe(409)
      expect(refused.data).toMatchObject({
        type: "total_changed",
        message: "The total of your order has changed. Please check it before you pay.",
        // The coupon follows the new price
        totals: { subtotal_paise: 75_000, discount_total_paise: 7_500, changed: true },
      })
      expect(refused.data.totals.warnings).toMatchObject([
        { code: "price_changed", blocking: false },
      ])
      expect(refused.data.totals.warnings[0].text).toMatch(/changed from ₹800 to ₹750\.$/)
      expect((await pay()).status).toBe(409)

      // The note stays, also after a reload and another piece, until the customer pays
      await send(
        `POST /store/carts/${cart}/line-items`,
        {},
        {
          variant_id: other.variant,
          quantity: 1,
        },
      )
      const now = await totalsOf(cart, `?payment=online&seen=${before.version}`)
      expect([codes(now), now.changed]).toEqual([["price_changed"], true])
      // Medusa's own cart has the same prices
      const [line] = await sql<{ price: string }>(
        "select unit_price::text as price from cart_line_item where cart_id = ? and variant_id = ?",
        [cart, variant],
      )
      expect(fromMedusaAmount(line?.price as string)).toBe(75_000)
      expect((await pay(now.version)).status).toBe(200)
      expect((await totalsOf(cart, "?payment=online")).warnings).toEqual([])
    })

    it("CO-15: many looks at the same moment all give the new total, and a piece without a price can't be bought", async () => {
      const { variant } = await piece("SJ-NS-1225", 1_800)
      const cart = await newCart([[variant, 1]])
      await totalsOf(cart)
      await setPrice(variant, 1_750)
      const looks = await Promise.all(
        Array.from({ length: 8 }, () => send(`GET /store/carts/${cart}/totals?payment=online`)),
      )
      expect(looks.map(({ status }) => status)).toEqual(Array(8).fill(200))
      expect(new Set(looks.map(({ data }) => data.totals.version)).size).toBe(1)
      expect(looks[0]?.data.totals).toMatchObject({ subtotal_paise: 175_000 })
      expect(looks.every(({ data }) => codes(data.totals)[0] === "price_changed")).toBe(true)

      // Another change of the same cart takes longer than Medusa waits (2 seconds)
      const locking = getContainer().resolve(Modules.LOCKING)
      await locking.acquire(cart, { ownerId: "test", expire: 60 })
      await setPrice(variant, 1_700)
      const slow = totalsOf(cart)
      await new Promise((done) => setTimeout(done, 3_000))
      await locking.release(cart, { ownerId: "test" })
      expect((await slow).subtotal_paise).toBe(170_000)

      // Taken away in the database, so the shop's list doesn't know it yet
      await sql(
        `update price set deleted_at = now() where price_set_id in
           (select price_set_id from product_variant_price_set where variant_id = ?)`,
        [variant],
      )
      const gone = await totalsOf(cart, "?payment=online")
      expect([codes(gone), gone.can_pay]).toEqual([["unavailable"], false])
      expect((await startPaying(cart)).status).toBe(409)
    })

    it("CO-15: a coupon that ends is taken off and said so; one that is being paid with stays", async () => {
      const { variant } = await piece("SJ-NS-1231", 800)
      await coupon("SHORT", PERCENT)
      const end = (when: string) => sql(`update coupon_terms set ends_at = ${when}`)
      const cart = await newCart([[variant, 1]])
      await send(`POST /store/carts/${cart}/coupon`, {}, { code: "SHORT" })
      await send(`POST /store/carts/${cart}/shipping-methods`, {}, { option_id: shop().optionId })
      const paying = await newCart([[variant, 1]])
      await send(`POST /store/carts/${paying}/coupon`, {}, { code: "SHORT" })
      expect((await startPaying(paying)).status).toBe(200)
      const [held] = await sql("select held_until from cart_coupon where cart_id = ?", [paying])

      await end("now()")
      expect(await totalsOf(cart)).toMatchObject({
        discount_total_paise: 0,
        coupon: null,
        changed: true,
        warnings: [{ code: "coupon", blocking: false }],
      })
      expect(await totalsOf(paying, "?payment=online")).toMatchObject({
        discount_total_paise: 8_000,
        warnings: [],
      })
      // Trying again works, but doesn't keep the ended coupon alive for longer
      expect((await startPaying(paying)).status).toBe(200)
      expect(
        (await sql("select held_until from cart_coupon where cart_id = ?", [paying]))[0],
      ).toEqual(held)
    })

    it("CT-05: says what sold out or isn't sold any more, and nobody can pay for it", async () => {
      const [gone, few, hidden, madeToOrder] = await Promise.all([
        piece("SJ-NS-1241", 300),
        piece("SJ-NS-1242", 300),
        piece("SJ-NS-1243", 300),
        piece("SJ-NS-1244", 300, { madeToOrderDays: 5, returnable: false }),
      ])
      const cart = await newCart([
        [gone.variant, 1],
        [few.variant, 2],
        [hidden.variant, 1],
        [madeToOrder.variant, 1],
      ])
      await setStock(gone.variant, 0)
      await setStock(few.variant, 1)
      await setStock(madeToOrder.variant, 0)
      await updateProductsWorkflow(getContainer()).run({
        input: { selector: { id: hidden.id }, update: { status: "draft" } },
      })
      await refreshProducts(getContainer(), [hidden.id])
      const totals = await totalsOf(cart, "?payment=online")
      expect(totals.can_pay).toBe(false)
      expect(totals.warnings.map((w: any) => [w.code, w.blocking]).sort()).toEqual([
        ["less_stock", true],
        ["sold_out", true],
        ["unavailable", true],
      ])
      const fewLeft = totals.warnings.find((w: any) => w.code === "less_stock")
      expect(fewLeft.text).toMatch(/^Only 1 of .+ can be ordered now, and your cart has 2\./)
      const { status, data } = await startPaying(cart)
      expect([status, data.type]).toEqual([409, "cannot_pay"])
      expect(data.message).toBe(totals.warnings[0].text)
    })

    it("delivery, switches and COD rules stand in the way with a reason", async () => {
      const { variant } = await piece("SJ-NS-1251", 800)
      const cart = await newCart([[variant, 1]])
      const standard = await option("Standard delivery")
      const sameDay = await option("Same-day / next-day delivery")
      expect((await totalsOf(cart, `?shipping_option_id=${standard}`)).shipping_paise).toBe(7_900)
      const early = await totalsOf(cart, `?shipping_option_id=${sameDay}`)
      expect(early).toMatchObject({ shipping_paise: 14_900, can_pay: false })
      expect(codes(early)).toEqual(["delivery"])
      const unknown = await send(`GET /store/carts/${cart}/totals?shipping_option_id=so_x`)
      expect(unknown.status).toBe(400)

      await set("shipping", { undeliverable_pincodes: ["110043"] })
      expect(codes(await totalsOf(cart))).toEqual(["delivery"])
      await set("shipping", {})
      await set("cod", { cod_max_order_paise: 50_000 })
      expect(codes(await totalsOf(cart, "?payment=cod"))).toEqual(["cod"])
      expect(await totalsOf(cart)).toMatchObject({ can_pay: true, warnings: [] })
      await set("switches", { online_payment_enabled: false, checkout_paused: true })
      const off = await totalsOf(cart, "?payment=online")
      expect(codes(off)).toEqual(["online_payment", "checkout_paused"])
      expect(off.prepaid_saving_paise).toBe(0)
      const empty = await newCart([])
      expect(await totalsOf(empty)).toMatchObject({ grand_total_paise: 0, can_pay: false })
    })

    it("CT-08: gift wrap costs what the owner set, only when the customer adds it", async () => {
      const { variant } = await piece("SJ-NS-1261", 1_200)
      const cart = await newCart([[variant, 1]])
      const wrap = (body: object) => send(`POST /store/carts/${cart}/gift-wrap`, {}, body)
      expect((await wrap({ message: "Hi" })).status).toBe(400)
      expect((await totalsOf(cart)).gift_wrap).toBeNull()
      await set("gift_wrap", { gift_wrap_price_paise: 4_900 })
      expect(await totalsOf(cart)).toMatchObject({
        gift_wrap: { price_paise: 4_900, chosen: false, message: null },
        gift_wrap_paise: 0,
      })
      expect((await wrap({ message: "x".repeat(201) })).status).toBe(400)
      expect((await wrap({ message: "Hi\u0007" })).status).toBe(400)
      expect((await wrap({ message: "Hi", price_paise: 0 })).status).toBe(400)
      const card = "Happy birthday, Asha!\nLove from all of us"
      expect((await wrap({ message: card })).data).toEqual({ gift_wrap: { message: card } })
      const wrapped = await totalsOf(cart)
      expect(wrapped).toMatchObject({
        gift_wrap_paise: 4_900,
        shipping_paise: 0,
        grand_total_paise: 124_900,
        gift_wrap: { chosen: true, message: card },
      })
      await set("gift_wrap", {})
      const off = await totalsOf(cart)
      expect([codes(off), off.grand_total_paise]).toEqual([["gift_wrap"], 120_000])
      await set("gift_wrap", { gift_wrap_price_paise: 4_900 })

      // Staff see it at the order
      await send(`POST /store/carts/${cart}/shipping-methods`, {}, { option_id: shop().optionId })
      expect((await startPaying(cart)).status).toBe(200)
      const { data } = await send(`POST /store/carts/${cart}/complete`)
      const { headers } = await adminHeaders(getContainer())
      const seen = await send(`GET /admin/orders/${data.order.id}/gift-wrap`, headers)
      expect(seen.data).toEqual({ gift_wrap: { message: card } })
      expect((await wrap({ message: "Too late" })).status).toBe(400)
      await forgetGiftWraps(sqlFrom(getContainer()), { orderIds: [data.order.id] })
      expect(await sql("select 1 from cart_gift_wrap")).toEqual([])
      const other = await newCart([[variant, 1]])
      await send(`POST /store/carts/${other}/gift-wrap`, {}, {})
      expect((await send(`DELETE /store/carts/${other}/gift-wrap`)).data.gift_wrap).toBeNull()
    })

    it("T33: a price or total from the browser is refused and noted; the payment is for the real price", async () => {
      const { variant } = await piece("SJ-NS-1271", 1_500)
      const cart = await newCart([[variant, 1]])
      const logger = getContainer().resolve(ContainerRegistrationKeys.LOGGER)
      const warn = jest.spyOn(logger, "warn")
      const { data } = await send("POST /store/payment-collections", {}, { cart_id: cart })
      const sessions = `/store/payment-collections/${data.payment_collection.id}/payment-sessions`
      const provider_id = "pp_system_default"
      const tries: [string, object, string[]][] = [
        [
          "POST /store/carts/:id/line-items",
          { variant_id: variant, unit_price: 1 },
          ["unit_price"],
        ],
        ["POST /store/carts/:id", { metadata: { grandTotal: 1 } }, ["grandTotal"]],
        ["POST /store/carts", { items: [{ variant_id: variant, unit_price: 1 }] }, ["unit_price"]],
        [
          "POST /store/carts/:id/shipping-methods",
          { option_id: "x", data: { amount: 0 } },
          ["amount"],
        ],
        ["POST /store/payment-collections", { cart_id: cart, amount: 1 }, ["amount"]],
        [
          "POST /store/payment-collections/:id/payment-sessions",
          { provider_id, data: { order: { total_paise: 100 } } },
          ["total_paise"],
        ],
      ]
      for (const [route, body, fields] of tries) {
        warn.mockClear()
        const path = route.endsWith("payment-sessions")
          ? `POST ${sessions}`
          : route.replace(":id", cart)
        const answer = await send(path, {}, body)
        expect([route, answer.status, answer.data.message]).toEqual([
          route,
          400,
          "Prices and totals are worked out by the shop and can't be sent.",
        ])
        const noted = warn.mock.calls.map(([text]) => String(text)).join("\n")
        expect(noted).toContain("Security: own_price")
        expect(noted).toContain(`"route":"${route}","fields":${JSON.stringify(fields)}`)
        expect(noted).not.toContain(cart)
      }
      expect((await totalsOf(cart)).subtotal_paise).toBe(150_000)
      await send(`POST /store/carts/${cart}/shipping-methods`, {}, { option_id: shop().optionId })
      expect((await startPaying(cart)).status).toBe(200)
      const [session] = await sql<{ amount: string }>("select amount::text from payment_session")
      expect(roundMedusaAmount(session?.amount as string)).toBe(150_000)

      // Many tries from one place reach the owner
      const same = { [IP_HEADER]: newIp() }
      for (let i = 0; i < 20; i++) {
        await send(`POST /store/carts/${cart}`, same, { metadata: { total: i } })
      }
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ title: "One visitor tries to set prices of their own" }),
      )
    })

    it("AC-05: cards are in the export, old ones go, and the database checks both tables", async () => {
      const { variant } = await piece("SJ-NS-1281", 300)
      await set("gift_wrap", { gift_wrap_price_paise: 4_900 })
      const cart = await newCart([[variant, 1]])
      await send(`POST /store/carts/${cart}/gift-wrap`, {}, { message: "For Asha" })
      await totalsOf(cart)
      const me = await logIn()
      await sql("update cart set customer_id = ? where id = ?", [me.id, cart])
      expect(await exportData(getContainer(), me.id)).toMatchObject({
        gift_cards: [{ message: "For Asha" }],
      })
      const db = sqlFrom(getContainer())
      expect(await forgetOldCartExtras(db)).toBe(0)
      await expect(sql("update cart_shown_price set price_paise = -1")).rejects.toThrow("amount")
      await expect(sql("update cart_gift_wrap set message = ''")).rejects.toThrow("message")
      for (const table of ["cart_gift_wrap", "cart_shown_price"]) {
        await sql(`update ${table} set updated_at = now() - interval '31 days'`)
      }
      expect(await forgetOldCartExtras(db)).toBe(2)
      const ask = { paymentMethod: null, ip: "?" }
      expect(await computeCheckoutTotals(getContainer(), "cart_unknown", ask)).toBeNull()
    })
  },
})
