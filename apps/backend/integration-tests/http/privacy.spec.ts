/// <reference types="jest" />
/** Consent, preferences, copy of the data and "Delete my account and data" (Task 4.5; AC-04, AC-05, T25; ADR 0017). */
import { randomInt } from "node:crypto"
import { Modules } from "@medusajs/framework/utils"
import {
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
  updateOrderWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { accountOf, addContact } from "../../src/auth/account"
import { openSession } from "../../src/auth/session"
import dailyRetention from "../../src/jobs/daily-retention"
import { addCodBlock } from "../../src/checkout/cod-blocks"
import { noteOrderSignals, recordRefusal } from "../../src/checkout/signals"
import { saveTaxIdentity } from "../../src/checkout/tax-identity"
import { startPayment } from "../../src/checkout/start-payment"
import { computeCheckoutTotals } from "../../src/checkout/totals"
import { sqlFrom } from "../../src/lib/db"
import { requireEnv } from "../../src/lib/env"
import { letterId } from "../../src/lib/letter-id"
import { seal } from "../../src/lib/seal"
import { queueMessage } from "../../src/messaging/queue"
import { privacyOf } from "../../src/privacy/consent"
import { eraseCustomer } from "../../src/privacy/erase"
import { CURRENT_NOTICE } from "../../src/privacy/notice"
import { LINK_DAYS, marketingToken } from "../../src/privacy/marketing-link"
import { runRetention } from "../../src/privacy/retention"
import { saveSetting, SETTINGS } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { codeFor, newEmail, newPhone } from "../helpers/login"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { buy, deliver, fullCart, moveTo, type Buyer } from "../helpers/orders"
import { eventually } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const MAILPIT = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025/api/v1"
const agree = { notice_version: CURRENT_NOTICE }
const PREFERENCES = "/store/customers/me/preferences"
const DELETE = "/store/customers/me/delete-request"

/** Subjects of the emails somebody got, without the ones that every order brings */
async function subjects(email: string): Promise<string[]> {
  const found = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`)
  const { messages } = (await found.json()) as { messages: { Subject: string }[] }
  return messages.map(({ Subject }) => Subject).filter((one) => !/^Your order SJ/.test(one))
}
const deletedMail = "Your Shiva Jewel account is deleted"

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, logIn, address, shop, alerts } = shopVisitors(api, getContainer)
    type Me = Awaited<ReturnType<typeof logIn>>

    const history = (customerId: string) =>
      sql<{ purpose: string; action: string; source: string; ip_hash: string | null }>(
        `select purpose, action, source, ip_hash from consent_record where customer_id = ? order by position`,
        [customerId],
      )
    const requestOf = async (customerId: string) => {
      const rows = await sql<{ id: string; status: string; sealed_contact: string | null }>(
        "select * from erasure_request where customer_id = ? order by created_at desc",
        [customerId],
      )
      return rows[0]
    }
    const audit = async (customerId: string) =>
      (
        await sql<{ event: string }>(
          "select event from privacy_event where customer_id = ? order by position",
          [customerId],
        )
      ).map(({ event }) => event)
    const ended = (customerId: string, status: string) =>
      eventually(async () => expect((await requestOf(customerId))?.status).toBe(status), {
        timeoutMs: 20_000,
      })

    async function askCode(headers: Headers): Promise<string> {
      const { status, data } = await send(`POST ${DELETE}/code`, headers, {
        turnstile_token: "person",
      })
      expect(status).toBe(200)
      return data.request_id
    }
    async function askDeletion(me: Me) {
      const request_id = await askCode(me.headers)
      const code = await codeFor({ email: me.email })
      return send(`POST ${DELETE}`, me.headers, { request_id, code })
    }

    /** A request as the route makes it, but not in the queue, so a test decides when it runs. */
    async function quietRequest(me: { id: string; email: string }): Promise<string> {
      const id = letterId("erase")
      await privacyOf(getContainer()).addErasure({
        id,
        customer_id: me.id,
        sealed_contact: seal(
          { channel: "email", to: me.email },
          id,
          requireEnv(process.env, "COOKIE_SECRET"),
        ),
      })
      return id
    }

    describe("message preferences", () => {
      it("starts with no, and lets the customer agree and withdraw with one click each (AC-04)", async () => {
        const me = await logIn()
        const first = await send(`GET ${PREFERENCES}`, me.headers)
        expect(first.data).toEqual({
          notice_version: CURRENT_NOTICE,
          preferences: {
            marketing_email: { allowed: false, changed_at: null },
            marketing_whatsapp: { allowed: false, changed_at: null },
          },
        })
        const put = (body: object) => send(`PUT ${PREFERENCES}`, me.headers, body)
        const on = await put({ marketing_email: true, marketing_whatsapp: true, ...agree })
        expect(on.data.preferences.marketing_email.allowed).toBe(true)
        // The same click twice adds nothing
        await put({ marketing_email: true, ...agree })
        const off = await put({ marketing_email: false })
        expect(off.status).toBe(200)
        expect(off.data.preferences.marketing_email.allowed).toBe(false)
        expect(off.data.preferences.marketing_whatsapp.allowed).toBe(true)
        await put({ marketing_email: true, source: "signup_form", ...agree })
        const rows = await history(me.id)
        expect(rows.map(({ purpose, action, source }) => `${purpose} ${action} ${source}`)).toEqual(
          [
            "marketing_email given account",
            "marketing_whatsapp given account",
            "marketing_email withdrawn account",
            "marketing_email given signup_form",
          ],
        )
        expect(rows[0]?.ip_hash).toMatch(/^[0-9a-f]{64}$/)
      })

      it("belongs to one customer, and is for customers only", async () => {
        const [a, b] = [await logIn(), await logIn()]
        await send(`PUT ${PREFERENCES}`, a.headers, { marketing_email: true, ...agree })
        const { data } = await send(`GET ${PREFERENCES}`, b.headers)
        expect(data.preferences.marketing_email.allowed).toBe(false)
        for (const route of [
          `GET ${PREFERENCES}`,
          "GET /store/customers/me/export",
          `GET ${DELETE}`,
        ]) {
          expect((await send(route)).status).toBe(401)
        }
        expect((await send(`PUT ${PREFERENCES}`, {}, { marketing_email: false })).status).toBe(401)
      })

      it.each([
        ["agreeing without naming the notice", { marketing_email: true }],
        ["an unknown notice", { marketing_email: true, notice_version: "2020-01-01" }],
        ["no choice", { ...agree }],
        ["something that isn't yes or no", { marketing_email: "yes", ...agree }],
        ["cookies, which belong to the browser", { analytics_cookies: true, ...agree }],
        ["another customer's id", { marketing_email: true, customer_id: "cus_1", ...agree }],
        ["a made-up source", { marketing_email: true, source: "deletion", ...agree }],
      ])("refuses %s", async (_, body) => {
        const me = await logIn()
        expect((await send(`PUT ${PREFERENCES}`, me.headers, body)).status).toBe(400)
        expect(await history(me.id)).toEqual([])
      })

      it("keeps one row when the same choice arrives many times at once, and never changes a row", async () => {
        const me = await logIn()
        await runConcurrently(8, () =>
          privacyOf(getContainer()).recordChoices(
            { customer_id: me.id },
            { marketing_email: true },
            {
              source: "account",
              notice_version: CURRENT_NOTICE,
              ip_hash: "a".repeat(64),
              user_agent_hash: "b".repeat(64),
            },
          ),
        )
        expect(await history(me.id)).toHaveLength(1)
        await expect(sql("update consent_record set action = 'withdrawn'")).rejects.toThrow(
          "can not be changed",
        )
        await expect(sql("delete from consent_record")).rejects.toThrow("can not be changed")
        await expect(
          privacyOf(getContainer()).forgetConsents([me.id], CURRENT_NOTICE),
        ).rejects.toThrow("can not be changed")
        await privacyOf(getContainer()).addEvent("retention_run", "system", null, {})
        await expect(sql("delete from privacy_event")).rejects.toThrow("can not be changed")
      })
    })

    describe("cookie choices (GL-06)", () => {
      const post = (body: object, headers: Headers = {}) =>
        send("POST /store/consent", headers, body)
      const rowsOf = (id: string) =>
        sql<{ purpose: string; action: string; customer_id: string | null }>(
          "select purpose, action, customer_id, source from consent_record where anonymous_id = ? order by position",
          [id],
        )

      it("records a visitor's yes, no and change of mind", async () => {
        expect((await send("GET /store/consent")).data).toEqual({ notice_version: CURRENT_NOTICE })
        const me = await logIn()
        const first = await post(
          { analytics_cookies: true, ads_cookies: false, ...agree },
          me.headers,
        )
        expect(first.data).toEqual({
          anonymous_id: expect.stringMatching(/^anon_[a-p]{32}$/),
          analytics_cookies: true,
          ads_cookies: false,
        })
        const { anonymous_id } = first.data
        await post({ analytics_cookies: false, ads_cookies: false, anonymous_id })
        const banner = { customer_id: null, source: "banner" }
        expect(await rowsOf(anonymous_id)).toEqual([
          { purpose: "analytics_cookies", action: "given", ...banner },
          { purpose: "ads_cookies", action: "withdrawn", ...banner },
          { purpose: "analytics_cookies", action: "withdrawn", ...banner },
        ])
        expect(
          (await post({ analytics_cookies: false, ads_cookies: false })).data.anonymous_id,
        ).not.toBe(anonymous_id)
      })

      it.each([
        ["a choice that is missing", { analytics_cookies: true, ...agree }],
        ["agreeing without the notice", { analytics_cookies: true, ads_cookies: true }],
        [
          "an id that isn't ours",
          { analytics_cookies: false, ads_cookies: false, anonymous_id: "me" },
        ],
        ["marketing", { analytics_cookies: false, ads_cookies: false, marketing_email: true }],
      ])("refuses %s", async (_, body) => {
        expect((await post(body)).status).toBe(400)
      })
    })

    describe("marketing box at checkout (CO-09)", () => {
      it("is recorded for a logged-in customer; a guest has to confirm", async () => {
        const me = await logIn()
        const buyer = { email: newEmail(), address: address() }
        const guest = await fullCart(getContainer(), shop(), buyer)
        const mine = await fullCart(getContainer(), shop(), {
          customer_id: me.id,
          email: me.email,
          address: address(),
        })
        const tick = (cartId: string, body: object, headers: Headers = {}) =>
          send(`POST /store/carts/${cartId}/consent`, headers, body)
        const both = { marketing_email: true, marketing_whatsapp: true, ...agree }
        const asGuest = await tick(guest.cartId, both)
        expect([asGuest.status, asGuest.data]).toEqual([
          200,
          { saved: [], to_confirm: ["marketing_email"], needs_login: ["marketing_whatsapp"] },
        ])
        const asMe = await tick(mine.cartId, { marketing_email: true, ...agree }, me.headers)
        expect([asMe.status, asMe.data.saved]).toEqual([200, ["marketing_email"]])
        expect(await history(me.id)).toMatchObject([{ action: "given", source: "checkout" }])
        const [row] = await sql<{ count: number }>(
          `select count(*)::int as count from consent_record r join customer c on c.id = r.customer_id
           where c.email = ? and not c.has_account`,
          [buyer.email],
        )
        expect(row?.count).toBe(0)

        expect((await tick(mine.cartId, both)).status).toBe(404)
        expect((await tick(guest.cartId, { marketing_email: false })).status).toBe(400)
        expect((await tick(guest.cartId, { marketing_email: true })).status).toBe(400)
        const { data } = await send("POST /store/carts", {}, { region_id: shop().regionId })
        const early = await tick(data.cart.id, both)
        expect([early.status, early.data.message]).toEqual([400, "Enter your email address first."])
      })
    })

    describe("offers by email without an account (CO-09)", () => {
      const answer = (token: string, marketing_email: boolean) =>
        send("POST /store/consent/email", {}, { token, marketing_email })
      const allowed = async (email: string) =>
        (
          await sql<{ action: string }>(
            `select r.action from consent_record r join customer c on c.id = r.customer_id
             where c.email = ? order by r.position`,
            [email],
          )
        ).map(({ action }) => action)
      async function tickAsGuest(email: string) {
        const cart = await fullCart(getContainer(), shop(), { email, address: address() })
        const body = { marketing_email: true, ...agree }
        expect((await send(`POST /store/carts/${cart.cartId}/consent`, {}, body)).status).toBe(200)
      }
      /** The part after the # of the link in the newest email */
      const tokenFor = (email: string) =>
        eventually(async () => {
          const query = encodeURIComponent(`to:"${email}" subject:"Please confirm"`)
          const { messages } = (await (await fetch(`${MAILPIT}/search?query=${query}`)).json()) as {
            messages: { ID: string }[]
          }
          const mail = await fetch(`${MAILPIT}/message/${messages[0]?.ID}`)
          const { Text } = (await mail.json()) as { Text: string }
          const [, token = ""] = /\/offers#([\w-]+)/.exec(Text) ?? []
          expect(token).not.toBe("")
          return token
        })

      it("counts only after a yes through the emailed link, and the same link stops it", async () => {
        const email = newEmail()
        await tickAsGuest(email)
        const token = await tokenFor(email)
        expect(await allowed(email)).toEqual([])
        expect(Buffer.from(token, "base64url").toString("latin1")).not.toContain(email)
        for (const yes of [true, true, false, false]) {
          const { status, data } = await answer(token, yes)
          expect([status, data]).toEqual([200, { marketing_email: yes }])
        }
        expect(await allowed(email)).toEqual(["given", "withdrawn"])
        expect((await answer(`${token}A`, true)).status).toBe(400)
        expect((await answer("x".repeat(60), false)).status).toBe(400)
      })

      it("can't be agreed to with an old link, but still be stopped", async () => {
        const email = newEmail()
        await tickAsGuest(email)
        const link = { email, notice_version: CURRENT_NOTICE as never }
        const day = 86_400_000
        const old = marketingToken({ ...link, made_at: Date.now() - (LINK_DAYS + 1) * day })
        expect((await answer(old, true)).status).toBe(400)
        expect((await answer(marketingToken({ ...link, made_at: Date.now() }), true)).status).toBe(
          200,
        )
        expect((await answer(old, false)).status).toBe(200)
        expect(await allowed(email)).toEqual(["given", "withdrawn"])
      })

      it("shows in the account of the same email, and is switched off there too", async () => {
        const email = newEmail()
        await tickAsGuest(email)
        await answer(await tokenFor(email), true)
        const account = await accountOf(getContainer(), { channel: "email", to: email })
        const headers = {
          authorization: `Bearer ${await openSession(getContainer(), account)}`,
        }
        const now = async () => (await send(`GET ${PREFERENCES}`, headers)).data.preferences
        expect((await now()).marketing_email.allowed).toBe(true)
        await send(`PUT ${PREFERENCES}`, headers, { marketing_email: false })
        expect((await now()).marketing_email.allowed).toBe(false)
        expect((await allowed(email)).sort()).toEqual(["given", "withdrawn", "withdrawn"])
      })

      it("sends one address at most one of these emails in 10 minutes, whoever ticks the box", async () => {
        const email = newEmail()
        for (let i = 0; i < 3; i++) await tickAsGuest(email)
        expect(
          await sql("select 1 from message_log where template = 'confirm_marketing'"),
        ).toHaveLength(1)
        const login = { email, turnstile_token: "person" }
        expect((await send("POST /store/auth/otp/request", {}, login)).status).toBe(200)
      })
    })

    /** What Medusa's own checkout left behind before ours took over: it copies the whole customer into the payment session */
    async function oldPaymentOf(customer_id: string, buyer: Buyer) {
      const { cartId } = await fullCart(getContainer(), shop(), buyer)
      await createPaymentCollectionForCartWorkflow(getContainer()).run({
        input: { cart_id: cartId },
      })
      const [link] = await sql<{ id: string }>(
        "select payment_collection_id as id from cart_payment_collection where cart_id = ?",
        [cartId],
      )
      await createPaymentSessionsWorkflow(getContainer()).run({
        input: {
          payment_collection_id: link?.id as string,
          provider_id: "pp_system_default",
          customer_id,
        },
      })
    }

    /** A customer with something in every place where personal data can be. Every value is unique. */
    async function customerWithEverything() {
      const me = await logIn()
      const secret = `Asha${randomInt(1e9)}`
      const phone = newPhone().replace("000000", String(randomInt(1e5, 1e6)))
      const home = {
        ...address(phone),
        first_name: secret,
        last_name: `${secret}son`,
        address_2: `${secret} Road`,
      }
      const withLandmark = {
        ...home,
        metadata: { landmark: `${secret} gate`, state_gst_code: "07" },
      }
      const buyer = { customer_id: me.id, email: me.email, address: withLandmark as never }
      await send("POST /store/customers/me", me.headers, { first_name: secret, last_name: "Test" })
      await send("POST /store/customers/me/addresses", me.headers, home)
      await fullCart(getContainer(), shop(), buyer)
      const bought = await buy(getContainer(), shop(), buyer)
      // The same person, before they had an account
      const asGuest = await buy(getContainer(), shop(), {
        email: me.email.toUpperCase(),
        address: withLandmark as never,
      })
      await oldPaymentOf(me.id, buyer)
      // Medusa keeps the old and new address of a changed order in its list of changes
      await updateOrderWorkflow(getContainer()).run({
        input: {
          id: bought.orderId,
          user_id: "test",
          shipping_address: { ...withLandmark, address_1: `${secret} house` },
          metadata: { note: secret },
        },
      })
      // To the phone number of the order, which is saved without +91
      await queueMessage(getContainer(), {
        event: "test",
        channel: "whatsapp",
        to: `+91${phone}`,
        template: "order_code",
        params: { code: "123456", minutes: 5 },
        orderId: bought.orderId,
        idempotencyKey: letterId("test"),
      })
      for (const marketing_email of [true, false, true]) {
        await send(`PUT ${PREFERENCES}`, me.headers, { marketing_email, ...agree })
      }
      await send(`PUT ${PREFERENCES}`, me.headers, { marketing_whatsapp: false })
      // Pay was tapped for another cart: pieces are held, with the address and the text of a gift card (Task 6.4)
      await setStock(getContainer(), shop().variantId, 20)
      const paying = await payableCart(
        getContainer(),
        shop(),
        [[shop().variantId, 1]],
        withLandmark,
        {
          customer_id: me.id,
          email: me.email,
        },
      )
      const total = await computeCheckoutTotals(getContainer(), paying, {
        paymentMethod: "online",
        ip: "192.0.2.1",
      })
      await startPayment(getContainer(), paying, {
        method: "online",
        seen: total?.version ?? "",
        ip: "192.0.2.1",
      })
      return { ...me, phone, secret, bought, asGuest }
    }

    /** Every table that holds one of these words somewhere */
    async function tablesWith(words: string[]): Promise<string[]> {
      const tables = await sql<{ name: string }>(
        "select tablename as name from pg_tables where schemaname = 'public' order by 1",
      )
      const found: string[] = []
      for (const { name } of tables) {
        const [row] = await sql<{ count: number }>(
          `select count(*)::int as count from "${name}" t where to_jsonb(t)::text ilike any(?)`,
          [words.map((word) => `%${word}%`)] as never,
        )
        if (row?.count) found.push(name)
      }
      return found
    }

    describe("T25: delete my account and data (AC-05)", () => {
      it("erases the person everywhere, keeps the order's amounts and state, and confirms", async () => {
        const me = await customerWithEverything()
        const other = await customerWithEverything()
        const words = [me.email, me.phone, me.secret]
        const before = await tablesWith(words)
        // Proves that the search finds things
        for (const table of ["customer", "customer_address", "cart", "cart_address", "order"]) {
          expect(before).toContain(table)
        }
        for (const table of ["payment_session", "account_holder", "checkout_attempt"]) {
          expect(before).toContain(table)
        }
        for (const table of ["order_address", "order_change_action", "provider_identity"]) {
          expect(before).toContain(table)
        }
        await deliver(getContainer(), me.bought.orderId)
        await deliver(getContainer(), me.asGuest.orderId)
        expect(await tablesWith(words)).toContain("fulfillment_address")
        const otherBefore = await tablesWith([other.secret])
        // What the COD rules know about them, and a PAN that was never used (Task 5.4)
        const db = sqlFrom(getContainer())
        for (const who of [me, other]) {
          const { cartId } = await fullCart(getContainer(), shop(), {
            customer_id: who.id,
            email: who.email,
            address: address(who.phone),
          })
          await saveTaxIdentity(db, cartId, { kind: "pan", pan: "ABCDE1234F" })
          // As if it had been given before buying
          await sql(
            "insert into tax_identity (id, cart_id, kind) values (gen_random_uuid()::text, ?, 'form97')",
            [who.bought.cartId],
          )
          await noteOrderSignals(db, cartId, "192.0.2.1")
          await recordRefusal(db, who.bought.orderId)
          await addCodBlock(db, who.email, "Test", "test")
        }
        const held = async () => (await stockOf(getContainer(), shop().variantId)).promised
        // One started payment each, and the two orders of the other customer that aren't sent yet
        expect(await held()).toBe(4)
        const checks = async () => {
          const [row] = await sql<Record<string, number>>(
            `select (select count(*) from tax_identity)::int as pans,
               (select count(*) from order_signal)::int as signals,
               (select count(*) from cod_refusal)::int as refusals,
               (select count(*) from cod_block)::int as blocks`,
          )
          return row
        }
        expect(await checks()).toEqual({ pans: 4, signals: 8, refusals: 2, blocks: 2 })
        const amounts = () =>
          sql(
            `select o.display_id, o.status, o.created_at, s.totals, i.quantity, l.title, l.unit_price
             from "order" o join order_summary s on s.order_id = o.id and s.version = o.version
             join order_item i on i.order_id = o.id and i.version = o.version
             join order_line_item l on l.id = i.item_id where o.id in (?, ?) order by 1`,
            [me.bought.orderId, me.asGuest.orderId],
          )
        const kept = await amounts()
        expect(kept).toHaveLength(2)
        const invoices = () => sql("select * from invoice order by number")
        const invoiced = await invoices()
        expect(invoiced).toHaveLength(4)

        const asked = await askDeletion(me)
        expect([asked.status, asked.data.status]).toEqual([202, "queued"])
        expect((await send(`GET ${PREFERENCES}`, me.headers)).status).toBe(401)
        await ended(me.id, "done")

        // Their unpaid pieces are free again
        expect(await held()).toBe(3)
        // The other customer's are left, and what belongs to an order's tax records
        expect(await checks()).toEqual({ pans: 3, signals: 4, refusals: 1, blocks: 1 })
        // Nothing at all, not even in Medusa's logs: our checkout doesn't use its workflow for orders (ADR 0028). Only the invoices stay as
        // they were, with name and address, because the law wants that (ADR 0040). They never had the email or the phone
        expect(await tablesWith(words)).toEqual(["invoice"])
        expect(await tablesWith([me.email, me.phone])).toEqual([])
        expect(await invoices()).toEqual(invoiced)
        const [endless] = await sql<{ count: number }>(
          "select count(*)::int as count from workflow_execution where retention_time is null or retention_time > 259200",
        )
        expect(endless?.count).toBe(0)
        // The masked confirmation is all that is left of the messages
        const [log] = await sql<{ count: number }>(
          "select count(*)::int as count from message_log where to_masked <> 'erased' and template <> 'account_deleted'",
        )
        // The other customer's: one of the test, and an email and a WhatsApp for each order
        expect(log?.count).toBe(5)

        expect(await amounts()).toEqual(kept)
        const addresses = await sql<Record<string, unknown>>(
          `select a.first_name, a.last_name, a.city, a.postal_code, a.province, a.country_code, a.metadata
           from "order" o join order_address a on a.id = o.shipping_address_id where o.id in (?, ?)`,
          [me.bought.orderId, me.asGuest.orderId],
        )
        expect(addresses).toHaveLength(2)
        for (const one of addresses) {
          expect(one).toMatchObject({
            first_name: "Deleted",
            last_name: "customer",
            city: null,
            postal_code: null,
            country_code: "in",
            metadata: { state_gst_code: "07" },
          })
        }

        // Only the last agreement and its withdrawal are left, without hashes
        expect(await history(me.id)).toEqual([
          { purpose: "marketing_email", action: "given", source: "account", ip_hash: null },
          { purpose: "marketing_email", action: "withdrawn", source: "deletion", ip_hash: null },
        ])
        expect(await audit(me.id)).toEqual(["deletion_requested", "deletion_done"])
        const [done] = await sql<{ details: object }>(
          "select details from privacy_event where event = 'deletion_done'",
        )
        expect(done?.details).toMatchObject({ orders: 2, carts: 6, addresses: 1 })
        expect((await requestOf(me.id))?.sealed_contact).toBeNull()
        await eventually(async () => expect(await subjects(me.email)).toContain(deletedMail))

        // Nobody else lost anything
        expect(await tablesWith([other.secret])).toEqual(otherBefore)
        expect((await send(`GET ${PREFERENCES}`, other.headers)).data.preferences).toMatchObject({
          marketing_email: { allowed: true },
        })

        // The same email starts again with an empty account
        const again = await accountOf(getContainer(), { channel: "email", to: me.email })
        expect([again.is_new, again.customer_id === me.id]).toEqual([true, false])
      })

      it("waits while an order is open, and says why", async () => {
        const me = await logIn()
        const buyer = { customer_id: me.id, email: me.email, address: address() }
        const { orderId, number } = await buy(getContainer(), shop(), buyer)
        const state = async () => (await send(`GET ${DELETE}`, me.headers)).data
        expect(await state()).toMatchObject({ possible: false, open_orders: [number] })
        const refused = await send(`POST ${DELETE}/code`, me.headers, { turnstile_token: "person" })
        expect([refused.status, refused.data.type]).toEqual([409, "open_orders"])
        expect(refused.data.message).toContain(`Your order ${number} is still open`)
        expect(await subjects(me.email)).toEqual([])
        expect(await audit(me.id)).toEqual(["deletion_refused"])

        await deliver(getContainer(), orderId)
        expect(await state()).toMatchObject({
          possible: true,
          reason: null,
          code_goes_to: expect.stringMatching(/^pr\*{3}@example\.com$/),
        })
        // A piece is on its way back
        await moveTo(getContainer(), orderId, ["return_requested"])
        expect((await state()).possible).toBe(false)
        await moveTo(getContainer(), orderId, ["return_rejected", "closed"])

        // A guest order with the same email could be anybody's. With the phone number the customer proved, it is theirs.
        const phone = newPhone()
        const guest = await buy(getContainer(), shop(), {
          email: me.email,
          address: address(phone),
        })
        expect((await state()).possible).toBe(true)
        await addContact(getContainer(), me.id, me.identity, {
          channel: "whatsapp",
          to: `+91${phone}`,
        })
        expect((await state()).open_orders).toEqual([guest.number])
        await moveTo(getContainer(), guest.orderId, ["cancelled"])
        expect((await state()).possible).toBe(true)
      })

      it("leaves the address on an open guest order with the same email until it has arrived", async () => {
        const me = await logIn()
        const phone = newPhone().replace("000000", String(randomInt(1e5, 1e6)))
        const guest = await buy(getContainer(), shop(), {
          email: me.email,
          address: address(phone),
        })
        const id = await quietRequest(me)
        await eraseCustomer(getContainer(), id)
        expect((await requestOf(me.id))?.status).toBe("done")
        // The email goes at once
        expect(await tablesWith([me.email])).toEqual([])
        const parcel = async () =>
          (
            await sql<{ phone: string | null; email: string | null }>(
              `select a.phone, o.email from "order" o join order_address a on a.id = o.shipping_address_id
               where o.id = ?`,
              [guest.orderId],
            )
          )[0]
        expect(await parcel()).toEqual({ phone, email: null })
        await dailyRetention(getContainer())
        expect(await parcel()).toEqual({ phone, email: null })

        await deliver(getContainer(), guest.orderId)
        await dailyRetention(getContainer())
        expect(await parcel()).toEqual({ phone: null, email: null })
        expect(await tablesWith([phone])).toEqual([])
        const left = await sql(
          "select 1 from erasure_request where waiting_order_ids <> '[]'::jsonb",
        )
        expect(left).toEqual([])
      })

      it("doesn't touch what belongs to whoever uses an earlier email today", async () => {
        const me = await logIn()
        const next = newEmail()
        await addContact(getContainer(), me.id, me.identity, { channel: "email", to: next })
        // Somebody else gets the earlier address and shops with it
        await accountOf(getContainer(), { channel: "email", to: me.email })
        const theirs = await buy(getContainer(), shop(), { email: me.email, address: address() })
        await deliver(getContainer(), theirs.orderId)
        await eraseCustomer(getContainer(), await quietRequest({ id: me.id, email: next }))
        expect((await requestOf(me.id))?.status).toBe("done")
        const [order] = await sql<{ email: string }>(`select email from "order" where id = ?`, [
          theirs.orderId,
        ])
        expect(order?.email).toBe(me.email)
        expect(await sql("select 1 from former_contact")).toEqual([])
      })

      it("stops before deleting anything when an order came in after the request", async () => {
        const me = await logIn()
        const id = await quietRequest(me)
        const { number } = await buy(getContainer(), shop(), {
          customer_id: me.id,
          email: me.email,
          address: address(),
        })
        await eraseCustomer(getContainer(), id)
        expect(await requestOf(me.id)).toMatchObject({ status: "blocked", sealed_contact: null })
        expect(await tablesWith([me.email])).toEqual(
          expect.arrayContaining(["customer", "order", "provider_identity"]),
        )
        expect(await audit(me.id)).toEqual(["deletion_refused"])
        await eventually(async () =>
          expect(await subjects(me.email)).toEqual(["Your Shiva Jewel account is not deleted yet"]),
        )
        const [mail] = await sql<{ status: string }>("select status from message_log")
        expect(mail?.status).toBe("sent")
        expect(number).toMatch(/^\d+$/)
      })

      it("never takes the address from an order that slips in while the data is being deleted", async () => {
        const me = await logIn()
        const id = await quietRequest(me)
        const buyer = { customer_id: me.id, email: me.email, address: address("9876501234") }
        const carts = getContainer().resolve(Modules.CART)
        const cart = await fullCart(getContainer(), shop(), buyer)
        const bought: string[] = []
        const deleteCarts = carts.deleteCarts.bind(carts)
        jest.spyOn(carts, "deleteCarts").mockImplementationOnce((async (ids: string[]) => {
          bought.push((await buy(getContainer(), shop(), buyer)).orderId)
          await deleteCarts(ids)
        }) as never)
        await expect(eraseCustomer(getContainer(), id)).rejects.toThrow("An order came in")
        expect(cart.cartId).toBeTruthy()
        const [order] = await sql<{ email: string; phone: string }>(
          `select o.email, a.phone from "order" o join order_address a on a.id = o.shipping_address_id
           where o.id = ?`,
          [bought[0] as string],
        )
        expect(order).toEqual({ email: me.email, phone: "9876501234" })
        // Once it is delivered, the rest follows
        await deliver(getContainer(), bought[0] as string)
        await eraseCustomer(getContainer(), id)
        expect((await requestOf(me.id))?.status).toBe("done")
        expect(await tablesWith([me.email, "9876501234"])).toEqual([])
      })

      it("needs its own code, sent to the customer's own address", async () => {
        const [me, thief] = [await logIn(), await logIn()]
        const confirm = (who: Me, request_id: string, code: string) =>
          send(`POST ${DELETE}`, who.headers, { request_id, code })

        const request_id = await askCode(me.headers)
        const code = await codeFor({ email: me.email })
        // Somebody else's session, a wrong code, extra fields
        expect((await confirm(thief, request_id, code)).status).toBe(400)
        const wrong = code === "111111" ? "222222" : "111111"
        expect((await confirm(me, request_id, wrong)).data.type).toBe("wrong_code")
        expect(
          (await send(`POST ${DELETE}`, me.headers, { request_id, code, customer_id: thief.id }))
            .status,
        ).toBe(400)

        // A login code is worth nothing here
        const login = await send(
          "POST /store/auth/otp/request",
          {},
          {
            email: me.email,
            turnstile_token: "person",
          },
        )
        const loginCode = await codeFor({ email: me.email }, 2)
        expect((await confirm(me, login.data.request_id, loginCode)).status).toBe(400)
        expect(await requestOf(me.id)).toBeUndefined()
        expect(await requestOf(thief.id)).toBeUndefined()
        expect(
          (await send(`POST ${DELETE}/code`, me.headers, { turnstile_token: "robot" })).status,
        ).toBe(400)
      })

      it("works for a customer who has only a WhatsApp number", async () => {
        const on = SETTINGS.login_codes.parse({ whatsapp_login: true })
        await saveSetting(getContainer(), "login_codes", on, "test")
        const phone = newPhone()
        const account = await accountOf(getContainer(), { channel: "whatsapp", to: `+91${phone}` })
        const token = await openSession(getContainer(), account)
        const headers = { authorization: `Bearer ${token}` }
        const request_id = await askCode(headers)
        const code = await codeFor({ phone })
        expect((await send(`POST ${DELETE}`, headers, { request_id, code })).status).toBe(202)
        await ended(account.customer_id, "done")
        expect(await tablesWith([phone])).toEqual([])
        const [log] = await sql<{ channel: string }>(
          "select channel from message_log where template = 'account_deleted'",
        )
        expect(log?.channel).toBe("whatsapp")
      })

      it("runs once, also when the queue delivers it five times at once", async () => {
        const me = await logIn()
        const id = await quietRequest(me)
        await runConcurrently(5, () => eraseCustomer(getContainer(), id))
        await eraseCustomer(getContainer(), id)
        expect(await audit(me.id)).toEqual(["deletion_done"])
        await eventually(async () => expect(await subjects(me.email)).toEqual([deletedMail]))
        // A second request while one is open is the same one
        const other = await logIn()
        const first = await quietRequest(other)
        const second = await quietRequest(other)
        expect(second).not.toBe(first)
        expect((await requestOf(other.id))?.id).toBe(first)
      })

      it("goes on where it stopped after an error, and tells the owner when it keeps failing", async () => {
        const me = await customerWithEverything()
        await deliver(getContainer(), me.bought.orderId)
        await deliver(getContainer(), me.asGuest.orderId)
        const id = await quietRequest(me)
        const customers = getContainer().resolve(Modules.CUSTOMER)
        const broken = jest
          .spyOn(customers, "updateCustomers")
          .mockRejectedValue(new Error("The database is away"))
        await expect(eraseCustomer(getContainer(), id)).rejects.toThrow("away")
        await expect(eraseCustomer(getContainer(), id)).rejects.toThrow("away")
        expect(alerts()).not.toHaveBeenCalled()
        await eraseCustomer(getContainer(), id)
        expect((await requestOf(me.id))?.status).toBe("failed")
        expect(alerts()).toHaveBeenCalledWith(
          expect.objectContaining({ severity: "critical", key: `erasure:${id}` }),
        )
        expect(JSON.stringify(alerts().mock.calls)).not.toContain(me.email)
        expect(await subjects(me.email)).toEqual([])
        broken.mockRestore()

        // Not yet: it only failed a moment ago
        await dailyRetention(getContainer())
        expect((await requestOf(me.id))?.status).toBe("failed")
        await sql("update erasure_request set updated_at = now() - interval '2 hours'")
        await dailyRetention(getContainer())
        await ended(me.id, "done")
        expect(await tablesWith([me.email, me.phone, me.secret])).toEqual(["invoice"])
        await eventually(async () => expect(await subjects(me.email)).toEqual([deletedMail]))
        expect(await audit(me.id)).toEqual(["deletion_failed", "deletion_done"])
      })

      it("OP-03: an order gives its name and address to the invoice first, and waits until there is one", async () => {
        const me = await logIn()
        const secret = `Asha${randomInt(1e9)}`
        const buyer = {
          customer_id: me.id,
          email: me.email,
          address: { ...address(), first_name: secret },
        }
        // As if the database couldn't write it when the order was paid
        await sql("alter table invoice add constraint broken check (total_paise < 0)")
        const { orderId } = await buy(getContainer(), shop(), buyer)
        await deliver(getContainer(), orderId)
        const id = await quietRequest(me)
        await expect(eraseCustomer(getContainer(), id)).rejects.toThrow("has no invoice")
        expect(await tablesWith([secret])).toContain("order_address")
        await sql("alter table invoice drop constraint broken")
        await eraseCustomer(getContainer(), id)
        expect((await requestOf(me.id))?.status).toBe("done")
        expect(await tablesWith([secret])).toEqual(["invoice"])
      })
    })

    describe("copy of my data", () => {
      it("has everything of this customer, in rupees, and nothing of anybody else", async () => {
        const [me, other] = [await customerWithEverything(), await customerWithEverything()]
        const answer = await send("GET /store/customers/me/export", me.headers)
        expect(answer.status).toBe(200)
        const { data } = answer
        expect(data.account).toMatchObject({ first_name: me.secret, email: me.email })
        expect(data.addresses).toMatchObject([{ first_name: me.secret, phone: expect.any(String) }])
        expect(data.orders.map((order: { number: string }) => order.number)).toEqual([
          me.bought.number,
        ])
        // Bought as a guest: only that it exists
        expect(data.guest_orders.orders).toEqual([
          { number: me.asGuest.number, placed_at: expect.any(String), status: "placed" },
        ])
        expect(data.orders[0]).toMatchObject({
          total: expect.stringMatching(/^\d+\.\d\d$/),
          items: [{ quantity: 1, code: expect.stringContaining("SJ-NS-0901") }],
          delivery_address: { landmark: `${me.secret} gate` },
        })
        expect(data.carts).toHaveLength(3)
        expect(data.started_payments).toMatchObject([
          {
            method: "online",
            email: me.email,
            delivery_address: { landmark: `${me.secret} gate` },
          },
        ])
        expect(data.payments).toMatchObject([
          { noted_at: expect.any(String), method: "upi", amount: "1450.00", sent_back: false },
        ])
        // Of the order that is certainly theirs
        expect(data.tax_documents).toMatchObject([
          {
            kind: "invoice",
            number: expect.stringMatching(/^SJ\//),
            total: "1450.00",
            buyer: { name: `${me.secret} ${me.secret}son` },
          },
        ])
        expect(data.logins).toHaveLength(1)
        expect(data.consents).toHaveLength(4)
        const text = JSON.stringify(data)
        for (const word of [other.email, other.secret, other.phone])
          expect(text).not.toContain(word)
        expect(text).not.toMatch(/[0-9a-f]{64}|cus_|hash/)
        expect(await audit(me.id)).toEqual(["data_exported"])
      })
    })

    describe("daily clean-up", () => {
      it("deletes messages after a year, notes how many, and goes on when one rule fails", async () => {
        const me = await logIn()
        await askCode(me.headers)
        await askCode(me.headers)
        await codeFor({ email: me.email }, 2)
        await sql(`update message_log set created_at = now() - interval '366 days'
          where id = (select min(id) from message_log)`)
        await dailyRetention(getContainer())
        const [log] = await sql<{ count: number }>("select count(*)::int as count from message_log")
        expect(log?.count).toBe(1)
        const runs = () =>
          sql<{ details: object }>(
            "select details from privacy_event where event = 'retention_run'",
          )
        expect(await runs()).toEqual([
          { details: { rule: "message_log", deleted: 1 } },
          { details: { rule: "guest_orders_after_deletion", deleted: 0 } },
          { details: { rule: "order_checks", deleted: 0 } },
          { details: { rule: "cart_coupons", deleted: 0 } },
          { details: { rule: "cart_extras", deleted: 0 } },
          { details: { rule: "cart_store_credit", deleted: 0 } },
          { details: { rule: "checkout_holds", deleted: 0 } },
          { details: { rule: "payment_events", deleted: 0 } },
          { details: { rule: "reconciliation_runs", deleted: 0 } },
          { details: { rule: "logins", deleted: 0 } },
          { details: { rule: "search_log", deleted: 0 } },
          { details: { rule: "guest_carts", deleted: 0 } },
          { details: { rule: "lost_replacements", deleted: 0 } },
          { details: { rule: "visitor_choices", deleted: 0 } },
          { details: { rule: "invoices", to_review: 0 } },
          { details: { rule: "return_media", deleted: 0 } },
          { details: { rule: "unused_uploads", deleted: 0 } },
          { details: { rule: "cod_bank_details", deleted: 0 } },
        ])

        await runRetention(getContainer(), [
          { name: "broken", about: "Test", run: () => Promise.reject(new Error("no")) },
          { name: "outside", about: "Test", elsewhere: "On the server" },
          { name: "counted", about: "Test", flag: async () => 2 },
          { name: "fine", about: "Test", run: async () => 3 },
        ])
        expect((await runs()).slice(-2)).toEqual([
          { details: { rule: "counted", to_review: 2 } },
          { details: { rule: "fine", deleted: 3 } },
        ])
        expect(alerts()).toHaveBeenCalledWith(expect.objectContaining({ key: "retention:broken" }))
      })
    })
  },
})
