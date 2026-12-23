/// <reference types="jest" />
/** Addresses and pincodes (Task 4.4; PRD CO-03, CO-04, PD-09; docs/adr/0016). */
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { LEAST_PINCODES, importPincodes, loadSampleIfEmpty } from "../../src/pincodes/import"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const HEADER = "officename,pincode,officetype,delivery,district,statename"

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, logIn, address, shop } = shopVisitors(api, getContainer)

    let folder = ""
    beforeAll(async () => {
      folder = await mkdtemp(path.join(tmpdir(), "pincodes-"))
    })
    afterAll(() => rm(folder, { recursive: true }))
    async function load(lines: string[], sample = true) {
      const file = path.join(folder, "list.csv")
      await writeFile(file, [HEADER, ...lines].join("\n"))
      return importPincodes(getContainer(), file, { sample })
    }
    const officeCount = async () =>
      (await sql<{ n: number }>("select count(*)::int as n from pincode_office"))[0]?.n

    describe("GET /store/pincode/:pin", () => {
      it("gives city, district, state and GST code, and doesn't guess about COD", async () => {
        const { status, data, headers } = (await send("GET /store/pincode/110043")) as any
        expect(status).toBe(200)
        expect(data.pincode).toEqual({
          pincode: "110043",
          city: "New Delhi",
          district: "South West",
          state: "Delhi",
          state_gst_code: "07",
          deliverable: true,
          cod_allowed: null,
          same_day_eligible: false,
        })
        // Delivery dates change during the day (Task 5.3)
        expect(headers["cache-control"]).toBe("no-store")
        const noida = await send("GET /store/pincode/201301")
        expect(noida.data.pincode).toMatchObject({
          city: "Gautam Buddha Nagar",
          state: "Uttar Pradesh",
          state_gst_code: "09",
        })
      })

      it("says in plain words when a pincode is wrong or doesn't exist", async () => {
        const unknown = await send("GET /store/pincode/999999")
        expect([unknown.status, unknown.data.message]).toEqual([
          404,
          "We can't find the pincode 999999. Please check it.",
        ])
        const wrong = await send("GET /store/pincode/1100")
        expect([wrong.status, wrong.data.message]).toEqual([
          400,
          "Please enter a 6-digit pincode, for example 110043.",
        ])
      })

      it("picks the state, then the district, with the most delivering offices", async () => {
        await load([
          "A,110099,PO,Delivery,Zeta,HARYANA",
          "B,110099,PO,Delivery,Alpha,HARYANA",
          "C,110099,PO,Delivery,Alpha,HARYANA",
          "D,110099,PO,Non Delivery,Delta,PUNJAB",
          "E,110099,PO,Non Delivery,Delta,PUNJAB",
          "F,110099,PO,Non Delivery,Delta,PUNJAB",
          "G,110099,PO,Delivery,Delta,PUNJAB",
          "H,110099,PO,Delivery,Delta,PUNJAB",
        ])
        const { data } = await send("GET /store/pincode/110099")
        expect(data.pincode).toMatchObject({ state: "Haryana", district: "Alpha", city: "Alpha" })
      })
    })

    describe("the import", () => {
      it("replaces the whole list, and running it again gives the same", async () => {
        const lines = Array.from(
          { length: LEAST_PINCODES },
          (_, i) => `Office ${i},${500000 + i},PO,Delivery,Test,TELANGANA`,
        )
        for (let run = 0; run < 2; run++) {
          expect(await load(lines, false)).toEqual({
            offices: LEAST_PINCODES,
            pincodes: LEAST_PINCODES,
            skipped: 0,
            states: 1,
          })
          expect(await officeCount()).toBe(LEAST_PINCODES)
        }
        expect((await send("GET /store/pincode/110043")).status).toBe(404)
        const imports = await sql<{ is_sample: boolean; file_sha256: string }>(
          "select is_sample, file_sha256 from pincode_import order by created_at",
        )
        expect(imports.map((row) => row.is_sample)).toEqual([true, false, false])
        expect(imports[2]?.file_sha256).toBe(imports[1]?.file_sha256)
        // A full list stays when the seed runs again
        expect(await loadSampleIfEmpty(getContainer())).toBe(false)
      })

      it("refuses a cut-off file, unknown states and too many bad rows, and keeps the old list", async () => {
        const good = "A,110001,PO,Delivery,New Delhi,DELHI"
        await expect(load([good], false)).rejects.toThrow(/only 1 pincodes/)
        await expect(load(["A,110001,PO,Delivery,New Delhi,Atlantis"])).rejects.toThrow(/Atlantis/)
        await expect(load([good, "B,1,PO,Delivery,X,DELHI"])).rejects.toThrow(/too many/)
        expect(await officeCount()).toBe(10)
      })

      it("never loads the sample in the real shop", async () => {
        const before = process.env.APP_ENV
        try {
          await sql("delete from pincode_office")
          for (const place of ["staging", "production"]) {
            process.env.APP_ENV = place
            await expect(load(["A,110001,PO,Delivery,X,DELHI"])).rejects.toThrow(/only for dev/)
            expect(await loadSampleIfEmpty(getContainer())).toBe(false)
          }
        } finally {
          if (before === undefined) delete process.env.APP_ENV
          else process.env.APP_ENV = before
        }
        // Without a list: our mistake, not a wrong pincode
        expect((await send("GET /store/pincode/110043")).status).toBe(500)
      })
    })

    describe("saved addresses", () => {
      const SAVED = "/store/customers/me/addresses"
      const list = async (headers: Record<string, string>) =>
        (await send(`GET ${SAVED}`, headers)).data.addresses as Record<string, any>[]

      it("take state, country and an empty city from the pincode, whatever was sent", async () => {
        const me = await logIn()
        const { status } = await send(`POST ${SAVED}`, me.headers, {
          ...address("098123 45610"),
          city: "",
          province: "Kerala",
          metadata: { landmark: "Opposite the park", state_gst_code: "32" },
        })
        expect(status).toBe(200)
        expect((await list(me.headers))[0]).toMatchObject({
          phone: "+919812345610",
          city: "New Delhi",
          province: "Delhi",
          country_code: "in",
          metadata: { landmark: "Opposite the park", state_gst_code: "07" },
        })
      })

      it("refuse mistakes with a sentence per field, on every spelling of the route", async () => {
        const me = await logIn()
        const bad = { ...address("12345"), postal_code: "999998", address_1: "" }
        for (const url of [SAVED, `${SAVED}/`, "/store/customers/me/ADDRESSES"]) {
          const { status, data } = await send(`POST ${url}`, me.headers, bad)
          expect([url, status]).toEqual([url, 400])
          expect(data.fields).toEqual({
            phone: expect.stringContaining("10-digit"),
            address_1: "Please enter your house or flat number.",
          })
          expect(data.message).toBe(Object.values(data.fields).join(" "))
        }
        const { data } = await send(`POST ${SAVED}`, me.headers, {
          ...address(),
          postal_code: "999998",
        })
        expect(data.fields).toEqual({
          postal_code: "We can't find the pincode 999998. Please check it.",
        })
        expect(await list(me.headers)).toEqual([])
      })

      it("change as a whole: a new pincode brings the new state, an empty landmark goes away", async () => {
        const me = await logIn()
        await send(`POST ${SAVED}`, me.headers, { ...address(), metadata: { landmark: "Park" } })
        const [saved] = await list(me.headers)
        const url = `POST ${SAVED}/${saved?.id}`
        // A pincode alone would leave the old city and state behind
        expect((await send(url, me.headers, { postal_code: "400001" })).status).toBe(400)
        expect((await send(url, me.headers, { province: "Goa" })).status).toBe(400)
        expect((await send(url, me.headers, {})).status).toBe(400)
        const moved = { ...address(), postal_code: "400001", city: "" }
        expect((await send(url, me.headers, moved)).status).toBe(200)
        const [now] = await list(me.headers)
        expect(now).toMatchObject({
          id: saved?.id,
          postal_code: "400001",
          city: "Mumbai",
          province: "Maharashtra",
        })
        expect(now?.metadata.state_gst_code).toBe("27")
        expect(now?.metadata.landmark ?? "").toBe("")
      })

      it("have at most one default, also when two are set at the same moment", async () => {
        const me = await logIn()
        for (let i = 0; i < 3; i++) {
          await send(`POST ${SAVED}`, me.headers, { ...address(), is_default_shipping: true })
        }
        const defaults = async () => (await list(me.headers)).filter((a) => a.is_default_shipping)
        expect(await defaults()).toHaveLength(1)
        const [first, second] = await list(me.headers)
        const mark = (one?: Record<string, any>) =>
          send(`POST ${SAVED}/${one?.id}`, me.headers, { is_default_shipping: true })
        expect((await mark(first)).status).toBe(200)
        expect((await defaults()).map((a) => a.id)).toEqual([first?.id])
        await Promise.all([mark(first), mark(second), mark(first), mark(second)])
        expect(await defaults()).toHaveLength(1)
      })
    })

    describe("addresses of a cart", () => {
      const newCart = (body: object) =>
        send("POST /store/carts", {}, { region_id: shop().regionId, ...body })

      it("are checked and completed when the cart is made and when it is changed", async () => {
        const made = await newCart({ shipping_address: { ...address(), province: "Goa" } })
        expect(made.status).toBe(200)
        expect(made.data.cart.shipping_address).toMatchObject({ province: "Delhi", address_1: "1" })
        const url = `POST /store/carts/${made.data.cart.id}`
        for (const name of ["shipping_address", "billing_address"]) {
          const bad = { [name]: { ...address(), postal_code: "999998" } }
          expect((await newCart(bad)).status).toBe(400)
          expect((await send(url, {}, bad)).status).toBe(400)
          expect((await send(`${url}/`, {}, bad)).status).toBe(400)
          const good = { [name]: { ...address(), postal_code: "560001", city: "" } }
          const changed = await send(`${url}?fields=*${name}`, {}, good)
          expect(changed.data.cart[name]).toMatchObject({
            city: "Bengaluru Urban",
            province: "Karnataka",
            metadata: { state_gst_code: "29" },
          })
        }
        // Only a part of the cart's own address
        const now = await send(url.replace("POST", "GET"))
        const id = now.data.cart.shipping_address.id
        const part = await send(url, {}, { shipping_address: { id, city: "Goa" } })
        expect(part.status).toBe(400)
      })
    })

    it("an order keeps its own copy of the address (PRD §18)", async () => {
      const me = await logIn()
      const home = { ...address(), metadata: { landmark: "Blue gate" } }
      await send("POST /store/customers/me/addresses", me.headers, home)
      const {
        data: { addresses },
      } = await send("GET /store/customers/me/addresses", me.headers)
      const saved = addresses[0]
      const { data } = await send("POST /store/carts", me.headers, {
        region_id: shop().regionId,
        email: me.email,
        items: [{ variant_id: shop().variantId, quantity: 1 }],
        shipping_address: home,
        billing_address: home,
      })
      const cart = data.cart.id
      await send(`POST /store/carts/${cart}/shipping-methods`, me.headers, {
        option_id: shop().optionId,
      })
      const pay = await send("POST /store/payment-collections", me.headers, { cart_id: cart })
      await send(
        `POST /store/payment-collections/${pay.data.payment_collection.id}/payment-sessions`,
        me.headers,
        { provider_id: "pp_system_default" },
      )
      const bought = await send(`POST /store/carts/${cart}/complete`, me.headers)
      expect(bought.data.type).toBe("order")
      const orderAddress = async () => {
        const { data: found } = await send(
          `GET /store/orders/${bought.data.order.id}?fields=*shipping_address,*billing_address`,
          me.headers,
        )
        return [found.order.shipping_address, found.order.billing_address]
      }
      const before = await orderAddress()
      expect(before[0]).toMatchObject({
        address_1: "1",
        address_2: "Test Road",
        postal_code: "110043",
        province: "Delhi",
        phone: `+91${home.phone}`,
      })
      const [row] = await sql<{ metadata: object }>(
        `select a.metadata from order_address a join "order" o on o.shipping_address_id = a.id where o.id = ?`,
        [bought.data.order.id],
      )
      expect(row?.metadata).toMatchObject({ landmark: "Blue gate", state_gst_code: "07" })

      const url = `/store/customers/me/addresses/${saved.id}`
      const moved = { ...address(), address_1: "99", postal_code: "400001" }
      expect((await send(`POST ${url}`, me.headers, moved)).status).toBe(200)
      expect(await orderAddress()).toEqual(before)
      expect((await send(`DELETE ${url}`, me.headers)).status).toBe(200)
      expect(await orderAddress()).toEqual(before)
    })
  },
})
