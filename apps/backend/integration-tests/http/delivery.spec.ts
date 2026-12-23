/// <reference types="jest" />
/** Delivery options, fees and dates on real carts (Task 5.3; CO-05, CT-06, PD-09; docs/adr/0020). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import { SETTINGS, saveSetting, type Setting } from "../../src/settings"
import { addWorkingDays, istDay, nextDay, showDay, workingDayFrom } from "../../src/shipping/dates"
import { saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const HOLIDAYS = SETTINGS.shipping.parse({}).holidays
const MUMBAI = { postal_code: "400001", city: "Mumbai" }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, address, shop } = shopVisitors(api, getContainer)
    /** ₹500, five on the shelf */
    let bangle = ""
    beforeEach(async () => {
      const id = await saveProduct(
        getContainer(),
        sheetProduct("SJ-BG-0701", { pricePaise: 50_000, mrpPaise: 80_000 }),
      )
      ;[bangle = ""] = await variantIds(getContainer(), id)
    })

    const setShipping = (change: Partial<Setting<"shipping">>) =>
      saveSetting(getContainer(), "shipping", { ...SETTINGS.shipping.parse({}), ...change }, "test")
    async function newCart(quantity: number, place: object | null = {}, variant_id = bangle) {
      const { status, data } = await send(
        "POST /store/carts",
        {},
        {
          region_id: shop().regionId,
          email: "buyer@example.com",
          items: [{ variant_id, quantity }],
          ...(place
            ? {
                shipping_address: { ...address(), ...place },
                billing_address: { ...address(), ...place },
              }
            : {}),
        },
      )
      expect(status).toBe(200)
      return data.cart as { id: string; items: { id: string }[] }
    }
    const deliveryOf = async (cart: string, query = "") =>
      (await send(`GET /store/carts/${cart}/delivery${query}`)).data.delivery
    const codes = (delivery: { options: { code: string }[] }) => delivery.options.map((o) => o.code)
    const choose = (cart: string, option_id: string, data?: object) =>
      send(
        `POST /store/carts/${cart}/shipping-methods`,
        {},
        { option_id, ...(data ? { data } : {}) },
      )
    const chosen = async (cart: string) => {
      const { data } = await send(
        `GET /store/carts/${cart}?fields=+shipping_methods.name,+shipping_methods.data`,
      )
      return data.cart.shipping_methods.map(
        (m: { name: string; amount: number; data: unknown }) => [m.name, m.amount, m.data],
      )
    }
    const idOf = async (code: string) =>
      (
        await sql<{ id: string }>(
          "select id from shipping_option where data->>'id' = ? and deleted_at is null",
          [code],
        )
      )[0]?.id as string

    it("CO-05, CT-06: ₹79 below ₹999 and free from there, also when pieces or coupons change", async () => {
      const cart = await newCart(1)
      const today = istDay(new Date())
      const latest = addWorkingDays(today, 7, HOLIDAYS)
      const delivery = await deliveryOf(cart.id)
      expect(delivery).toEqual({
        pincode: "110043",
        deliverable: true,
        options: [
          {
            id: await idOf("standard"),
            code: "standard",
            label: "Standard delivery",
            fee_paise: 7_900,
            earliest: addWorkingDays(today, 3, HOLIDAYS),
            latest,
            text: `Delivery by ${showDay(latest)}`,
          },
        ],
        free_shipping: { threshold_paise: 99_900, remaining_paise: 49_900, unlocked: false },
      })
      // The route that today's checkout page uses gives the same fee
      const asked = await send(
        `POST /store/shipping-options/${delivery.options[0].id}/calculate`,
        {},
        { cart_id: cart.id, data: { amount: 1 } },
      )
      expect([asked.status, asked.data.shipping_option.amount]).toEqual([200, 79])
      // What a visitor sends along changes nothing
      expect((await choose(cart.id, delivery.options[0].id, { amount: 1 })).status).toBe(200)
      expect(await chosen(cart.id)).toEqual([["Standard delivery", 79, {}]])

      await send(
        `POST /store/carts/${cart.id}/line-items/${cart.items[0]?.id}`,
        {},
        { quantity: 2 },
      )
      expect(await chosen(cart.id)).toEqual([["Standard delivery", 0, {}]])
      expect((await deliveryOf(cart.id)).free_shipping.unlocked).toBe(true)

      // ₹1,000 minus 7.77% is ₹922.30, so below ₹999 again (Q1: after coupons)
      await createPromotionsWorkflow(getContainer()).run({
        input: {
          promotionsData: [
            {
              code: "TEST777",
              type: "standard",
              status: "active",
              is_tax_inclusive: true,
              application_method: {
                type: "percentage",
                target_type: "items",
                allocation: "across",
                value: 7.77,
                currency_code: "inr",
              },
            },
          ],
        },
      })
      const codesUrl = `/store/carts/${cart.id}/promotions`
      expect((await send(`POST ${codesUrl}`, {}, { promo_codes: ["TEST777"] })).status).toBe(200)
      expect((await deliveryOf(cart.id)).free_shipping.remaining_paise).toBe(99_900 - 92_230)
      expect(await chosen(cart.id)).toEqual([["Standard delivery", 79, {}]])
      await send(`DELETE ${codesUrl}`, {}, { promo_codes: ["TEST777"] })
      expect(await chosen(cart.id)).toEqual([["Standard delivery", 0, {}]])
    })

    it("same-day only for listed pincodes and pieces on the shelf, and Medusa enforces it", async () => {
      const sameDay = await idOf("same_day")
      const cart = await newCart(1)
      expect((await choose(cart.id, sameDay)).status).toBe(400) // the list is empty

      await setShipping({ same_day_pincodes: ["110001-110099"], same_day_cutoff_ist: "00:00" })
      const day = workingDayFrom(nextDay(istDay(new Date())), HOLIDAYS)
      expect((await deliveryOf(cart.id)).options[1]).toMatchObject({
        id: sameDay,
        code: "same_day",
        label: expect.stringMatching(/^Next(-| working )day delivery$/),
        fee_paise: 14_900,
        text: `Delivery by ${showDay(day)}`,
      })
      expect((await choose(cart.id, sameDay)).status).toBe(200)
      expect(await chosen(cart.id)).toEqual([["Same-day / next-day delivery", 149, {}]])
      const listed = await send(`GET /store/shipping-options?cart_id=${cart.id}`)
      expect(listed.data.shipping_options.map((o: { id: string }) => o.id)).toContain(sameDay)

      // Another address: Medusa takes the chosen delivery away
      await send(
        `POST /store/carts/${cart.id}`,
        {},
        { shipping_address: { ...address(), ...MUMBAI } },
      )
      expect(await chosen(cart.id)).toEqual([])
      expect(codes(await deliveryOf(cart.id))).toEqual(["standard"])
      expect((await choose(cart.id, sameDay)).status).toBe(400)
      const after = await send(`GET /store/shipping-options?cart_id=${cart.id}`)
      expect(after.data.shipping_options.map((o: { id: string }) => o.id)).not.toContain(sameDay)
    })

    it("a made-to-order piece takes longer and can't come the same day (PD-09)", async () => {
      await setShipping({ same_day_pincodes: ["110043"] })
      const id = await saveProduct(
        getContainer(),
        sheetProduct("SJ-NS-0702", {
          madeToOrderDays: 10,
          returnable: false,
          sizes: [{ size: "Free size", stock: 0 }],
        }),
      )
      const [variant = ""] = await variantIds(getContainer(), id)
      const latest = addWorkingDays(istDay(new Date()), 17, HOLIDAYS)
      const cart = await newCart(1, {}, variant)
      const { options } = await deliveryOf(cart.id)
      expect(options).toMatchObject([{ code: "standard", latest }])

      const pin = (query: string) => send(`GET /store/pincode/110043${query}`)
      const shelf = await pin(`?variant_id=${bangle}`)
      expect(shelf.data.pincode).toMatchObject({ deliverable: true, same_day_eligible: true })
      expect(codes({ options: shelf.data.delivery })).toEqual(["standard", "same_day"])
      expect(JSON.stringify(shelf.data)).not.toContain("fee")
      const made = await pin(`?variant_id=${variant}`)
      expect(made.data.pincode.same_day_eligible).toBe(false)
      expect(made.data.delivery).toMatchObject([{ code: "standard", latest }])
      expect((await pin("?variant_id=nothing")).status).toBe(404)
      expect((await pin("?other=1")).status).toBe(400)
    })

    it("estimates with a typed pincode until the cart has an address", async () => {
      await setShipping({ same_day_pincodes: ["110043"], undeliverable_pincodes: ["700001"] })
      const cart = await newCart(1, null)
      expect(await deliveryOf(cart.id)).toMatchObject({
        pincode: null,
        deliverable: null,
        options: [{ code: "standard", fee_paise: 7_900 }],
      })
      expect(codes(await deliveryOf(cart.id, "?pincode=110043"))).toEqual(["standard", "same_day"])
      expect(await deliveryOf(cart.id, "?pincode=700001")).toMatchObject({
        deliverable: false,
        options: [],
      })
      for (const wrong of ["?pincode=12", "?pincode=999999", "?total=1"]) {
        expect((await send(`GET /store/carts/${cart.id}/delivery${wrong}`)).status).toBe(400)
      }
      expect((await send("GET /store/carts/cart_unknown/delivery")).status).toBe(404)

      // With an address, the address decides
      const kolkata = await newCart(1, { postal_code: "700001", city: "Kolkata" })
      expect(await deliveryOf(kolkata.id, "?pincode=110043")).toMatchObject({
        pincode: "700001",
        deliverable: false,
      })
      expect((await choose(kolkata.id, await idOf("standard"))).status).toBe(400)
    })

    it("an order keeps the fee, with its GST", async () => {
      const cart = await newCart(1, MUMBAI)
      await choose(cart.id, await idOf("standard"))
      const pay = await send("POST /store/payment-collections", {}, { cart_id: cart.id })
      await send(
        `POST /store/payment-collections/${pay.data.payment_collection.id}/payment-sessions`,
        {},
        { provider_id: "pp_system_default" },
      )
      const bought = await send(`POST /store/carts/${cart.id}/complete`)
      expect(bought.data.type).toBe("order")
      const [row] = await sql<{ amount: string; code: string; rate: string }>(
        `select m.amount::text, t.code, t.rate::text from order_shipping s
         join order_shipping_method m on m.id = s.shipping_method_id
         join order_shipping_method_tax_line t on t.shipping_method_id = m.id where s.order_id = ?`,
        [bought.data.order.id],
      )
      expect([Number(row?.amount), row?.code, Number(row?.rate)]).toEqual([79, "IGST", 3])
    })
  },
})
