/// <reference types="jest" />
/** Independent review, Phase 4: each test shows a problem and fails until it is fixed (logins, contacts, limits). */
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { accountOf, addContact } from "../../src/auth/account"
import { openSession } from "../../src/auth/session"
import { requireEnv } from "../../src/lib/env"
import { letterId } from "../../src/lib/letter-id"
import { seal } from "../../src/lib/seal"
import { privacyOf } from "../../src/privacy/consent"
import { eraseCustomer } from "../../src/privacy/erase"
import { IP_HEADER, codeFor, newEmail, newPhone } from "../helpers/login"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

const MAILPIT = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025/api/v1"

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, logIn } = shopVisitors(api, getContainer)

    /** Asks for a code and types it in, as the storefront does. */
    async function codeLogin(email: string, nth = 1) {
      const asked = await send(
        "POST /store/auth/otp/request",
        {},
        { email, turnstile_token: "person" },
      )
      expect(asked.status).toBe(200)
      const code = await codeFor({ email }, nth)
      return send(
        "POST /store/auth/otp/verify",
        {},
        { email, request_id: asked.data.request_id, code },
      )
    }

    it("L1: a crash between making the customer and linking the login doesn't lock them out for ever", async () => {
      const email = newEmail()
      expect((await codeLogin(email)).status).toBe(200)
      // What the database holds when the server stops after createCustomers and before setAuthAppMetadata
      await sql(
        `update auth_identity set app_metadata = null where id in
          (select auth_identity_id from provider_identity where entity_id = ?)`,
        [email],
      )
      const again = await codeLogin(email, 2)
      expect([again.status, again.data.message]).toEqual([200, undefined])
    })

    it("L2: a stolen session alone can't take the account over and delete it", async () => {
      const victim = await logIn()
      const thief = newEmail()
      const contacts = "/store/customers/me/contacts"
      const asked = await send(`POST ${contacts}`, victim.headers, {
        email: thief,
        turnstile_token: "person",
      })
      if (asked.status === 200) {
        await send(`POST ${contacts}/verify`, victim.headers, {
          email: thief,
          request_id: asked.data.request_id,
          code: await codeFor({ email: thief }),
        })
      }
      // The victim's own way in, and where the code for the deletion goes
      const [login] = await sql<{ entity_id: string }>(
        `select p.entity_id from provider_identity p join auth_identity a on a.id = p.auth_identity_id
         where a.app_metadata->>'customer_id' = ? and p.entity_id = ? and p.deleted_at is null`,
        [victim.id, victim.email],
      )
      const remove = "/store/customers/me/delete-request"
      const wanted = await send(`POST ${remove}/code`, victim.headers, {
        turnstile_token: "person",
      })
      const thiefMail = await fetch(
        `${MAILPIT}/search?query=${encodeURIComponent(`to:"${thief}" subject:"deletion code"`)}`,
      )
      if (wanted.status === 200) await new Promise((done) => setTimeout(done, 1500))
      const told = await fetch(
        `${MAILPIT}/search?query=${encodeURIComponent(`to:"${victim.email}"`)}`,
      )
      let deleted = 0
      if (wanted.status === 200) {
        const { status } = await send(`POST ${remove}`, victim.headers, {
          request_id: wanted.data.request_id,
          code: await codeFor({ email: thief }, 2).catch(() => "000000"),
        })
        deleted = status
      }
      expect(thiefMail.ok).toBe(true)
      expect({
        victimCanStillLogIn: login?.entity_id === victim.email,
        victimWasTold: ((await told.json()) as { messages: unknown[] }).messages.length > 0,
        thiefDeletedTheAccount: deleted === 202,
      }).toEqual({ victimCanStillLogIn: true, victimWasTold: true, thiefDeletedTheAccount: false })
    })

    it("L3: 10 tries a minute for order tracking also hold for one IPv6 connection (a /64)", async () => {
      const statuses: number[] = []
      for (let i = 1; i <= 25; i++) {
        const { status } = await send(
          "POST /store/orders/track",
          { [IP_HEADER]: `2001:db8:1:2::${i.toString(16)}` },
          { order_number: String(900000 + i), phone: "9812345610" },
        )
        statuses.push(status)
      }
      expect(statuses.filter((status) => status === 429)).toHaveLength(15)
    })

    it("L4: after a crash while the email is replaced, trying again removes the old way in", async () => {
      const old = newEmail()
      const { customer_id, auth_identity_id } = await accountOf(getContainer(), {
        channel: "email",
        to: old,
      })
      const email = newEmail()
      const add = () =>
        addContact(getContainer(), customer_id, auth_identity_id, { channel: "email", to: email })
      const auth = getContainer().resolve(Modules.AUTH)
      jest
        .spyOn(auth, "deleteProviderIdentities")
        .mockRejectedValueOnce(new Error("Server stopped"))
      await expect(add()).rejects.toThrow("Server stopped")
      await add()
      const ways = await sql<{ entity_id: string }>(
        "select entity_id from provider_identity where auth_identity_id = ? and deleted_at is null",
        [auth_identity_id],
      )
      expect(ways.map(({ entity_id }) => entity_id)).toEqual([email])
    })

    it("L5: a login that overlaps with the deletion doesn't leave an open session on the deleted account", async () => {
      const email = newEmail()
      const account = await accountOf(getContainer(), { channel: "email", to: email })
      // The code was right and the account is read; now the queue deletes it
      const id = letterId("erase")
      await privacyOf(getContainer()).addErasure({
        id,
        customer_id: account.customer_id,
        sealed_contact: seal(
          { channel: "email", to: email },
          id,
          requireEnv(process.env, "COOKIE_SECRET"),
        ),
      })
      await eraseCustomer(getContainer(), id)
      const token = await openSession(getContainer(), account).catch(() => "")
      const { status } = await send("GET /store/customers/me", { authorization: `Bearer ${token}` })
      expect(status).toBe(401)
    })

    it("L6: a stranger who asks for login codes for my email can't stop my deletion or order code", async () => {
      const me = await logIn()
      for (let i = 0; i < 3; i++) {
        await send(
          "POST /store/auth/otp/request",
          {},
          { email: me.email, turnstile_token: "person" },
        )
      }
      const { status } = await send(
        "POST /store/customers/me/delete-request/code",
        me.headers as Headers,
        { turnstile_token: "person" },
      )
      expect(status).toBe(200)
    })

    it("L7: one mailbox counts as one receiver (Gmail ignores +words and dots)", async () => {
      const phone = newPhone().slice(-4)
      const statuses: number[] = []
      for (let i = 0; i < 6; i++) {
        const { status } = await send(
          "POST /store/auth/otp/request",
          {},
          { email: `review.${phone}+${i}@gmail.com`, turnstile_token: "person" },
        )
        statuses.push(status)
      }
      expect(statuses).toEqual([200, 200, 200, 429, 429, 429])
    })
  },
})
