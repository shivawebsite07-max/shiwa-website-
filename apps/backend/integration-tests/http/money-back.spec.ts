/// <reference types="jest" />
/** Money back for cash orders, and for orders that were paid in two ways (Task 7.3; RX-05; PRD §11, §19; decision 10; docs/adr/0036). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { startPayment } from "../../src/checkout/start-payment"
import { computeCheckoutTotals } from "../../src/checkout/totals"
import { chooseCredit } from "../../src/checkout/store-credit"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { TEMPLATES } from "../../src/messaging/templates"
import { confirmCashOrder } from "../../src/orders/cancel"
import { forgetPaidAccounts } from "../../src/refunds/payout-account"
import { workOnRefunds } from "../../src/refunds/due"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { giveCredit } from "../helpers/credit"
import { payableCart } from "../helpers/holds"
import { newEmail, newIp, newPhone } from "../helpers/login"
import { deliver, payFor } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { adminHeaders, refusal } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

const BANK = {
  way: "bank",
  name: "Asha Kumari",
  account_number: "0012 3456 7890",
  ifsc: "hdfc0001234",
}
const UPI = { way: "upi", name: "Asha Kumari", upi_id: "Asha.K@okaxis" }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, address, shop, logIn, alerts } = shopVisitors(api, getContainer)
    let owner: Headers
    let second: Headers
    let said: jest.SpyInstance
    beforeEach(async () => {
      owner = (await adminHeaders(getContainer())).headers
      second = (await adminHeaders(getContainer())).headers
      said = jest.spyOn(TEMPLATES.refund_processed.params, "safeParse")
    })

    type Who = { id?: string; email: string }
    const cartOf = ({ id, email }: Who, quantity = 1) => {
      const who = { email, ...(id ? { customer_id: id } : {}) }
      const pieces: [string, number][] = [[shop().variantId, quantity]]
      return payableCart(getContainer(), shop(), pieces, address(newPhone()), who)
    }
    /** Ordered, confirmed and delivered: the courier has the cash */
    async function cashOrder(who: Who = { email: newEmail() }) {
      const container = getContainer()
      const cart = await cartOf(who)
      const ip = newIp()
      const totals = await computeCheckoutTotals(container, cart, { paymentMethod: "cod", ip })
      const started = await startPayment(container, cart, {
        method: "cod",
        seen: totals?.version ?? "",
        ip,
      })
      const orderId = started?.hold.orderId as string
      await confirmCashOrder(container, orderId, { actor: { type: "customer" }, reason: "Button" })
      await deliver(container, orderId)
      const access = await send(`POST /store/carts/${cart}/order-access`)
      const guest: Headers = { "x-order-token": String(access.data.token) }
      return { orderId, guest, paise: totals?.grand_total_paise as number }
    }
    let keys = 0
    const ask = (order_id: string, amount_paise: number, more: object = {}) =>
      send("POST /admin/refund-requests", owner, {
        key: `money-back-${(keys += 1)}`,
        order_id,
        type: "goodwill",
        amount_paise,
        note: "The clasp was loose",
        ...more,
      })
    const act = (id: string, what: string, who = second, body: object = {}) =>
      send(`POST /admin/refund-requests/${id}/${what}`, who, body)
    /** Asked for by one person, approved by another */
    async function approved(orderId: string, paise: number): Promise<string> {
      const { data, status } = await ask(orderId, paise)
      expect([status, data.message]).toEqual([200, undefined])
      const { id } = data.refund_request
      expect((await act(id, "approve")).status).toBe(200)
      return id
    }
    const seen = async (orderId: string, who: Headers) =>
      (await send(`GET /store/orders/${orderId}/money-back`, who)).data.refunds
    const choose = (orderId: string, who: Headers, refund_id: string, body: object) =>
      send(`POST /store/orders/${orderId}/money-back`, who, { refund_id, ...body })
    const accounts = () => sql<Record<string, string>>("select * from payout_account")
    const back = async (orderId: string) =>
      (
        await sql(
          "select sum(refunded_paise)::int as refunded, sum(credited_paise)::int as credited from payment_balance where order_id = ?",
          [orderId],
        )
      )[0]

    it("bank account: encrypted, shown in part, checked and paid by the owner, then deleted", async () => {
      const { orderId, guest, paise } = await cashOrder()
      const { data } = await ask(orderId, 100_00)
      const { id } = data.refund_request
      expect(await seen(orderId, guest)).toMatchObject([
        { state: "being_checked", choices: [], amount_paise: 100_00 },
      ])
      expect((await choose(orderId, guest, id, BANK)).status).toBe(400)
      await act(id, "approve")
      expect(await seen(orderId, guest)).toMatchObject([
        { id, state: "choose", way: null, choices: ["store_credit", "upi", "bank"], account: null },
      ])

      for (const wrong of [
        { ...BANK, ifsc: "HDFC1001234" },
        { ...BANK, account_number: "12AB" },
        { ...BANK, name: "9876543210" },
        { ...UPI, upi_id: "asha" },
        { ...UPI, account_number: "001234567890" },
        { way: "cheque" },
      ]) {
        expect((await choose(orderId, guest, id, wrong)).status).toBe(400)
      }
      const given = await choose(orderId, guest, id, BANK)
      expect(given.data.refunds).toMatchObject([
        { state: "on_its_way", way: "bank", account: "HDFC ••••7890" },
      ])
      const [stored] = await accounts()
      expect(JSON.stringify(stored)).not.toMatch(/001234567890|HDFC0001234|Asha/)

      // The alert and the lists name no account; the full one is for the owner, and noted
      const alert = alerts()
        .mock.calls.map(([one]) => JSON.stringify(one))
        .join("\n")
      expect(alert).toContain("Please send ₹100 back")
      expect(alert).not.toMatch(/7890|HDFC|Asha/)
      const list = await send("GET /admin/refund-requests", owner)
      expect(JSON.stringify(list.data)).not.toMatch(/001234567890|HDFC0001234|Asha Kumari/)
      const full = await send(`GET /admin/refund-requests/${id}/account`, owner)
      expect(full.data.account).toEqual({
        way: "bank",
        name: "Asha Kumari",
        account_number: "001234567890",
        ifsc: "HDFC0001234",
        checked: false,
        name_at_bank: null,
      })
      expect((await accounts())[0]).toMatchObject({ shown_by: expect.any(String) })

      // First the name, then the money
      expect((await act(id, "paid-out", owner, { utr: "AXIS12345678" })).status).toBe(400)
      expect((await act(id, "account/check", owner, { matches: true })).status).toBe(200)
      expect((await choose(orderId, guest, id, UPI)).status).toBe(400)
      expect((await act(id, "paid-out", owner, { utr: "no" })).status).toBe(400)
      const paid = await runConcurrently(3, () =>
        act(id, "paid-out", owner, { utr: "axis12345678" }),
      )
      expect(paid.fulfilled.map(({ status }) => status)).toEqual([200, 200, 200])
      expect(await accounts()).toEqual([])
      expect(
        await sql(
          "select status, utr, way, payout_checked_by is not null as checked from refund_request",
        ),
      ).toEqual([{ status: "completed", utr: "AXIS12345678", way: "bank", checked: true }])
      expect(
        await sql(
          "select amount_paise::int as paise, reference from money_ledger where type = 'refund'",
        ),
      ).toEqual([{ paise: 100_00, reference: "AXIS12345678" }])
      expect(await back(orderId)).toEqual({ refunded: 100_00, credited: 0 })
      await workOnRefunds(getContainer())
      expect(said.mock.calls.map(([params]) => params)).toContainEqual(
        expect.objectContaining({ to: "bank", reference: "AXIS12345678" }),
      )
      expect(await seen(orderId, guest)).toMatchObject([
        { state: "done", choices: [], account: null },
      ])
      expect(razorpayNow().calls).toEqual([])

      // The same number can't pay for another refund, and never more than was paid
      const next = await approved(orderId, 50_00)
      await choose(orderId, guest, next, UPI)
      await act(next, "account/check", owner, { matches: true })
      expect((await act(next, "paid-out", owner, { utr: "AXIS12345678" })).status).toBe(400)
      expect(await accounts()).toHaveLength(1)
      expect((await ask(orderId, paise)).status).toBe(400)
    })

    it("the name doesn't match: the account is deleted, and the customer is asked again", async () => {
      const { orderId, guest } = await cashOrder()
      const id = await approved(orderId, 100_00)
      expect((await act(id, "account/check", owner, { matches: true })).status).toBe(400)
      const { data } = await choose(orderId, guest, id, UPI)
      expect(data.refunds).toMatchObject([{ way: "upi", account: "as*****@okaxis" }])
      expect((await act(id, "account/check", owner, { matches: false })).status).toBe(200)
      expect(await accounts()).toEqual([])
      expect(await seen(orderId, guest)).toMatchObject([{ state: "choose", way: null }])
      // Leftovers of a finished refund are deleted at night too
      await choose(orderId, guest, id, UPI)
      expect(await forgetPaidAccounts(sqlFrom(getContainer()))).toBe(0)
      await sql("alter table refund_request disable trigger user")
      await sql("update refund_request set way = null")
      await sql("alter table refund_request enable trigger user")
      expect(await forgetPaidAccounts(sqlFrom(getContainer()))).toBe(1)
    })

    it("store credit: at once, once, and only with an account", async () => {
      const person = await logIn()
      const byGuest = await cashOrder()
      const theirs = await approved(byGuest.orderId, 100_00)
      const credit = { way: "store_credit" }
      const asGuest = await choose(byGuest.orderId, byGuest.guest, theirs, credit)
      expect([asGuest.status, asGuest.data.type]).toEqual([401, "login_needed"])
      // The guest logs in, and still has the pass of the order
      const newcomer = await logIn()
      const both = { ...byGuest.guest, ...newcomer.headers }
      expect((await choose(byGuest.orderId, both, theirs, credit)).status).toBe(200)

      const { orderId } = await cashOrder(person)
      const id = await approved(orderId, 100_00)
      await choose(orderId, person.headers, id, BANK)
      const taps = await runConcurrently(3, () =>
        choose(orderId, person.headers, id, { way: "store_credit" }),
      )
      expect(taps.fulfilled.map(({ status }) => status)).toEqual([200, 200, 200])
      expect(await accounts()).toEqual([])
      const { data } = await send("GET /store/customers/me/store-credit", person.headers)
      expect(data.store_credit).toMatchObject({ balance_paise: 100_00 })
      expect(await back(orderId)).toEqual({ refunded: 0, credited: 100_00 })
      await workOnRefunds(getContainer())
      expect(said.mock.calls.map(([params]) => params)).toContainEqual(
        expect.objectContaining({ to: "store_credit", amount_paise: 100_00 }),
      )
      expect((await choose(orderId, person.headers, id, UPI)).status).toBe(400)
      const change = sql("update refund_request set way = 'upi', credit_customer_id = null")
      expect(await refusal(change)).toBeTruthy()
    })

    it("other people's refunds don't exist, and an online payment has no choice", async () => {
      const mine = await cashOrder()
      const other = await cashOrder()
      const id = await approved(mine.orderId, 100_00)
      expect((await choose(other.orderId, other.guest, id, UPI)).status).toBe(404)
      expect((await choose(mine.orderId, other.guest, id, UPI)).status).toBe(404)
      expect((await send(`GET /store/orders/${mine.orderId}/money-back`)).status).toBe(404)
      expect(await seen(other.orderId, other.guest)).toEqual([])
      expect((await act("rreq_none", "account/check", owner, { matches: true })).status).toBe(404)
      expect((await send(`GET /admin/refund-requests/${id}/account`, owner)).status).toBe(404)

      const person = await logIn()
      const { orderId } = await payFor(getContainer(), await cartOf(person))
      const online = await approved(orderId, 100_00)
      expect(await seen(orderId, person.headers)).toMatchObject([
        { state: "on_its_way", way: "original", choices: [] },
      ])
      expect((await choose(orderId, person.headers, online, UPI)).status).toBe(400)
      expect((await act(online, "paid-out", owner, { utr: "AXIS12345678" })).status).toBe(400)

      // Staff can give store credit instead, for example when a bank account is closed. Not to a guest
      const asCredit = { as_store_credit: true }
      expect((await ask(mine.orderId, 50_00, asCredit)).status).toBe(400)
      const { refund_request: instead } = (await ask(orderId, 50_00, asCredit)).data
      await act(instead.id, "approve")
      expect(await seen(orderId, person.headers)).toContainEqual(
        expect.objectContaining({ id: instead.id, state: "done", way: "store_credit" }),
      )
    })

    it("paid in two ways: one decision, first the credit comes back, then the money", async () => {
      const person = await logIn()
      await giveCredit(getContainer(), person.id, 200_00)
      const cart = await cartOf(person)
      await inTransaction(getContainer(), (tx) => chooseCredit(tx, cart, true))
      const { orderId } = await payFor(getContainer(), cart)
      const { data } = await ask(orderId, 300_00)
      const { id } = data.refund_request
      const parts = () =>
        sql(
          "select way, amount_paise::int as paise, status, approval, part_of from refund_request order by created_at, part_of nulls first, id",
        )
      expect(await parts()).toMatchObject([
        { way: "store_credit", paise: 200_00, status: "requested", part_of: null },
        { way: "original", paise: 100_00, status: "requested", part_of: id },
      ])
      const [part] = await sql<{ id: string }>("select id from refund_request where part_of = ?", [
        id,
      ])
      expect((await act(part?.id as string, "approve")).status).toBe(400)
      expect((await act(id, "approve", owner)).status).toBe(400)
      expect((await act(id, "approve")).status).toBe(200)
      await workOnRefunds(getContainer())
      expect(await parts()).toMatchObject([{ status: "completed" }, { status: "completed" }])
      expect(razorpayNow().refunds).toMatchObject([{ amount: 100_00 }])
      expect(await back(orderId)).toEqual({ refunded: 100_00, credited: 200_00 })

      // Refused: both parts
      const no = (await ask(orderId, 50_00)).data.refund_request
      expect((await act(no.id, "reject", second, { reason: "Asked twice" })).status).toBe(200)
      expect((await parts()).at(-1)).toMatchObject({ way: "original", status: "rejected" })
    })
  },
})
