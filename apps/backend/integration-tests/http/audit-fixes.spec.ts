/// <reference types="jest" />
/** Faults of the audit of Phases 1 to 5 that are corrected (docs/reviews/phase-1-5-audit.md, findings 4, 5 and 7). */
import { logger as medusaLogger } from "@medusajs/framework/logger"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { sqlFrom } from "../../src/lib/db"
import nightlyCatalogueCheck from "../../src/jobs/nightly-catalogue-check"
import {
  adminHeaders,
  createSale,
  saveProduct,
  seedShop,
  sheetProduct,
  variantIds,
} from "../helpers/shop"
import { newEmail } from "../helpers/login"

jest.setTimeout(180 * 1000)

const quiet = { validateStatus: () => true }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const sql = <T = Record<string, unknown>>(text: string, values: (string | undefined)[] = []) =>
      sqlFrom(getContainer())<T>(
        text,
        values.map((value) => value ?? null),
      )

    describe("finding 4: a price below ₹1", () => {
      async function shop() {
        const container = getContainer()
        const { key } = await seedShop(container)
        const { headers } = await adminHeaders(container)
        const id = await saveProduct(container, sheetProduct("SJ-NS-0001"))
        const [variant] = (await variantIds(container, id)) as [string]
        const admin = { headers, ...quiet }
        const post = (url: string, body: object) => api.post(url, body, admin)
        return { container, key, id, variant, post }
      }
      const inr = (amount: number) => [{ amount, currency_code: "inr" }]
      const allPrices = () =>
        sql<{ amount: string }>(
          "select amount::text from price where deleted_at is null order by price.amount",
        ).then((rows) => rows.map((row) => Number(row.amount)))

      it.each([0, -5, 0.99])(
        "₹%d is refused on every way in and changes nothing",
        async (amount) => {
          const { id, variant, post } = await shop()
          const other = await post("/admin/products", {
            title: "Other piece",
            options: [{ title: "Size", values: ["One", "Two"] }],
            variants: [{ title: "One", options: { Size: "One" }, prices: inr(499) }],
          })
          expect(other.status).toBe(200)
          const before = await allPrices()
          const sale = {
            title: "Free",
            description: "Free",
            status: "active",
            type: "sale",
            prices: [{ variant_id: variant, ...inr(amount)[0] }],
          }
          const product = (title: string) => ({
            title,
            options: [{ title: "Size", values: ["One"] }],
            variants: [{ title: "One", options: { Size: "One" }, prices: inr(amount) }],
          })
          const more = { title: "Two", options: { Size: "Two" }, prices: inr(amount) }
          const change = { id: variant, prices: inr(amount) }
          const ways: [string, object][] = [
            [`/admin/products/${id}/variants/${variant}`, { prices: inr(amount) }],
            [`/admin/products/${id}/variants/batch`, { update: [change] }],
            [`/admin/products/${id}`, { variants: [change] }],
            ["/admin/products/batch", { update: [{ id, variants: [change] }] }],
            ["/admin/products", product("New piece")],
            ["/admin/products/batch", { create: [product("Another piece")] }],
            [`/admin/products/${other.data.product.id}/variants`, more],
            ["/admin/price-lists", sale],
          ]
          for (const [url, body] of ways) {
            const { status, data } = await post(url, body)
            expect([url, status, data.message]).toEqual([
              url,
              400,
              expect.stringMatching(/is too low|is not a price/),
            ])
            expect(await allPrices()).toEqual(before)
          }
          const left = await sql(
            "select id from product where title in ('New piece', 'Another piece')",
          )
          expect(left).toEqual([])
        },
      )

      it("₹1 is a price, and new pieces and sizes with a normal price are still possible", async () => {
        const { id, variant, post } = await shop()
        const url = `/admin/products/${id}/variants/${variant}`
        expect((await post(url, { prices: inr(1) })).status).toBe(200)
        const created = await post("/admin/products", {
          title: "New piece",
          options: [{ title: "Size", values: ["One", "Two"] }],
          variants: [{ title: "One", options: { Size: "One" }, prices: inr(499) }],
        })
        expect([created.status, created.data.message]).toEqual([200, undefined])
        const second = { title: "Two", options: { Size: "Two" }, prices: inr(599.5) }
        const added = await post(`/admin/products/${created.data.product.id}/variants`, second)
        expect([added.status, added.data.message]).toEqual([200, undefined])
      })

      it("a sale can't be changed to ₹0 or opened again with it, and the nightly check reports it", async () => {
        const { container, variant, post } = await shop()
        const list = await createSale(container, [{ variant_id: variant, amount: 900 }])
        const [price] = await sql<{ id: string }>("select id from price where price_list_id = ?", [
          list,
        ])
        const update = [{ id: price?.id, variant_id: variant, amount: 0, currency_code: "inr" }]
        expect((await post(`/admin/price-lists/${list}/prices/batch`, { update })).status).toBe(400)

        // Someone goes around every check
        await sql(
          `update price set amount = 0, raw_amount = '{"value": "0", "precision": 20}' where id = ?`,
          [price?.id],
        )
        const open = { ends_at: new Date(Date.now() + 3_600_000).toISOString() }
        const reopened = await post(`/admin/price-lists/${list}`, open)
        expect([reopened.status, reopened.data.message]).toEqual([
          400,
          "Sale price: ₹0 is too low, the lowest price is ₹1",
        ])
        const log = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        await nightlyCatalogueCheck(container)
        expect(log).toHaveBeenCalledWith(
          expect.stringContaining("1 price(s) that nobody can pay. SJ-NS-0001: ₹0 is too low"),
        )
        log.mockRestore()
      })
    })

    it("finding 5: an error of the database doesn't bring a customer into the log", async () => {
      const container = getContainer()
      const { key } = await seedShop(container)
      const shopper = { headers: { "x-publishable-api-key": key }, ...quiet }
      const [region] = await sql<{ id: string }>("select id from region limit 1")
      const cart = await api.post("/store/carts", { region_id: region?.id }, shopper)
      expect(cart.status).toBe(200)

      // Two rules only for this test: the database refuses the row, and its error has the customer in it
      const email = newEmail()
      const rules = { cart_address: "first_name <> 'Zubeida'", cart: `email <> '${email}'` }
      for (const [table, rule] of Object.entries(rules)) {
        await sql(`alter table ${table} add constraint only_for_this_test check (${rule})`)
        // What really leaves for the log, behind our filter
        const levels = ["error", "warn", "info", "http", "debug", "log"] as const
        const spies = levels.map((level) => jest.spyOn(medusaLogger, level))
        const { status, data } = await api.post(
          `/store/carts/${cart.data.cart.id}`,
          {
            email,
            shipping_address: {
              first_name: "Zubeida",
              last_name: "Testperson",
              address_1: "Flat 77, Imaginary Lane",
              address_2: "Test Colony",
              postal_code: "110043",
              city: "New Delhi",
              country_code: "in",
              phone: "9812345670",
            },
          },
          shopper,
        )
        const printed = spies
          .flatMap((spy) => spy.mock.calls as unknown[][])
          .flat()
          .map((x) => {
            const { message, stack } = (x ?? {}) as { message?: string; stack?: string }
            return message ? `${message}\n${stack}` : String(x)
          })
          .join("\n")
        const errors = spies[0]?.mock.calls.length
        spies.forEach((spy) => spy.mockRestore())
        await sql(`alter table ${table} drop constraint only_for_this_test`)
        expect([table, status, data]).toEqual([
          table,
          500,
          { code: "unknown_error", type: "unknown_error", message: "An unknown error occurred." },
        ])
        expect(errors).toBeGreaterThan(0)
        expect(printed).toContain("of the database (")
        expect(printed).not.toContain(email)
        expect(printed).not.toMatch(/Zubeida|Testperson|Imaginary|Test Colony|9812345670/)
      }
    })

    describe("finding 7: registering as staff", () => {
      const password = "supersecret"
      const register = (body: object) =>
        api.post("/auth/user/emailpass/register", body, quiet) as Promise<{
          status: number
          data: { token?: string }
        }>

      it("needs an open invitation for that address", async () => {
        const users = getContainer().resolve(Modules.USER)
        const [open, expired, withdrawn] = [newEmail(), newEmail(), newEmail()]
        const invites = await users.createInvites([
          { email: open },
          { email: expired },
          { email: withdrawn },
        ])
        const idOf = (email: string) => invites.find((invite) => invite.email === email)?.id
        await sql("update invite set expires_at = now() - interval '1 minute' where id = ?", [
          idOf(expired),
        ])
        await users.deleteInvites([idOf(withdrawn) as string])
        for (const body of [
          { email: newEmail(), password },
          { email: expired, password },
          { email: withdrawn, password },
          { email: [open], password },
          { password },
        ]) {
          const { status, data } = await register(body)
          expect([status, data.token]).toEqual([401, undefined])
        }
        const known = "select id from provider_identity where provider = 'emailpass'"
        expect(await sql(known)).toEqual([])
      })

      it("an invited person can register, accept and log in, once", async () => {
        const container = getContainer()
        const { headers } = await adminHeaders(container)
        const email = newEmail()
        const invited = await api.post("/admin/invites", { email }, { headers, ...quiet })
        expect(invited.status).toBe(200)
        const { status, data } = await register({ email, password })
        expect(status).toBe(200)
        const accepted = await api.post(
          `/admin/invites/accept?token=${invited.data.invite.token}`,
          { email, first_name: "Test", last_name: "Staff" },
          { headers: { authorization: `Bearer ${data.token}` }, ...quiet },
        )
        expect([accepted.status, accepted.data.user?.email]).toEqual([200, email])
        const login = await api.post("/auth/user/emailpass", { email, password }, quiet)
        expect([login.status, typeof login.data.token]).toEqual([200, "string"])
        expect((await register({ email, password })).status).toBe(401)
      })
    })
  },
})
