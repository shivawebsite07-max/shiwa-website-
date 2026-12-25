/// <reference types="jest" />
/** Coupons on real carts (Task 5.5; OF-01, OF-03, CT-03, CO-13, PD-16, AD-08, T08, T35; docs/adr/0022). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { expireHolds } from "../../src/checkout/expire-holds"
import { razorpayNow } from "../helpers/razorpay"
import { refreshProducts } from "../../src/catalogue/indexer"
import { syncPriceHistory } from "../../src/catalogue/price-history"
import { sqlFrom } from "../../src/lib/db"
import { roundMedusaAmount } from "../../src/lib/money"
import {
  forgetCouponsOf,
  forgetOldCartCoupons,
  holdCoupon,
  releaseCoupon,
} from "../../src/offers/cart-coupon"
import { giveApologyCoupon } from "../../src/offers/apology"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { exportData } from "../../src/privacy/export"
import { SETTINGS, saveSetting } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { newPhone } from "../helpers/login"
import { adminHeaders, createSale, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const PERCENT = { kind: "percent", value_bp: 1000 }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, pay, sql, address, shop, logIn } = shopVisitors(api, getContainer)

    async function piece(code: string, rupees: number, category = "Necklace Sets") {
      const price = { pricePaise: rupees * 100, mrpPaise: rupees * 100 }
      const own = category === "Necklace Sets" ? {} : { category, subCategory: "Gram-gold bangles" }
      const sheet = sheetProduct(code, { ...price, ...own } as object)
      const id = await saveProduct(getContainer(), sheet)
      return { id, variant: (await variantIds(getContainer(), id))[0] as string }
    }
    async function newCart(
      items: [string, number][],
      { phone, headers = {}, email = "buyer@example.com" }: Wish = {},
    ) {
      const where = phone === null ? null : address(phone)
      const { status, data } = await send("POST /store/carts", headers, {
        region_id: shop().regionId,
        email,
        items: items.map(([variant_id, quantity]) => ({ variant_id, quantity })),
        ...(where ? { shipping_address: where, billing_address: where } : {}),
      })
      expect(status).toBe(200)
      return data.cart.id as string
    }
    type Wish = { phone?: string | null; headers?: Headers; email?: string }
    const coupon = (code: string, offer: object = PERCENT, terms: object = {}) =>
      createCoupon(
        getContainer(),
        newCouponSchema.parse({ code, title: `Offer ${code}`, offer, ...terms }),
        "test",
      )
    const use = (cart: string, code: string, headers: Headers = {}) =>
      send(`POST /store/carts/${cart}/coupon`, headers, { code })
    const offers = async (cart: string, query = "", headers: Headers = {}) =>
      (await send(`GET /store/carts/${cart}/offers${query}`, headers)).data.offers
    const totalOf = async (cart: string) =>
      roundMedusaAmount(String((await send(`GET /store/carts/${cart}`)).data.cart.total))
    const choose = (cart: string, option_id = shop().optionId) =>
      send(`POST /store/carts/${cart}/shipping-methods`, {}, { option_id })
    async function order(cart: string) {
      await choose(cart)
      return pay(cart)
    }
    const setTerms = (code: string, change: string) =>
      sql(
        `update coupon_terms set ${change} where promotion_id = (select id from promotion where code = ?)`,
        [code],
      )

    it("T08: a valid coupon lowers the total, a wrong one says why and changes nothing", async () => {
      const { variant } = await piece("SJ-NS-1001", 800)
      const cart = await newCart([[variant, 1]])
      await coupon("TEN")
      await coupon("BIG", { kind: "flat", value_paise: 20_000 }, { min_order_paise: 100_000 })
      await coupon("OLD")
      await setTerms("OLD", "starts_at = '2026-01-01', ends_at = '2026-01-31T18:29:00Z'")
      await coupon("SOON", PERCENT, { starts_at: "2099-01-01T00:00:00+05:30" })

      const applied = await use(cart, " ten ")
      expect(applied.status).toBe(200)
      expect(applied.data.offers.coupon).toEqual({
        code: "TEN",
        title: "Offer TEN",
        label: "10% off",
        conditions: [],
        applied: true,
        problem: null,
        discount_paise: 8_000,
      })
      expect(await totalOf(cart)).toBe(72_000)

      const refused = async (code: string) => {
        const { status, data } = await use(cart, code)
        return [status, data.type, data.code, data.message, data.missing_paise]
      }
      const no = [400, "coupon_problem"]
      expect(await refused("OLD")).toEqual([
        ...no,
        "expired",
        "This coupon ended on 31 Jan 2026, 23:59 IST.",
        undefined,
      ])
      expect(await refused("BIG")).toEqual([
        ...no,
        "below_minimum",
        "Add pieces for ₹200 more to use this coupon (from ₹1,000).",
        20_000,
      ])
      expect((await refused("SOON")).slice(2, 4)).toEqual([
        "not_started",
        "This coupon starts on 1 Jan 2099, 00:00 IST.",
      ])
      expect((await refused("NOTHING"))[2]).toBe("unknown")
      // The good coupon is still there
      expect(await totalOf(cart)).toBe(72_000)

      // A new one takes its place, and at the minimum exactly it counts
      const [line] = await sql<{ id: string }>("select id from cart_line_item where cart_id = ?", [
        cart,
      ])
      const pieces = (quantity: number) =>
        send(`POST /store/carts/${cart}/line-items/${line?.id}`, {}, { quantity })
      await pieces(2)
      expect((await use(cart, "BIG")).status).toBe(200)
      expect(await totalOf(cart)).toBe(140_000)
      // Goes when the cart gets too small, and comes back by itself
      await pieces(1)
      expect(await totalOf(cart)).toBe(80_000)
      expect((await offers(cart)).coupon).toMatchObject({
        applied: false,
        problem: { code: "below_minimum" },
        discount_paise: 0,
      })
      await pieces(3)
      expect(await totalOf(cart)).toBe(220_000)

      const without = await send(`DELETE /store/carts/${cart}/coupon`)
      expect(without.data.offers.coupon).toBeNull()
      expect(await totalOf(cart)).toBe(240_000)
    })

    it("OF-01: a fixed amount is taken off exactly, also over lines that can't share it", async () => {
      const items = await Promise.all(["1011", "1012", "1013"].map((n) => piece(`SJ-NS-${n}`, 333)))
      const cart = await newCart(items.map(({ variant }) => [variant, 1]))
      await coupon("HUNDRED", { kind: "flat", value_paise: 10_000 }, { min_order_paise: 50_000 })
      expect((await use(cart, "HUNDRED")).data.offers.coupon.discount_paise).toBe(10_000)
      expect(await totalOf(cart)).toBe(89_900)
    })

    it("OF-01: only pieces of a category, with everything below it", async () => {
      const necklace = await piece("SJ-NS-1021", 1_000)
      const other = await piece("SJ-BG-1022", 500, "Bangles & Kadas")
      const [parent] = await sql<{ id: string; name: string }>(
        "select id, name from product_category where name = 'Necklace Sets' and deleted_at is null",
      )
      await coupon("NECK", PERCENT, { category_ids: [parent?.id] })
      const cart = await newCart([[other.variant, 1]])
      expect((await use(cart, "NECK")).data).toMatchObject({
        code: "wrong_items",
        message: "This coupon is only for: Necklace Sets.",
      })
      const both = await newCart([
        [other.variant, 1],
        [necklace.variant, 2],
      ])
      expect((await use(both, "NECK")).data.offers.coupon.discount_paise).toBe(20_000)
      expect(await totalOf(both)).toBe(230_000)
    })

    it("OF-01: buy 2, get the cheapest free, once per order", async () => {
      const dear = await piece("SJ-NS-1031", 900)
      const cheap = await piece("SJ-NS-1032", 400)
      await coupon("B2G1", { kind: "buy_get", buy_quantity: 2, get_quantity: 1 })
      const two = await newCart([[dear.variant, 2]])
      expect((await use(two, "B2G1")).data.message).toBe("Buy 2, get 1 free: add 1 piece more.")
      const cart = await newCart([
        [dear.variant, 4],
        [cheap.variant, 2],
      ])
      expect((await use(cart, "B2G1")).data.offers.coupon.discount_paise).toBe(40_000)
      expect(await totalOf(cart)).toBe(400_000)
    })

    it("OF-01: free delivery makes our own standard fee ₹0, and the fee returns without it", async () => {
      const { variant } = await piece("SJ-NS-1041", 500)
      const cart = await newCart([[variant, 1]])
      const [standard] = await sql<{ id: string }>(
        "select id from shipping_option where name = 'Standard delivery' and deleted_at is null",
      )
      expect((await choose(cart, standard?.id)).status).toBe(200)
      expect(await totalOf(cart)).toBe(57_900)
      await coupon("SHIPFREE", { kind: "free_shipping" })
      const { data } = await use(cart, "SHIPFREE")
      expect(data.offers.coupon).toMatchObject({ applied: true, discount_paise: 0 })
      expect(await totalOf(cart)).toBe(50_000)
      const { delivery } = (await send(`GET /store/carts/${cart}/delivery`)).data
      expect(delivery.free_shipping).toMatchObject({ unlocked: true, remaining_paise: 0 })
      await send(`DELETE /store/carts/${cart}/coupon`)
      expect(await totalOf(cart)).toBe(57_900)
      const large = await newCart([[variant, 2]])
      expect((await use(large, "SHIPFREE")).data.code).toBe("no_effect")
    })

    it("T35: one single-use coupon, many carts paying at the same moment: exactly one succeeds", async () => {
      const { variant } = await piece("SJ-NS-1051", 700)
      await coupon("SINGLE", PERCENT, { total_limit: 1 })
      const carts: string[] = []
      for (let i = 0; i < 6; i++) {
        const cart = await newCart([[variant, 1]], { email: `b${i}@example.com` })
        await choose(cart)
        expect((await use(cart, "SINGLE")).status).toBe(200)
        carts.push(cart)
      }
      const { fulfilled } = await runConcurrently(carts.length, ({ index }) =>
        startPaying(carts[index] as string),
      )
      const statuses = fulfilled.map(({ status }) => status)
      expect(statuses.filter((status) => status === 200)).toHaveLength(1)
      const refused = fulfilled.filter(({ status }) => status === 409)
      expect(refused).toHaveLength(5)
      expect(refused[0]?.data).toMatchObject({
        type: "coupon_problem",
        code: "limit_reached",
        message:
          "This coupon has been used up. We removed the coupon, so please check the new total.",
      })
      const winner = carts[statuses.indexOf(200)] as string
      const loser = carts[statuses.indexOf(409)] as string
      expect([await totalOf(winner), await totalOf(loser)]).toEqual([63_000, 70_000])
      // Told once, then the full price can be paid
      expect((await startPaying(loser)).status).toBe(200)

      // The winner can try again; a failed payment gives the coupon to the next customer
      expect((await startPaying(winner)).status).toBe(200)
      const next = await newCart([[variant, 1]])
      expect((await use(next, "SINGLE")).data.code).toBe("limit_reached")
      // Not even by itself: only together with the pieces
      await releaseCoupon(sqlFrom(getContainer()), winner)
      expect((await use(next, "SINGLE")).data.code).toBe("limit_reached")
      await expireHolds(getContainer(), { now: new Date(Date.now() + 16 * 60_000) })
      expect((await use(next, "SINGLE")).status).toBe(200)
      expect((await order(next)).data.payment.state).toBe("confirmed")
      expect((await startPaying(winner)).data.code).toBe("limit_reached")
    })

    it("a hold ends by itself, and an order keeps the coupon used even after the hold", async () => {
      const { variant } = await piece("SJ-NS-1061", 700)
      await coupon("ONCE", PERCENT, { total_limit: 1 })
      const [first, second] = [await newCart([[variant, 1]]), await newCart([[variant, 1]])]
      await use(first, "ONCE")
      await use(second, "ONCE")
      const hold = (cart: string) => holdCoupon(getContainer(), cart, "online")
      expect(await hold(first)).toBeNull()
      expect((await hold(second))?.code).toBe("limit_reached")
      await sql("update cart_coupon set held_until = now() - interval '1 second'")
      expect(await hold(second)).toBeNull()
      expect((await order(second)).data.payment.state).toBe("confirmed")
      await sql("update cart_coupon set held_until = null")
      expect((await hold(first))?.code).toBe("limit_reached")
      // A cancelled order gives it back
      await sql(`update "order" set status = 'canceled'`)
      expect(await hold(first)).toBeNull()
    })

    it("a coupon that ends while the customer pays still counts for that payment", async () => {
      const { variant } = await piece("SJ-NS-1071", 700)
      await coupon("LAST")
      const cart = await newCart([[variant, 1]])
      await use(cart, "LAST")
      await choose(cart)
      const started = await startPaying(cart)
      expect(started.status).toBe(200)
      await setTerms("LAST", "ends_at = now()")
      const payment = razorpayNow().pay(started.data.payment.razorpay.order_id)
      expect(await confirmOrderFromPayment(getContainer(), payment.id, "webhook")).toBe("confirmed")
      // ₹700 less 10%, less ₹50 for paying online
      const [bought] = await sql<{ total: string }>(
        `select s.totals->>'current_order_total' as total from order_summary s`,
      )
      expect([payment.amount, roundMedusaAmount(String(bought?.total))]).toEqual([58_000, 58_000])
      const late = await newCart([[variant, 1]])
      expect((await use(late, "LAST")).data.code).toBe("expired")
    })

    it("limits per customer and first orders are checked by phone number, email and account", async () => {
      const { variant } = await piece("SJ-NS-1081", 700)
      await coupon("HELLO", PERCENT, { first_order_only: true })
      await coupon("HELLO2", PERCENT, { first_order_only: true })
      await coupon("MINE", PERCENT, { per_customer_limit: 1 })
      const phone = newPhone()
      const cart = (wish: Wish) => newCart([[variant, 1]], wish)

      // Without an address nobody knows yet: it is checked when paying
      const early = await cart({ phone: null, email: "new@example.com" })
      expect((await use(early, "MINE")).status).toBe(200)
      expect((await holdCoupon(getContainer(), early, "online"))?.code).toBe("phone_needed")

      // Two tabs with two first-order coupons
      const tabs = [
        await cart({ phone, email: "a@example.com" }),
        await cart({ phone, email: "b@example.com" }),
      ]
      await use(tabs[0] as string, "HELLO")
      await use(tabs[1] as string, "HELLO2")
      const { fulfilled } = await runConcurrently(2, ({ index }) =>
        holdCoupon(getContainer(), tabs[index] as string, "online"),
      )
      expect(fulfilled.map((problem) => problem?.code ?? "held").sort()).toEqual([
        "first_order_only",
        "held",
      ])
      await sql("update cart_coupon set held_until = null")

      const bought = await cart({ phone, email: "a@example.com" })
      await use(bought, "MINE")
      expect((await order(bought)).data.payment.state).toBe("confirmed")
      const again = async (wish: Wish, code: string) =>
        (await use(await cart(wish), code)).data.code ?? "fits"
      expect(await again({ phone, email: "c@example.com" }, "MINE")).toBe("already_used")
      expect(await again({ phone, email: "c@example.com" }, "HELLO")).toBe("first_order_only")
      expect(await again({ email: "A@example.com" }, "HELLO")).toBe("first_order_only")
      expect(await again({ email: "c@example.com" }, "HELLO")).toBe("fits")
      expect(await again({ email: "c@example.com" }, "MINE")).toBe("fits")
    })

    it("CT-03, CO-13: shows what fits, what is within reach, and the saving for paying online", async () => {
      const { variant, id } = await piece("SJ-NS-1091", 800)
      await coupon("ONLINE", PERCENT, { online_only: true, listed: true })
      await coupon(
        "NEAR",
        { kind: "flat", value_paise: 10_000 },
        {
          min_order_paise: 90_000,
          listed: true,
          ends_at: "2099-01-01T00:00:00+05:30",
        },
      )
      await coupon("SECRET")
      await coupon("GONE", PERCENT, { listed: true, total_limit: 1 })
      const cart = await newCart([[variant, 1]])
      await use(cart, "GONE")
      await holdCoupon(getContainer(), cart, "online")

      const open = (await send(`GET /store/offers?product_id=${id}`)).data.offers
      expect(open.coupons.map(({ code }: { code: string }) => code)).toEqual(["NEAR", "ONLINE"])
      expect(open.coupons[0].ends_at).toBe("2098-12-31T18:30:00.000Z")
      expect(open.coupons[1]).not.toHaveProperty("ends_at")
      expect(open.online_saving_text).toBe("Save ₹50 when you pay online")
      expect((await send("GET /store/offers?phone=1")).status).toBe(400)

      await use(cart, "ONLINE")
      const online = await offers(cart, "?payment=online")
      expect(online.coupon).toMatchObject({ applied: true, discount_paise: 8_000 })
      expect(online.online_saving).toEqual({
        amount_paise: 5_000,
        applied: true,
        text: "Save ₹50 when you pay online",
      })
      expect(
        online.coupons.map(({ code, usable }: { code: string; usable: boolean }) => [code, usable]),
      ).toEqual([
        ["GONE", true],
        ["ONLINE", true],
        ["NEAR", false],
      ])
      // Cash: both savings are gone
      const cash = await offers(cart, "?payment=cod")
      expect(cash.coupon).toMatchObject({ applied: false, problem: { code: "online_only" } })
      expect(cash.online_saving.applied).toBe(false)
      expect((await holdCoupon(getContainer(), cart, "cod"))?.code).toBe("online_only")

      const switches = { ...SETTINGS.switches.parse({}), online_payment_enabled: false }
      await saveSetting(getContainer(), "switches", switches, "test")
      expect((await offers(cart)).online_saving).toBeNull()
    })

    it("there is no way around our conditions", async () => {
      const { variant } = await piece("SJ-NS-1101", 800)
      await coupon("RULES", PERCENT, { first_order_only: true })
      const cart = await newCart([[variant, 1]])
      const codes = { promo_codes: ["RULES"] }
      expect((await send(`POST /store/carts/${cart}/promotions`, {}, codes)).status).toBe(404)
      expect((await send(`POST /store/carts/${cart}`, {}, codes)).status).toBe(400)
      const region_id = shop().regionId
      expect((await send("POST /store/carts", {}, { region_id, ...codes })).status).toBe(400)
      expect(
        (await send(`POST /store/carts/${cart}/coupon`, {}, { code: "x", discount: 1 })).status,
      ).toBe(400)
      expect(await totalOf(cart)).toBe(80_000)

      const me = await logIn()
      const mine = await newCart([[variant, 1]], { headers: me.headers })
      await sql("update cart set customer_id = ? where id = ?", [me.id, mine])
      expect((await use(mine, "RULES")).status).toBe(404)
      expect((await send(`GET /store/carts/${mine}/offers`)).status).toBe(404)
      expect((await use(mine, "RULES", me.headers)).status).toBe(200)
      const { headers } = await adminHeaders(getContainer())
      for (const path of ["promotions", "promotions/promo_1", "campaigns"]) {
        const { status, data } = await send(`POST /admin/${path}`, headers, {})
        expect([status, data.message]).toEqual([
          400,
          "Please use Promotions → Coupons to add or change a coupon.",
        ])
      }
    })

    it("AD-08: staff add coupons, see their uses, switch them off, and can't move an end to later", async () => {
      const { headers } = await adminHeaders(getContainer())
      const add = (body: object) => send("POST /admin/coupons", headers, body)
      expect((await send("GET /admin/coupons")).status).toBe(401)
      const good = { code: "diwali", title: "Diwali offer", offer: PERCENT }
      const ends_at = "2099-01-01T00:00:00+05:30"
      const added = await add({ ...good, ends_at, listed: true })
      expect([added.status, added.data.coupons[0]]).toMatchObject([
        201,
        { code: "DIWALI", label: "10% off", orders: 0, paying: 0, active: true },
      ])
      for (const [wrong, text] of [
        [{ code: "DIWALI" }, "already exists"],
        [{ code: "A B" }, "3 to 20 letters"],
        [{ code: "X100", offer: { kind: "percent", value_bp: 10_000 } }, "value_bp"],
        [{ code: "X1000", offer: { kind: "flat", value_paise: 10_000 } }, "more than ₹100"],
        [{ code: "PAST", ends_at: "2020-01-01T00:00:00Z" }, "not in the past"],
        [{ code: "CAT", category_ids: ["pcat_unknown"] }, "category was not found"],
        [{ code: "FREE", offer: { kind: "free_shipping" }, category_ids: ["x"] }, "whole parcel"],
        [{ code: "EXTRA", is_automatic: true }, "is_automatic"],
      ] as const) {
        const { status, data } = await add({ ...good, ...wrong })
        expect([status, data.message]).toEqual([400, expect.stringContaining(text)])
      }

      const { variant } = await piece("SJ-NS-1111", 700)
      const cart = await newCart([[variant, 1]])
      await use(cart, "DIWALI")
      expect((await order(cart)).data.payment.state).toBe("confirmed")
      const change = (body: object) =>
        send(`POST /admin/coupons/${added.data.coupons[0].id}`, headers, body)
      expect((await change({ ends_at: null })).status).toBe(400)
      expect((await change({ ends_at: "2099-02-01T00:00:00Z" })).data.message).toContain(
        "can only end earlier",
      )
      const earlier = await change({ ends_at: "2098-01-01T00:00:00Z", total_limit: 1 })
      expect(earlier.data.coupons[0]).toMatchObject({
        ends_at: "2098-01-01T00:00:00.000Z",
        total_limit: 1,
        orders: 1,
      })
      const next = await newCart([[variant, 1]])
      expect((await use(next, "DIWALI")).data.code).toBe("limit_reached")
      await change({ active: false })
      expect((await use(next, "DIWALI")).data.code).toBe("unknown")
      expect((await send("POST /admin/coupons/promo_x", headers, {})).status).toBe(404)
    })

    it("OF-03: a sale price says when it ends only if it really does", async () => {
      const { variant, id } = await piece("SJ-NS-1121", 700)
      const [product] = await sql<{ handle: string }>("select handle from product where id = ?", [
        id,
      ])
      const shown = async () =>
        (await send(`GET /store/catalog/products/${product?.handle}`)).data.product.variants[0]
      expect(await shown()).not.toHaveProperty("sale_ends_at")
      await createSale(getContainer(), [{ variant_id: variant, amount: 600 }], {
        ends_at: new Date("2099-01-01T00:00:00Z"),
      })
      await syncPriceHistory(getContainer(), [variant])
      await refreshProducts(getContainer(), [id])
      expect((await shown()).sale_ends_at).toBe("2099-01-01T00:00:00.000Z")
      await sql("update price_list set ends_at = null")
      expect(await shown()).not.toHaveProperty("sale_ends_at")
    })

    it("AC-05: forgets who used a coupon, but the use still counts; old unused choices go", async () => {
      const { variant } = await piece("SJ-NS-1131", 700)
      await coupon("PRIVATE", PERCENT, { total_limit: 1 })
      const me = await logIn()
      const cart = await newCart([[variant, 1]])
      await use(cart, "PRIVATE")
      expect((await order(cart)).data.payment.state).toBe("confirmed")
      await sql("update cart set customer_id = ? where id = ?", [me.id, cart])
      expect(await exportData(getContainer(), me.id)).toMatchObject({
        coupons: [{ code: "PRIVATE", ordered: true }],
      })
      const db = sqlFrom(getContainer())
      await forgetCouponsOf(db, [me.id], [me.email])
      const [row] = await sql<Record<string, unknown>>("select * from cart_coupon")
      expect(row).toMatchObject({ customer_id: null, phone_hash: null })
      expect(row?.order_id).toMatch(/^order_/)

      const idle = await newCart([[variant, 1]])
      expect((await use(idle, "PRIVATE")).data.code).toBe("limit_reached")
      await setTerms("PRIVATE", "total_limit = 2")
      expect((await use(idle, "PRIVATE")).status).toBe(200)
      expect(await forgetOldCartCoupons(db)).toBe(0)
      await sql("update cart_coupon set updated_at = now() - interval '31 days'")
      expect(await forgetOldCartCoupons(db)).toBe(1)
    })

    it("T32: one apology coupon per late payment, also when the job runs many times at once", async () => {
      const { fulfilled, rejected } = await runConcurrently(6, () =>
        giveApologyCoupon(getContainer(), "pay_A"),
      )
      expect(rejected).toEqual([])
      const code = fulfilled[0]?.code as string
      expect(code).toMatch(/^SORRY[2-9A-HJKMNP-Z]{10}$/)
      expect(fulfilled).toEqual(Array(6).fill({ code, value_paise: 10_000 }))
      const [left] = await sql<{ terms: number; codes: number }>(
        `select (select count(*)::int from coupon_terms) as terms,
           (select count(*)::int from promotion where deleted_at is null) as codes`,
      )
      expect(left).toEqual({ terms: 1, codes: 1 })
      expect((await giveApologyCoupon(getContainer(), "pay_B"))?.code).not.toBe(code)

      // The owner's amount counts for the next ones, never for one already sent
      const amount = (apology_coupon_paise: number) =>
        saveSetting(
          getContainer(),
          "payment",
          SETTINGS.payment.parse({ apology_coupon_paise }),
          "test",
        )
      await amount(25_000)
      expect((await giveApologyCoupon(getContainer(), "pay_A"))?.value_paise).toBe(10_000)
      expect((await giveApologyCoupon(getContainer(), "pay_C"))?.value_paise).toBe(25_000)
      await amount(0)
      expect(await giveApologyCoupon(getContainer(), "pay_D")).toBeNull()

      // It works once, isn't in the public list, and says its conditions
      const { variant } = await piece("SJ-NS-1090", 700)
      const cart = await newCart([[variant, 1]])
      const listed = await send(`GET /store/carts/${cart}/coupons`)
      expect(JSON.stringify(listed.data)).not.toContain("SORRY")
      expect((await use(cart, code)).status).toBe(200)
      expect(await totalOf(cart)).toBe(60_000)
      await choose(cart)
      expect((await startPaying(cart)).status).toBe(200)
      const second = await newCart([[variant, 1]], { email: "b@example.com" })
      expect((await use(second, code)).data.code).toBe("limit_reached")
    })

    it("the database refuses impossible coupons and open phone numbers", async () => {
      await coupon("CHECKS")
      await expect(setTerms("CHECKS", "total_limit = 0")).rejects.toThrow("amounts")
      await expect(setTerms("CHECKS", "min_order_paise = -1")).rejects.toThrow("amounts")
      await expect(
        setTerms("CHECKS", "starts_at = now(), ends_at = now() - interval '1 day'"),
      ).rejects.toThrow("dates")
      await expect(
        sql(
          "insert into cart_coupon (id, cart_id, promotion_id, phone_hash) values ('c', 'c', 'p', '9812345610')",
        ),
      ).rejects.toThrow("only_hash")
    })
  },
})
