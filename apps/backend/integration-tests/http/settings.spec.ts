/// <reference types="jest" />
/** Shop settings and emergency switches (Task 5.1; AD-13, AD-22, GL-02; rule 13), through the real routes. */
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createCartWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../../src/lib/db"
import { SETTINGS, cachedSettings, getSetting, saveSetting } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { quiet } from "../helpers/login"
import {
  adminHeaders,
  eventually,
  refusal,
  saveProduct,
  seedShop,
  sheetProduct,
} from "../helpers/shop"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let key = ""
    let staff: { headers: { authorization: string } } & typeof quiet
    let userId = ""
    beforeEach(async () => {
      ;({ key } = await seedShop(getContainer()))
      const admin = await adminHeaders(getContainer())
      staff = { headers: admin.headers, ...quiet }
      userId = admin.userId
      // Redis is shared by the test files, the database isn't
      await getContainer().resolve(Modules.CACHING).clear({ key: "shop-settings" })
    })
    afterEach(() => jest.restoreAllMocks())

    const visitor = () => ({ headers: { "x-publishable-api-key": key }, ...quiet })
    const shown = async () => (await api.get("/store/settings", visitor())).data.settings
    const groups = async () => (await api.get("/admin/shop-settings", staff)).data.settings
    const save = (name: string, value: object, version = 0) =>
      api.post(`/admin/shop-settings/${name}`, { value, version }, staff)
    const cod = (change: object = {}) => ({ ...SETTINGS.cod.parse({}), ...change })

    it("saves a group for staff only, and records who, the old and the new value", async () => {
      const before = await groups()
      expect(before.cod).toEqual({ value: cod(), version: 0 })
      expect(before.login_codes).toBeUndefined()

      const saved = await save("cod", cod({ cod_fee_paise: 5_900 }))
      expect([saved.status, saved.data.setting.value.cod_fee_paise]).toEqual([200, 5_900])
      expect((await getSetting(getContainer(), "cod")).cod_fee_paise).toBe(5_900)

      const { changes } = (await api.get("/admin/shop-settings/history", staff)).data
      expect(changes).toHaveLength(1)
      expect(changes[0]).toMatchObject({
        name: "cod",
        previous: cod(),
        value: cod({ cod_fee_paise: 5_900 }),
        changed_by: expect.stringMatching(/^admin-\d+@example\.com$/),
      })
      expect(await sqlFrom(getContainer())("select changed_by from shop_setting_change")).toEqual([
        { changed_by: userId },
      ])

      // Saving the same again isn't a change
      expect((await save("cod", saved.data.setting.value, saved.data.setting.version)).status).toBe(
        200,
      )
      expect((await api.get("/admin/shop-settings/history", staff)).data.changes).toHaveLength(1)

      for (const path of ["/admin/shop-settings", "/admin/shop-settings/history"]) {
        expect((await api.get(path, quiet)).status).toBe(401)
      }
      expect(
        (await api.post("/admin/shop-settings/cod", { value: cod(), version: 1 }, quiet)).status,
      ).toBe(401)
      expect(
        await refusal(
          sqlFrom(getContainer())("update shop_setting_change set previous = 'null'::jsonb"),
        ),
      ).toContain("can not be changed or deleted")
    })

    it("refuses wrong, unknown and missing values, and rules between two values", async () => {
      const { cod_fee_paise: _, ...incomplete } = cod()
      for (const wrong of [
        incomplete,
        cod({ cod_fee_paise: 49.5 }),
        cod({ cod_max_order_paise: 2_00_000_00 }),
        cod({ extra: 1 }),
      ]) {
        expect((await save("cod", wrong)).status).toBe(400)
      }
      const late = await save("cod", cod({ cod_confirm_call_after_hours: 24 }))
      expect([late.status, late.data.message]).toEqual([
        400,
        "The confirmation call must come before the automatic cancellation.",
      ])
      const returns = SETTINGS.returns.parse({})
      expect(
        (await save("returns", { ...returns, packing_video_above_paise: 250_001 })).status,
      ).toBe(400)
      expect(
        (
          await save("payment", {
            ...SETTINGS.payment.parse({}),
            reservation_minutes: 30,
            unpaid_order_close_minutes: 29,
          })
        ).status,
      ).toBe(400)
      expect(
        (await save("shipping", { ...SETTINGS.shipping.parse({}), dispatch_days_min: 3 })).status,
      ).toBe(400)
      for (const name of ["login_codes", "constructor", "nothing"]) {
        expect((await save(name, {})).status).toBe(404)
      }
      expect(await sqlFrom(getContainer())("select 1 from shop_setting_change")).toEqual([])
    })

    it("never overwrites what somebody else saved in between, also at the same moment", async () => {
      const results = await runConcurrently<{ status: number }>(8, ({ index }) =>
        save("cod", cod({ cod_fee_paise: 1_000 + index })),
      )
      const statuses = results.fulfilled.map((r: { status: number }) => r.status).sort()
      expect(statuses).toEqual([200, ...Array(7).fill(400)])
      expect((await save("cod", cod(), 0)).data.message).toContain("Somebody else changed")
    })

    it("shows a change to visitors at once, although answers come from the cache", async () => {
      const cache = getContainer().resolve(Modules.CACHING)
      expect((await shown()).cod.fee_paise).toBe(4_900)
      expect(await cache.get({ key: "shop-settings" })).toMatchObject({
        cod: { cod_fee_paise: 4_900 },
      })
      // Proof that the answer comes from Redis: without a database entry, only the cache can know this
      const marked = await cachedSettings(getContainer())
      await cache.set({
        key: "shop-settings",
        data: { ...marked, storefront: { announcement_bar: "from the cache" } },
        ttl: 60,
      })
      expect((await shown()).announcement_bar).toBe("from the cache")

      await save("cod", cod({ cod_fee_paise: 6_900 }))
      const now = await shown()
      expect([now.cod.fee_paise, now.announcement_bar]).toEqual([
        6_900,
        "Free shipping above ₹999 · COD available",
      ])
    })

    it("doesn't keep an old value when a change happens while the cache is being filled", async () => {
      const cache = getContainer().resolve(Modules.CACHING)
      const set = cache.set.bind(cache)
      // Saved after the reader read the database and before it stored its copy
      jest.spyOn(cache, "set").mockImplementationOnce(async (input) => {
        await saveSetting(getContainer(), "cod", cod({ cod_fee_paise: 100 }) as never, "test")
        await set(input)
      })
      expect((await cachedSettings(getContainer())).cod.cod_fee_paise).toBe(100)
      expect((await cachedSettings(getContainer())).cod.cod_fee_paise).toBe(100)
    })

    it("works without Redis", async () => {
      const cache = getContainer().resolve(Modules.CACHING)
      for (const method of ["get", "set", "clear"] as const) {
        jest.spyOn(cache, method).mockRejectedValue(new Error("Redis is down"))
      }
      await save("cod", cod({ cod_fee_paise: 200 }))
      expect((await shown()).cod.fee_paise).toBe(200)
    })

    it("shows only what customers may know, and no copy is kept on the way", async () => {
      await save("cod", cod({ cod_blocked_pincodes: ["110001"] }))
      await save("shipping", { ...SETTINGS.shipping.parse({}), same_day_pincodes: ["110043"] })
      const answer = await api.get("/store/settings", visitor())
      expect(answer.headers["cache-control"]).toBe("no-store")
      expect(answer.data).toEqual({
        settings: {
          announcement_bar: "Free shipping above ₹999 · COD available",
          checkout: { paused: false, message: null },
          shipping: {
            free_shipping_threshold_paise: 99_900,
            standard_shipping_fee_paise: 7_900,
            standard_days_min: 3,
            standard_days_max: 7,
            same_day_offered: true,
            same_day_fee_paise: 14_900,
            same_day_cutoff_ist: "13:00",
          },
          online_payment: {
            enabled: true,
            hidden_methods: [],
            saving: { type: "flat", value_paise: 5_000 },
          },
          cod: { enabled: true, max_order_paise: 500_000, fee_paise: 4_900 },
          returns: { window_days: 7, damage_report_hours: 48, reverse_pickup_fee_paise: 9_900 },
        },
      })
    })

    it("AD-22: the switches stop payments on the server, not only on the page", async () => {
      const { result: cart } = await createCartWorkflow(getContainer()).run({
        input: { currency_code: "inr" },
      })
      const pay = () => api.post("/store/payment-collections", { cart_id: cart.id }, visitor())
      const switches = SETTINGS.switches.parse({})

      const paused = { ...switches, checkout_paused: true, checkout_paused_message: "Back at 5 pm" }
      const first = await save("switches", paused)
      const closed = await pay()
      expect([closed.status, closed.data]).toEqual([
        503,
        { type: "checkout_paused", message: "Back at 5 pm" },
      ])
      expect((await shown()).checkout).toEqual({ paused: true, message: "Back at 5 pm" })

      const second = await save(
        "switches",
        { ...switches, online_payment_enabled: false },
        first.data.setting.version,
      )
      expect([(await pay()).status, (await pay()).data.type]).toEqual([503, "online_payment_off"])
      const sessions = "/store/payment-collections/:id/payment-sessions"

      await save("switches", switches, second.data.setting.version)
      const open = await pay()
      expect(open.status).toBe(200)
      // The second step of paying has the same check
      const session = sessions.replace(":id", open.data.payment_collection.id)
      const { version } = (await groups()).switches
      await save("switches", paused, version)
      expect((await api.post(session, { provider_id: "pp_x" }, visitor())).status).toBe(503)
    })

    it("lets the catalogue follow its settings: stock buffer, New arrivals and 'Only N left'", async () => {
      const id = await saveProduct(
        getContainer(),
        sheetProduct("SJ-NS-7001", { sizes: [{ size: "Free size", stock: 5 }] }),
      )
      const sql = sqlFrom(getContainer())
      await sql("update jewellery_product_details set is_bestseller = true where product_id = ?", [
        id,
      ])
      await save("catalogue", {
        ...SETTINGS.catalogue.parse({}),
        bestseller_buffer_default: 2,
        low_stock_threshold: 5,
        new_for_days: 10,
      })
      await eventually(async () => {
        expect(
          await sql("select stock_buffer from catalogue_product where product_id = ?", [id]),
        ).toEqual([{ stock_buffer: 2 }])
        // The product can be refreshed for another reason first, so this may come later
        expect(await sql("select rule from shop_collection where handle = 'new-arrivals'")).toEqual(
          [{ rule: { new_within_days: 10 } }],
        )
      })
      const { data } = await api.get("/store/catalog/products", visitor())
      expect(data.products[0].stock).toEqual({
        status: "low_stock",
        left: 3,
        label: "Only 3 left online",
      })
    })
  },
})
