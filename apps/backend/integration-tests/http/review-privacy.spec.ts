/// <reference types="jest" />
/** Independent review, Phase 4: each test shows a problem and fails until it is fixed (privacy). */
import {
  createOrderFulfillmentWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { accountOf, addContact } from "../../src/auth/account"
import { openSession } from "../../src/auth/session"
import { requireEnv } from "../../src/lib/env"
import { letterId } from "../../src/lib/letter-id"
import { seal } from "../../src/lib/seal"
import { queueMessage } from "../../src/messaging/queue"
import { privacyOf } from "../../src/privacy/consent"
import { eraseCustomer } from "../../src/privacy/erase"
import { CURRENT_NOTICE } from "../../src/privacy/notice"
import { newEmail, newPhone } from "../helpers/login"
import { buy, fullCart } from "../helpers/orders"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, logIn, address, shop } = shopVisitors(api, getContainer)

    async function logInWith(email: string) {
      const account = await accountOf(getContainer(), { channel: "email", to: email })
      const token = await openSession(getContainer(), account)
      return {
        id: account.customer_id,
        identity: account.auth_identity_id,
        email,
        headers: { authorization: `Bearer ${token}` },
      }
    }

    async function deliver(orderId: string) {
      const items = await sql<{ id: string }>(
        "select item_id as id from order_item where order_id = ?",
        [orderId],
      )
      const [place] = await sql<{ id: string }>("select id from stock_location limit 1")
      const { result } = await createOrderFulfillmentWorkflow(getContainer()).run({
        input: {
          order_id: orderId,
          location_id: place?.id as string,
          items: items.map(({ id }) => ({ id, quantity: 1 })),
        },
      })
      await markOrderFulfillmentAsDeliveredWorkflow(getContainer()).run({
        input: { orderId, fulfillmentId: result.id },
      })
    }

    async function erase(me: { id: string; email: string }) {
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
      await eraseCustomer(getContainer(), id)
      const [row] = await sql<{ status: string }>(
        "select status from erasure_request where id = ?",
        [id],
      )
      expect(row?.status).toBe("done")
    }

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

    it("P1: deletion also empties the payment session that the real checkout makes", async () => {
      const me = await logIn()
      const secret = "Zarina-Payment-Copy"
      const home = { ...address(), first_name: secret }
      await send("POST /store/customers/me", me.headers, { first_name: secret })
      await send("POST /store/customers/me/addresses", me.headers, home)
      const cart = await fullCart(getContainer(), shop(), {
        customer_id: me.id,
        email: me.email,
        address: home,
      })
      // The route the storefront uses (sdk.store.payment.initiatePaymentSession). The helper skips the customer.
      const paid = await send(
        `POST /store/payment-collections/${cart.collectionId}/payment-sessions`,
        me.headers,
        { provider_id: "pp_system_default" },
      )
      expect(paid.status).toBe(200)
      const done = await send(`POST /store/carts/${cart.cartId}/complete`, me.headers, {})
      expect(done.data.type).toBe("order")
      await deliver(done.data.order.id)
      await erase(me)
      // Accepted in ADR 0017: Medusa's log of finished checkouts (3 days)
      const left = await tablesWith([me.email, secret])
      expect(left.filter((name) => name !== "workflow_execution")).toEqual([])
    })

    it("P2: marketing agreed to as a guest can be withdrawn after logging in with that email", async () => {
      const email = newEmail()
      const cart = await fullCart(getContainer(), shop(), { email, address: address() })
      const ticked = await send(
        `POST /store/carts/${cart.cartId}/consent`,
        {},
        { marketing_email: true, notice_version: CURRENT_NOTICE },
      )
      expect(ticked.status).toBe(200)

      const me = await logInWith(email)
      const off = await send("PUT /store/customers/me/preferences", me.headers, {
        marketing_email: false,
      })
      expect(off.status).toBe(200)
      // The newest choice of every customer row that has this proven email
      const newest = await sql<{ action: string }>(
        `select distinct on (r.customer_id) r.action from consent_record r
         join customer c on c.id = r.customer_id where c.email = ? and r.purpose = 'marketing_email'
         order by r.customer_id, r.position desc`,
        [email],
      )
      expect(newest.map(({ action }) => action)).not.toContain("given")
    })

    it("P3: a stranger can't agree to marketing for somebody else's email", async () => {
      const victim = newEmail()
      const { data } = await send(
        "POST /store/carts",
        {},
        { region_id: shop().regionId, email: victim },
      )
      await send(
        `POST /store/carts/${data.cart.id}/consent`,
        {},
        { marketing_email: true, notice_version: CURRENT_NOTICE },
      )
      const given = await sql(
        `select 1 from consent_record r join customer c on c.id = r.customer_id
         where c.email = ? and r.action = 'given'`,
        [victim],
      )
      expect(given).toHaveLength(0)
    })

    it("P4: the copy of my data doesn't show a stranger who typed my email by mistake", async () => {
      const mine = await logIn()
      const stranger = { ...address(newPhone()), first_name: "Farhan-Stranger", address_1: "221B" }
      await buy(getContainer(), shop(), { email: mine.email, address: stranger })
      const { data } = await send("GET /store/customers/me/export", mine.headers)
      const text = JSON.stringify(data)
      expect({
        name: text.includes("Farhan-Stranger"),
        phone: text.includes(stranger.phone),
      }).toEqual({ name: false, phone: false })
    })

    it("P5: a stranger's guest order with my email can't stop me from deleting my account", async () => {
      const mine = await logIn()
      await buy(getContainer(), shop(), { email: mine.email, address: address(newPhone()) })
      const { data } = await send("GET /store/customers/me/delete-request", mine.headers)
      expect(data.possible).toBe(true)
    })

    it("P6: deletion finds what was bought with the email the customer had before", async () => {
      const before = newEmail()
      const home = { ...address(), first_name: "Kavya-Before" }
      const { orderId } = await buy(getContainer(), shop(), { email: before, address: home })
      await deliver(orderId)
      const me = await logInWith(before)
      const after = newEmail()
      await addContact(getContainer(), me.id, me.identity, { channel: "email", to: after })
      await erase({ id: me.id, email: after })
      const left = await tablesWith([before, "Kavya-Before"])
      expect(left.filter((name) => name !== "workflow_execution")).toEqual([])
    })

    it("P7: deleting my account leaves the messages of the friend I sent a present to alone", async () => {
      const [me, phone] = [await logIn(), newPhone()]
      const note = (key: string) =>
        queueMessage(getContainer(), {
          event: "test",
          channel: "whatsapp",
          to: `+91${phone}`,
          template: "login_code",
          params: { code: "123456", minutes: 5 },
          idempotencyKey: key,
        })
      const friend = await accountOf(getContainer(), { channel: "whatsapp", to: `+91${phone}` })
      const { id } = await note(letterId("test"))
      const { orderId } = await buy(getContainer(), shop(), {
        customer_id: me.id,
        email: me.email,
        address: address(phone),
      })
      await deliver(orderId)
      await erase(me)
      expect(friend.customer_id).not.toBe(me.id)
      const [log] = await sql<{ to: string }>(
        `select to_masked as "to" from message_log where id = ?`,
        [id],
      )
      expect(log?.to).not.toBe("erased")
    })
  },
})
