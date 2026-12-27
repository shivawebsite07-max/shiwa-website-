/// <reference types="jest" />
/** Logging in with a code (Task 4.2; AC-01, CO-02, PRD §12; T21, T37), through the real routes and queue. */
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { addToCartWorkflow, createCartWorkflow } from "@medusajs/medusa/core-flows"

import { accountOf, addContact } from "../../src/auth/account"
import { loginsOf } from "../../src/auth/codes"
import { sqlFrom } from "../../src/lib/db"
import { OwnerAlerts } from "../../src/lib/telegram"
import { saveSetting, SETTINGS } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import {
  IP_HEADER,
  codeFor,
  fakeTurnstile,
  newEmail,
  newIp,
  newPhone,
  publishableKey,
  quiet,
} from "../helpers/login"
import {
  adminHeaders,
  refusal,
  saveProduct,
  seedShop,
  sheetProduct,
  variantIds,
} from "../helpers/shop"

jest.setTimeout(120 * 1000)

/** An answer of the shop's API */
type Answer = { status: number; data: Record<string, unknown> }
type Who = { email?: string; phone?: string }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let key = ""
    let alerts: jest.SpyInstance
    beforeEach(async () => {
      fakeTurnstile()
      alerts = jest.spyOn(OwnerAlerts.prototype, "send").mockResolvedValue({ status: "disabled" })
      key = await publishableKey(getContainer())
    })
    afterEach(() => jest.restoreAllMocks())

    const sql = <Row>(text: string, values: string[] = []) =>
      sqlFrom(getContainer())<Row>(text, values)
    const headers = (extra: Record<string, string> = {}) => ({
      headers: { "x-publishable-api-key": key, [IP_HEADER]: newIp(), ...extra },
      ...quiet,
    })
    const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

    const ask = (who: Who, extra: Record<string, string> = {}, turnstile_token = "person") =>
      api.post("/store/auth/otp/request", { ...who, turnstile_token }, headers(extra))
    const verify = (body: object) => api.post("/store/auth/otp/verify", body, headers())
    const me = (token: string) => api.get("/store/customers/me", headers(bearer(token)))
    const settings = (changes: object) =>
      saveSetting(getContainer(), "login_codes", SETTINGS.login_codes.parse(changes), "test")

    async function askAndRead(who: Who, nth = 1) {
      const { status, data } = await ask(who)
      expect([status, data]).toEqual([
        200,
        { request_id: expect.any(String), valid_minutes: expect.any(Number) },
      ])
      return { request_id: data.request_id as string, code: await codeFor(who, nth) }
    }
    async function logIn(who: Who, nth = 1, more: object = {}) {
      const { status, data } = await verify({ ...who, ...(await askAndRead(who, nth)), ...more })
      expect([status, data.message]).toEqual([200, undefined])
      return data as { token: string; is_new: boolean; cart_id: string | null }
    }
    const otherCode = (code: string) => (code === "123456" ? "654321" : "123456")

    describe("a new customer", () => {
      it("logs in by email, gets an account, and finds the same account next time", async () => {
        const email = newEmail()
        const first = await logIn({ email: email.toUpperCase() })
        expect(first).toEqual({ token: expect.any(String), is_new: true, cart_id: null })
        const { data } = await me(first.token)
        expect(data.customer).toMatchObject({ email, phone: null, has_account: true })

        const second = await logIn({ email }, 2)
        expect(second.is_new).toBe(false)
        expect((await me(second.token)).data.customer.id).toBe(data.customer.id)
      })

      it("logs in on WhatsApp once the owner switched it on, without needing an email", async () => {
        const phone = newPhone()
        const refused = await ask({ phone })
        expect([refused.status, refused.data.message]).toEqual([
          400,
          "Codes on WhatsApp are not available yet. Please use your email address.",
        ])
        await settings({ whatsapp_login: true })
        const { token, is_new } = await logIn({ phone: `+91 ${phone}` })
        expect(is_new).toBe(true)
        expect((await me(token)).data.customer).toMatchObject({ email: null, phone: `+91${phone}` })
        expect((await logIn({ phone }, 2)).is_new).toBe(false)
      })
    })

    it("answers the same whether an account exists or not", async () => {
      const email = newEmail()
      await logIn({ email })
      const [known, unknown] = [await ask({ email }), await ask({ email: newEmail() })]
      expect(known.status).toBe(unknown.status)
      expect(Object.keys(known.data)).toEqual(Object.keys(unknown.data))
      const wrong = { request_id: `code_${"a".repeat(32)}`, code: "123456" }
      const answers = [
        await verify({ email, ...wrong }),
        await verify({ email: newEmail(), ...wrong }),
      ]
      expect(answers[0]?.data).toEqual(answers[1]?.data)
    })

    describe("limits", () => {
      it("T21: blocks the 4th code within 5 minutes and says how long to wait", async () => {
        const email = newEmail()
        for (let i = 0; i < 3; i++) expect((await ask({ email })).status).toBe(200)
        const blocked = await ask({ email: ` ${email.toUpperCase()}` })
        expect(blocked.status).toBe(429)
        expect(blocked.data).toEqual({
          type: "too_many_requests",
          message: "Too many codes were asked for. Please try again in 10 minutes.",
          retry_after: expect.any(Number),
        })
        expect(blocked.data.retry_after).toBeGreaterThan(590)
        expect(blocked.headers["retry-after"]).toBe(String(blocked.data.retry_after))
        expect((await ask({ email: newEmail() })).status).toBe(200)

        // The window slides: the first code is 10 minutes old now, so one more is allowed
        await sql(
          `update login_code set created_at = now() - interval '11 minutes' where id = (
             select l.id from login_code l join (select receiver_hash from login_code
               group by 1 having count(*) = 3) t using (receiver_hash) order by l.created_at limit 1)`,
        )
        expect((await ask({ email })).status).toBe(200)
        expect((await ask({ email })).status).toBe(429)
      })

      it("blocks the 11th code in a day, also when they are far apart", async () => {
        const email = newEmail()
        for (let i = 0; i < 10; i++) {
          expect((await ask({ email })).status).toBe(200)
          await sql("update login_code set created_at = created_at - interval '1 hour'")
        }
        const blocked = await ask({ email })
        expect(blocked.status).toBe(429)
        expect(blocked.data.message).toMatch(/in 1[45] hours/)
      })

      it("T37: 50 codes for different people from one address: 20 go out, 30 are blocked, one alert", async () => {
        const ip = newIp()
        const { fulfilled } = await runConcurrently<Answer>(
          50,
          () => ask({ email: newEmail() }, { [IP_HEADER]: ip }),
          { timeoutMs: 60_000 },
        )
        const count = (status: number) =>
          fulfilled.filter((a: Answer) => a.status === status).length
        expect([count(200), count(429)]).toEqual([20, 30])
        expect(alerts.mock.calls.map(([alert]) => alert.key)).toEqual(["login-codes:ip"])
        // Another visitor isn't affected
        expect((await ask({ email: newEmail() })).status).toBe(200)
      })

      it("T37: the same limits hold for WhatsApp, for different numbers", async () => {
        await settings({ whatsapp_login: true, per_ip_hour: 3 })
        const ip = newIp()
        const statuses: number[] = []
        for (let i = 0; i < 5; i++) {
          statuses.push((await ask({ phone: `98000000${10 + i}` }, { [IP_HEADER]: ip })).status)
        }
        expect(statuses).toEqual([200, 200, 200, 429, 429])
      })

      it("stops a channel at the shop's daily limit, tells the owner once, and leaves the other open", async () => {
        await settings({ email_per_day: 5, whatsapp_login: true })
        const { fulfilled } = await runConcurrently<Answer>(12, () => ask({ email: newEmail() }))
        expect(fulfilled.filter((a: Answer) => a.status === 200)).toHaveLength(5)
        expect(alerts.mock.calls.map(([alert]) => alert.key)).toEqual(["login-codes:day:email"])
        expect((await ask({ phone: newPhone() })).status).toBe(200)

        await sql("update login_code set created_at = created_at - interval '1 day'")
        expect((await ask({ email: newEmail() })).status).toBe(200)
      })

      it("keeps a tenth of the daily limit for customers who are logged in", async () => {
        const email = newEmail()
        const { token } = await logIn({ email })
        await settings({ email_per_day: 20 })
        const { fulfilled } = await runConcurrently<Answer>(20, () => ask({ email: newEmail() }))
        // One code went out before
        expect(fulfilled.filter((a: Answer) => a.status === 200)).toHaveLength(17)
        const mine = await api.post(
          "/store/customers/me/contacts/code",
          { turnstile_token: "person" },
          headers(bearer(token)),
        )
        expect(mine.status).toBe(200)
      })

      it("counts no refused request, so waiting always helps", async () => {
        const email = newEmail()
        for (let i = 0; i < 8; i++) await ask({ email })
        expect(await sql("select 1 from login_code")).toHaveLength(3)
      })
    })

    describe("asking for a code", () => {
      it.each([
        ["a robot", "robot", 400, "human_check_failed", 0],
        ["a broken Cloudflare", "down", 503, "human_check_unavailable", 1],
      ])("sends nothing for %s", async (_who, token, status, type, alerted) => {
        const answer = await ask({ email: newEmail() }, {}, token)
        expect([answer.status, answer.data.type]).toEqual([status, type])
        expect(await sql("select 1 from login_code union all select 1 from message_log")).toEqual(
          [],
        )
        expect(alerts).toHaveBeenCalledTimes(alerted)
      })

      it.each([
        ["a foreign number", { phone: "+14155550123" }],
        ["a landline", { phone: "01123456789" }],
        ["no email or phone", {}],
        ["both", { email: "a@example.com", phone: "9812345610" }],
        ["an unknown field", { email: "a@example.com", admin: true }],
        ["a list", { email: ["a@example.com"] }],
      ])("refuses %s", async (_what, body) => {
        expect((await ask(body as Who)).status).toBe(400)
        expect((await api.post("/store/auth/otp/request", body, headers())).status).toBe(400)
      })

      it("saves neither the code nor the address, and the database refuses them", async () => {
        const email = newEmail()
        const { code } = await askAndRead({ email })
        const kept = JSON.stringify([
          await sql("select * from login_code"),
          await sql("select * from message_log"),
        ])
        expect(kept).not.toContain(email)
        expect(kept).not.toMatch(new RegExp(`\\b${code}\\b`))
        expect(await refusal(sql(`update login_code set code_hash = '${code}'`))).toContain(
          "login_code_only_hashes",
        )
      })
    })

    describe("checking a code", () => {
      it("works once: a replay is refused", async () => {
        const email = newEmail()
        const body = { email, ...(await askAndRead({ email })) }
        expect((await verify(body)).status).toBe(200)
        const replay = await verify(body)
        expect([replay.status, replay.data.type]).toEqual([400, "code_expired"])
      })

      it("logs in once when the right code arrives 10 times at the same moment", async () => {
        const email = newEmail()
        const body = { email, ...(await askAndRead({ email })) }
        const { fulfilled } = await runConcurrently<Answer>(10, () => verify(body))
        expect(fulfilled.filter((a: Answer) => a.status === 200)).toHaveLength(1)
        expect(await sql("select 1 from customer_session")).toHaveLength(1)
        expect(await sql("select 1 from customer")).toHaveLength(1)
      })

      it("is burned after 5 wrong tries, even when they come at the same moment", async () => {
        const email = newEmail()
        const { request_id, code } = await askAndRead({ email })
        const wrong = { email, request_id, code: otherCode(code) }
        const first = await verify(wrong)
        expect([first.status, first.data.type, first.data.attempts_left]).toEqual([
          400,
          "wrong_code",
          4,
        ])
        const { fulfilled } = await runConcurrently<Answer>(20, () => verify(wrong))
        expect(fulfilled.filter((a: Answer) => a.data.type === "wrong_code")).toHaveLength(3)
        expect((await verify({ email, request_id, code })).data.type).toBe("code_expired")
      })

      it("stops after 5 minutes", async () => {
        const email = newEmail()
        const body = { email, ...(await askAndRead({ email })) }
        const [{ minutes }] = (await sql<{ minutes: number }>(
          "select extract(epoch from expires_at - created_at)::int / 60 as minutes from login_code",
        )) as [{ minutes: number }]
        expect(minutes).toBe(5)
        await sql("update login_code set expires_at = now() - interval '1 second'")
        expect((await verify(body)).data.type).toBe("code_expired")
      })

      it("belongs to one request and one person", async () => {
        const [email, other] = [newEmail(), newEmail()]
        const mine = await askAndRead({ email })
        const theirs = await askAndRead({ email: other })
        const mixed = [
          { email: other, ...mine },
          { email, request_id: theirs.request_id, code: mine.code },
        ]
        for (const body of mixed) expect((await verify(body)).status).toBe(400)
      })

      it("makes one account when two codes of the same person are used at the same moment", async () => {
        const email = newEmail()
        const bodies = [
          { email, ...(await askAndRead({ email })) },
          { email, ...(await askAndRead({ email }, 2)) },
        ]
        const { fulfilled } = await runConcurrently<Answer>(2, ({ index }) =>
          verify(bodies[index] ?? {}),
        )
        expect(fulfilled.map((a: Answer) => a.status)).toEqual([200, 200])
        expect(await sql("select 1 from customer where has_account")).toHaveLength(1)
      })
    })

    describe("staying logged in", () => {
      it("lasts 30 days", async () => {
        const { token } = await logIn({ email: newEmail() })
        const { iat, exp } = JSON.parse(
          Buffer.from(token.split(".")[1] ?? "", "base64url").toString(),
        )
        expect(exp - iat).toBe(30 * 86_400)
        await sql("update customer_session set expires_at = now()")
        expect((await me(token)).status).toBe(401)
      })

      it("logs out one device, or all of them, at once", async () => {
        const email = newEmail()
        const devices: string[] = []
        for (let i = 1; i <= 3; i++) devices.push((await logIn({ email }, i)).token)
        const [a = "", b = "", c = ""] = devices
        const other = (await logIn({ email: newEmail() })).token
        const logOut = (token: string, body: object) =>
          api.post("/store/auth/logout", body, headers(bearer(token)))
        const open = async () =>
          Promise.all([a, b, c, other].map(async (token) => (await me(token)).status))

        expect((await logOut(a, {})).status).toBe(200)
        expect(await open()).toEqual([401, 200, 200, 200])
        expect((await logOut(a, { everywhere: true })).status).toBe(401)
        expect((await logOut(b, { everywhere: true })).status).toBe(200)
        expect(await open()).toEqual([401, 401, 401, 200])
      })

      it("accepts no customer token without a session of that customer", async () => {
        const { token } = await logIn({ email: newEmail() })
        const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString())
        delete claims.exp
        delete claims.iat
        const { http } = getContainer().resolve(
          ContainerRegistrationKeys.CONFIG_MODULE,
        ).projectConfig
        const signed = (changes: object) =>
          generateJwtToken(
            { ...claims, ...changes },
            { secret: http.jwtSecret as string, expiresIn: "1h" },
          )
        expect((await me(signed({}))).status).toBe(200)
        expect((await me(signed({ session_id: undefined }))).status).toBe(401)
        expect((await me(signed({ actor_id: "cus_someone" }))).status).toBe(401)
        expect((await me(`${token.slice(0, -3)}abc`)).status).toBe(401)
      })

      it("forgets old codes and ended logins", async () => {
        const { token } = await logIn({ email: newEmail() })
        await logIn({ email: newEmail() })
        await sql(
          "update customer_session set ended_at = now() - interval '31 days' where id = (select min(id) from customer_session)",
        )
        await sql(
          "update login_code set created_at = now() - interval '3 days' where id = (select min(id) from login_code)",
        )
        expect(await loginsOf(getContainer()).forgetOld()).toBe(2)
        expect(await sql("select 1 from customer_session")).toHaveLength(1)
        expect(await sql("select 1 from login_code")).toHaveLength(1)
        expect((await me(token)).status).toBe(401)
      })
    })

    describe("Medusa's own ways in", () => {
      it("are closed for customers, also with the names of our logins", async () => {
        const email = newEmail()
        const body = { email, password: "supersecret", proven: email, entity_id: email }
        for (const actor of ["customer", "user", "shop", "Customer"]) {
          for (const provider of ["emailpass", "email-code", "phone-code"]) {
            for (const end of ["", "/register", "/callback", "/update", "/reset-password"]) {
              if (actor === "user" && provider === "emailpass") continue
              const { status, data } = await api.post(
                `/auth/${actor}/${provider}${end}?proven=${email}`,
                body,
                quiet,
              )
              expect([actor, provider, end, status >= 400, data.token]).toEqual([
                actor,
                provider,
                end,
                true,
                undefined,
              ])
            }
          }
        }
        expect(await sql("select 1 from auth_identity")).toEqual([])
      })

      it("give a customer no new token, no cookie login and no second account", async () => {
        const { token } = await logIn({ email: newEmail() })
        for (const path of ["/auth/token/refresh", "/auth/session"]) {
          expect((await api.post(path, {}, headers(bearer(token)))).status).toBe(401)
        }
        const second = await api.post(
          "/store/customers",
          { email: newEmail() },
          headers(bearer(token)),
        )
        expect(second.status).toBeGreaterThanOrEqual(400)
        // Closed for everybody (Task 4.3, ADR 0015)
        expect((await api.post("/store/customers", { email: newEmail() }, headers())).status).toBe(
          404,
        )
      })

      it("still work for staff", async () => {
        const email = newEmail()
        await getContainer().resolve(Modules.USER).createInvites({ email })
        const { data, status } = await api.post(
          "/auth/user/emailpass/register",
          { email, password: "supersecret" },
          quiet,
        )
        expect([status, typeof data.token]).toEqual([200, "string"])
        const admin = await adminHeaders(getContainer())
        const session = await api.post("/auth/session", {}, { headers: admin.headers, ...quiet })
        expect(session.status).toBe(200)
      })
    })

    describe("a second way to log in", () => {
      const contacts = (token: string, body: object, step = "") =>
        api.post(`/store/customers/me/contacts${step}`, body, headers(bearer(token)))
      /** The code to the present email, which was the first message there */
      const proof = async (token: string, now: Who, nth = 2) => {
        const asked = await contacts(token, { turnstile_token: "person" }, "/code")
        expect(asked.status).toBe(200)
        return { request_id: asked.data.request_id, code: await codeFor(now, nth) }
      }
      const add = async (token: string, now: Who, who: Who, nth = 1, sentBy = token) => {
        const proven = await proof(token, now)
        const asked = await contacts(token, { ...who, ...proven, turnstile_token: "person" })
        expect([asked.status, asked.data.message]).toEqual([200, undefined])
        return api.post(
          "/store/customers/me/contacts/verify",
          { ...who, request_id: asked.data.request_id, code: await codeFor(who, nth) },
          headers(bearer(sentBy)),
        )
      }
      beforeEach(() => settings({ whatsapp_login: true }))

      it("is added with a code, and then opens the same account", async () => {
        const [email, phone] = [newEmail(), newPhone()]
        const { token } = await logIn({ email })
        expect((await add(token, { email }, { phone })).status).toBe(200)
        const { customer } = (await me(token)).data
        expect(customer).toMatchObject({ email, phone: `+91${phone}` })
        const byPhone = await logIn({ phone }, 2)
        expect(byPhone.is_new).toBe(false)
        expect((await me(byPhone.token)).data.customer.id).toBe(customer.id)
      })

      it("replaces the earlier one", async () => {
        const [old, email] = [newEmail(), newEmail()]
        const { token } = await logIn({ email: old })
        expect((await add(token, { email: old }, { email })).status).toBe(200)
        expect((await me(token)).data.customer.email).toBe(email)
        expect((await logIn({ email: old }, 3)).is_new).toBe(true)
        expect((await logIn({ email }, 2)).is_new).toBe(false)
      })

      it("is refused when it belongs to somebody else", async () => {
        const [mine, theirs] = [newEmail(), newEmail()]
        await logIn({ email: theirs })
        const { token } = await logIn({ email: mine })
        const answer = await add(token, { email: mine }, { email: theirs }, 2)
        expect(answer.status).toBe(400)
        expect(answer.data.message).toContain("already belongs to another account")
        expect((await me(token)).data.customer.email).toBe(mine)
      })

      it("takes only a code asked for by the same customer for this purpose", async () => {
        const mine = newEmail()
        const [a, b] = [
          (await logIn({ email: mine })).token,
          (await logIn({ email: newEmail() })).token,
        ]
        const phone = newPhone()
        expect((await add(a, { email: mine }, { phone }, 1, b)).status).toBe(400)
        const loginCode = await askAndRead({ phone }, 2)
        const answer = await api.post(
          "/store/customers/me/contacts/verify",
          { phone, ...loginCode },
          headers(bearer(a)),
        )
        expect(answer.status).toBe(400)
      })

      it("needs a code from the present email first, so an open login alone can't take the account", async () => {
        const [mine, thief] = [newEmail(), newEmail()]
        const { token } = await logIn({ email: mine })
        const other = await logIn({ email: newEmail() })
        const want = { email: thief, turnstile_token: "person" }
        expect((await contacts(token, want)).status).toBe(400)
        const { request_id, code } = await proof(token, { email: mine })
        const wrong = await contacts(token, { ...want, request_id, code: otherCode(code) })
        expect(wrong.data.type).toBe("wrong_code")
        // Another customer's session, and a login code of the same person
        expect((await contacts(other.token, { ...want, request_id, code })).status).toBe(400)
        const login = await askAndRead({ email: mine }, 3)
        expect((await contacts(token, { ...want, ...login })).status).toBe(400)
        // A robot doesn't use up the code
        const robot = { ...want, turnstile_token: "robot", request_id, code }
        expect((await contacts(token, robot)).data.type).toBe("human_check_failed")
        expect(await sql("select 1 from login_code where purpose = 'add_contact'")).toEqual([])
        expect((await contacts(token, { ...want, request_id, code })).status).toBe(200)
      })

      it("keeps exactly one login email when two changes finish at the same moment", async () => {
        const start = await accountOf(getContainer(), { channel: "email", to: newEmail() })
        const { fulfilled } = await runConcurrently(4, () =>
          addContact(getContainer(), start.customer_id, start.auth_identity_id, {
            channel: "email",
            to: newEmail(),
          }),
        )
        expect(fulfilled).toHaveLength(4)
        const logins = await sql<{ entity_id: string; email: string }>(
          `select p.entity_id, c.email from provider_identity p, customer c
           where p.auth_identity_id = ? and p.deleted_at is null and c.id = ?`,
          [start.auth_identity_id, start.customer_id],
        )
        expect(logins).toHaveLength(1)
        expect(logins[0]?.entity_id).toBe(logins[0]?.email)
      })

      it("tells the earlier email, and logs out every other device", async () => {
        const [old, email] = [newEmail(), newEmail()]
        const lost = await logIn({ email: old })
        const { token } = await logIn({ email: old }, 2)
        const proven = await proof(token, { email: old }, 3)
        const asked = await contacts(token, { email, ...proven, turnstile_token: "person" })
        const code = await codeFor({ email })
        await contacts(token, { email, request_id: asked.data.request_id, code }, "/verify")
        expect((await me(token)).status).toBe(200)
        expect((await me(lost.token)).status).toBe(401)
        const told = () =>
          sql<{ to: string }>(
            `select to_masked as "to" from message_log where template = 'contact_changed'`,
          )
        expect(await told()).toEqual([{ to: "pr***@example.com" }])
        const [row] = await sql<{ contact: string }>("select contact from former_contact")
        expect(row?.contact).toBe(old)
      })

      it("can't be typed into the profile without a code", async () => {
        const { token } = await logIn({ email: newEmail() })
        const save = (body: object) => api.post("/store/customers/me", body, headers(bearer(token)))
        expect((await save({ phone: "+919812345610" })).status).toBe(400)
        expect((await save({ email: newEmail() })).status).toBe(400)
        expect((await save({ first_name: "Priya" })).status).toBe(200)
        expect((await me(token)).data.customer).toMatchObject({ first_name: "Priya", phone: null })
      })

      it("needs a login", async () => {
        for (const path of ["contacts/code", "contacts", "contacts/verify"]) {
          expect((await api.post(`/store/customers/me/${path}`, {}, headers())).status).toBe(401)
        }
      })
    })

    describe("the cart", () => {
      async function shop() {
        const container = getContainer()
        const seeded = await seedShop(container)
        key = seeded.key
        const variants: string[] = []
        for (const code of ["SJ-NS-0001", "SJ-NS-0002", "SJ-NS-0003"]) {
          const id = await saveProduct(container, sheetProduct(code), { refresh: false })
          variants.push((await variantIds(container, id))[0] as string)
        }
        const [region] = await container.resolve(Modules.REGION).listRegions()
        const cart = async (items: [number, number][]) => {
          const { result } = await createCartWorkflow(container).run({
            input: { region_id: region?.id as string, sales_channel_id: seeded.channelId },
          })
          await addToCartWorkflow(container).run({
            input: {
              cart_id: result.id,
              items: items.map(([n, quantity]) => ({
                variant_id: variants[n] as string,
                quantity,
              })),
            },
          })
          return result.id
        }
        const contents = async (id: string) =>
          (
            await sql<{ variant_id: string; quantity: string }>(
              "select variant_id, quantity from cart_line_item where cart_id = ? and deleted_at is null",
              [id],
            )
          )
            .map((item) => [variants.indexOf(item.variant_id), Number(item.quantity)])
            .sort()
        return { cart, contents, variants }
      }

      it("comes along at login, together with what is in the customer's earlier cart", async () => {
        const { cart, contents } = await shop()
        const email = newEmail()
        const earlier = await cart([
          [0, 3],
          [1, 1],
        ])
        expect((await logIn({ email }, 1, { cart_id: earlier })).cart_id).toBe(earlier)
        // Without a cart in this browser, the earlier one is opened
        expect((await logIn({ email }, 2)).cart_id).toBe(earlier)

        const guest = await cart([
          [0, 2],
          [2, 1],
        ])
        const { token, cart_id } = await logIn({ email }, 3, { cart_id: guest })
        expect(cart_id).toBe(guest)
        expect(await contents(guest)).toEqual([
          [0, 3],
          [1, 1],
          [2, 1],
        ])
        const { customer } = (await me(token)).data
        const [row] = await sql<{ customer_id: string; email: string }>(
          "select customer_id, email from cart where id = ?",
          [guest],
        )
        expect(row).toEqual({ customer_id: customer.id, email })
        // The earlier cart is not added a second time
        expect((await logIn({ email: newEmail() })).cart_id).toBeNull()
      })

      it("skips a piece that is sold out by now, and still logs in", async () => {
        const { cart, contents } = await shop()
        const email = newEmail()
        const earlier = await cart([
          [0, 1],
          [1, 1],
        ])
        await logIn({ email }, 1, { cart_id: earlier })
        await sql(
          `update inventory_level set stocked_quantity = 0, raw_stocked_quantity = '{"value":"0","precision":20}'
           where inventory_item_id in (select l.inventory_item_id from product_variant_inventory_item l
             join cart_line_item i on i.variant_id = l.variant_id where i.cart_id = ? and i.title like '%0001%')`,
          [earlier],
        )
        const guest = await cart([[2, 1]])
        expect((await logIn({ email }, 2, { cart_id: guest })).cart_id).toBe(guest)
        expect(await contents(guest)).toEqual([
          [1, 1],
          [2, 1],
        ])
      })

      it("is never taken from another customer", async () => {
        const { cart } = await shop()
        const theirs = await cart([[0, 1]])
        const owner = await logIn({ email: newEmail() }, 1, { cart_id: theirs })
        const thief = await logIn({ email: newEmail() }, 1, { cart_id: theirs })
        expect(thief.cart_id).toBeNull()
        const [row] = await sql<{ customer_id: string }>(
          "select customer_id from cart where id = ?",
          [theirs],
        )
        expect(row?.customer_id).toBe((await me(owner.token)).data.customer.id)
        expect(
          (await logIn({ email: newEmail() }, 1, { cart_id: "cart_unknown" })).cart_id,
        ).toBeNull()
      })
    })

    describe("the owner's page", () => {
      it("shows today's count, saves limits with who changed them, and needs a staff login", async () => {
        const admin = await adminHeaders(getContainer())
        const staff = { headers: admin.headers, ...quiet }
        await ask({ email: newEmail() })
        const { data } = await api.get("/admin/login-codes", staff)
        expect(data).toEqual({
          settings: SETTINGS.login_codes.parse({}),
          today: { email: 1, whatsapp: 0 },
          whatsapp: "test inbox",
        })
        const wanted = { ...data.settings, per_receiver_10_min: 1 }
        expect((await api.post("/admin/login-codes", wanted, staff)).data.settings).toEqual(wanted)
        const email = newEmail()
        expect([(await ask({ email })).status, (await ask({ email })).status]).toEqual([200, 429])
        expect(await sql("select key, changed_by from shop_setting_change")).toEqual([
          { key: "login_codes", changed_by: admin.userId },
        ])
        for (const wrong of [{}, { ...wanted, per_ip_hour: 0 }, { ...wanted, extra: 1 }]) {
          expect((await api.post("/admin/login-codes", wrong, staff)).status).toBe(400)
        }
        expect((await api.get("/admin/login-codes", quiet)).status).toBe(401)
        for (const change of [
          "update shop_setting_change set changed_by = 'x'",
          "delete from shop_setting_change",
        ]) {
          expect(await refusal(sql(change))).toContain("can not be changed or deleted")
        }
      })

      it("decides how long a code and a login last, and how many tries a code allows", async () => {
        const email = newEmail()
        expect((await ask({ email })).data.valid_minutes).toBe(5)
        await settings({ code_valid_minutes: 2, code_max_attempts: 3, stay_logged_in_days: 1 })
        const asked = await ask({ email })
        expect(asked.data.valid_minutes).toBe(2)
        const lives = await sql<{ minutes: number }>(
          `select round(extract(epoch from expires_at - created_at) / 60)::int as minutes
           from login_code order by created_at`,
        )
        expect(lives.map(({ minutes }) => minutes)).toEqual([5, 2])

        const code = await codeFor({ email }, 2)
        const body = { email, request_id: asked.data.request_id }
        // At the same moment: the maximum also holds then
        const { fulfilled } = await runConcurrently<{ data: Record<string, unknown> }>(6, () =>
          verify({ ...body, code: otherCode(code) }),
        )
        const wrong = fulfilled.filter(({ data }) => data.type === "wrong_code")
        expect(wrong.map(({ data }) => data.attempts_left).sort()).toEqual([1, 2])
        expect((await verify({ ...body, code })).data.type).toBe("code_expired")

        const { token } = await logIn({ email }, 3)
        const { exp } = JSON.parse(
          Buffer.from(token.split(".")[1] as string, "base64url").toString(),
        ) as { exp: number }
        const [session] = await sql<{ days: number }>(
          "select extract(epoch from expires_at - now())::float / 86400 as days from customer_session",
        )
        for (const days of [exp / 86_400 - Date.now() / 86_400_000, session?.days]) {
          expect(days).toBeGreaterThan(0.99)
          expect(days).toBeLessThanOrEqual(1.001)
        }
        expect((await me(token)).status).toBe(200)
      })

      it("tells the login page which ways are open", async () => {
        const methods = async () => (await api.get("/store/auth/methods", headers())).data
        expect(await methods()).toEqual({ email: true, whatsapp: false })
        await settings({ email_per_day: 0, whatsapp_login: true })
        expect(await methods()).toEqual({ email: false, whatsapp: true })
        expect((await ask({ email: newEmail() })).status).toBe(400)
      })
    })
  },
})
