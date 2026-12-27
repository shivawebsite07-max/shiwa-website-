/// <reference types="jest" />
/**
 * Independent review of Phase 7 (Prompt Book C.5, docs/reviews/phase-7-review.md; ADR 0039). Each test showed a defect; its name says what should
 * be true. All are corrected, and the tests guard the corrections.
 */
import { ApiKeyType, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { syncDispute } from "../../src/disputes/disputes"
import { balanceOf, LedgerService } from "../../src/ledger/service"
import { inTransaction } from "../../src/lib/db"
import { razorpayFrom } from "../../src/lib/razorpay"
import { cancelOrder, confirmCashOrder } from "../../src/orders/cancel"
import returnsJob from "../../src/jobs/returns"
import { startPayment } from "../../src/checkout/start-payment"
import { chooseCredit } from "../../src/checkout/store-credit"
import { computeCheckoutTotals } from "../../src/checkout/totals"
import { checkRefunds, tellOwnerAboutRefunds, workOnRefunds } from "../../src/refunds/due"
import { refundById } from "../../src/refunds/requests"
import { sendRefund, syncRefunds } from "../../src/refunds/send"
import { saveSetting, SETTINGS } from "../../src/settings"
import { workOnReturns } from "../../src/returns/settle"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { giveCredit } from "../helpers/credit"
import { payableCart, stockOf } from "../helpers/holds"
import { IP_HEADER, newEmail, newIp, newPhone } from "../helpers/login"
import { deliver, payFor } from "../helpers/orders"
import { razorpayNow, type FakeDispute } from "../helpers/razorpay"
import { returnTools, statusOf, type Look } from "../helpers/returns"
import { adminHeaders, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const visitors = shopVisitors(api, getContainer)
    const { send, sql, alerts, shop, address, logIn } = visitors
    let asha: Headers
    let ravi: Headers
    beforeEach(async () => {
      asha = (await adminHeaders(getContainer())).headers
      ravi = (await adminHeaders(getContainer())).headers
    })
    const tools = returnTools(visitors, getContainer, () => asha)
    const { paid, delivered, ask, arrived, check, customerPhoto, packedLines } = tools

    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    async function piece(code: string, pricePaise: number): Promise<string> {
      const wanted = sheetProduct(code, { pricePaise, mrpPaise: pricePaise })
      const [id = ""] = await variantIds(getContainer(), await saveProduct(getContainer(), wanted))
      return id
    }
    const paymentOf = async (orderId: string) =>
      (
        await sql<{ id: string; paise: number }>(
          "select payment_id as id, captured_paise::int as paise from payment_balance where order_id = ?",
          [orderId],
        )
      )[0]!
    let keys = 0
    /** Somebody of the staff asks for a refund */
    const refund = (order_id: string, body: object = {}, who = asha) =>
      send("POST /admin/refund-requests", who, {
        key: `review-seven-${(keys += 1)}`,
        order_id,
        type: "goodwill",
        amount_paise: 100_00,
        note: "The parcel came late",
        ...body,
      })
    const act = (id: string, what: string, who = ravi, body: object = {}) =>
      send(`POST /admin/refund-requests/${id}/${what}`, who, body)
    async function goodwill(orderId: string, amount_paise: number, more: object = {}) {
      const { status, data } = await refund(orderId, { amount_paise, ...more })
      expect([status, data.message]).toEqual([200, undefined])
      const { id } = data.refund_request
      expect((await act(id, "approve")).status).toBe(200)
      return id as string
    }
    const requests = () =>
      sql<{ id: string; status: string; reason: string; paise: number; way: string }>(
        "select id, status, reason, amount_paise::int as paise, way from refund_request order by created_at, id",
      )
    const due = () =>
      sql(
        "update refund_request set next_try_at = now() where status in ('approved', 'started', 'failed')",
      )
    const posts = () => razorpayNow().calls.filter((call) => call.endsWith("/refund")).length
    const sync = ({ id }: FakeDispute) =>
      syncDispute(getContainer(), razorpayFrom(process.env)!, id)
    const byShop = { actor: { type: "user", id: "asha" }, code: "by_shop" } as const
    const cancel = (orderId: string) => cancelOrder(getContainer(), orderId, byShop)
    const creditOf = async (headers: Headers) =>
      (await send("GET /store/customers/me/store-credit", headers)).data.store_credit
        .balance_paise as number
    const work = async () => {
      for (let round = 0; round < 3; round += 1) {
        await workOnRefunds(getContainer())
        await workOnReturns(getContainer())
      }
    }
    const alertsAbout = (start: string) =>
      alerts()
        .mock.calls.map(([alert]) => alert as { key: string; title: string; details: string })
        .filter(({ key }) => key.startsWith(start))

    type Wish = {
      line?: number
      quantity?: number
      reason?: string
      outcome: string
      exchange_variant_id?: string
    }
    /** Bought, delivered, sent back and arrived, but not checked yet */
    async function sentBack(
      items: [string, number][],
      wishes: Wish[],
      before?: (orderId: string) => Promise<unknown>,
    ) {
      const person = await logIn()
      const orderId = await paid(person, items)
      await delivered(orderId)
      await before?.(orderId)
      const lines = await packedLines(orderId)
      const answer = await ask(orderId, person.headers, {
        pieces: wishes.map(({ line = 0, ...wish }) => ({
          order_line_id: lines[line]?.id,
          quantity: 1,
          reason: "damaged",
          ...wish,
        })),
        files: [await customerPhoto(orderId, person.headers)],
      })
      if (answer.status !== 201) throw new Error(answer.data.message)
      const [made] = await sql<{ id: string }>("select id from return_request where order_id = ?", [
        orderId,
      ])
      const id = made?.id as string
      await arrived(id)
      return { person, orderId, id, lines }
    }
    const passed = async (
      orderId: string,
      id: string,
      change: (one: Look, at: number) => Look = (one) => one,
    ) => {
      const { status, data } = await check(orderId, id, change)
      if (status !== 200) throw new Error(data.message)
    }
    const returnNow = async (id: string) =>
      (
        await sql<{ status: string; problem: string | null }>(
          "select status, problem from return_request where id = ?",
          [id],
        )
      )[0]

    describe("money", () => {
      it("store credit that was given is counted once: the rest can still go back", async () => {
        const person = await logIn()
        const orderId = await paid(person)
        const { paise } = await paymentOf(orderId)
        await goodwill(orderId, 300_00, { as_store_credit: true })
        const rest = await refund(orderId, { amount_paise: paise - 300_00 })
        expect([rest.status, rest.data.message]).toEqual([200, undefined])
        const more = await refund(orderId, { amount_paise: 1_00 })
        expect(more.status).toBe(400)
      })

      it("store credit was given, then the order is cancelled: everything else goes back", async () => {
        const person = await logIn()
        const orderId = await paid(person)
        const { paise } = await paymentOf(orderId)
        await goodwill(orderId, 300_00, { as_store_credit: true })
        await cancel(orderId)
        const back = (await requests()).filter(({ reason }) => reason === "order_cancelled")
        expect(back.map((one) => one.paise)).toEqual([paise - 300_00])
      })

      it("two people ask for the money of the same piece at the same moment: one request", async () => {
        const other = await piece("SJ-NS-0921", 200_000)
        const orderId = await paid(await logIn(), [
          [shop().variantId, 1],
          [other, 1],
        ])
        await delivered(orderId)
        const [line] = await packedLines(orderId)
        const pieces = [{ order_line_id: line?.id, quantity: 1 }]
        const { fulfilled } = await runConcurrently(4, () =>
          refund(orderId, { type: "partial", amount_paise: undefined, pieces }),
        )
        expect(fulfilled.map(({ status }) => status).sort()).toEqual([200, 400, 400, 400])
        expect(await requests()).toHaveLength(1)
      })

      it("cancelled while a refund still waits for its approval: nothing of the money stays behind", async () => {
        const orderId = await paid()
        const { paise } = await paymentOf(orderId)
        const { data } = await refund(orderId, { amount_paise: 200_00 })
        await cancel(orderId)
        await act(data.refund_request.id, "reject", ravi, { reason: "The order was cancelled" })
        await work()
        const sent = razorpayNow().refunds.reduce((sum, { amount }) => sum + amount, 0)
        expect(sent).toBe(paise)
      })

      it("cancelled while a bank disputes the payment, and the shop wins: then the money goes back", async () => {
        const orderId = await paid()
        const { id, paise } = await paymentOf(orderId)
        const dispute = razorpayNow().dispute(id, paise, { amount_deducted: paise })
        await sync(dispute)
        await cancel(orderId)
        await work()
        expect(posts()).toBe(0)
        Object.assign(dispute, { status: "won", amount_deducted: 0 })
        await sync(dispute)
        await checkRefunds(getContainer())
        await work()
        expect(razorpayNow().refunds.map(({ amount }) => amount)).toEqual([paise])
      })

      it("a refund was on its way when the bank took the money: if it fails, it isn't sent again", async () => {
        const orderId = await paid()
        const { id, paise } = await paymentOf(orderId)
        razorpayNow().refundStatus = "pending"
        await cancel(orderId)
        await workOnRefunds(getContainer())
        expect(await requests()).toMatchObject([{ status: "started" }])
        const dispute = razorpayNow().dispute(id, paise, { status: "lost", amount_deducted: paise })
        await sync(dispute)
        razorpayNow().refunds[0]!.status = "failed"
        await syncRefunds(getContainer(), razorpayFrom(process.env)!, id)
        const before = posts()
        await due()
        await workOnRefunds(getContainer())
        expect(posts()).toBe(before)
        expect(await requests()).toMatchObject([{ status: "failed" }])
      })

      it("a payment that is locked by somebody else never stops the sending of a refund", async () => {
        const orderId = await paid()
        const payment = await paymentOf(orderId)
        await cancel(orderId)
        const [request] = await requests()
        let sending: Promise<unknown> = Promise.resolve()
        await inTransaction(getContainer(), async (tx) => {
          await balanceOf(tx, payment.id, { lock: true })
          sending = sendRefund(getContainer()).catch((error: Error) => error)
          await wait(700)
          await refundById(tx, request?.id as string, { lock: true })
        })
        expect(await sending).toBe(true)
        await due()
        await workOnRefunds(getContainer())
        expect(await requests()).toMatchObject([{ status: "completed" }])
      })

      it("a refund that we had given up is on its way after all, and nothing is left: the hourly check goes on", async () => {
        const orderId = await paid()
        const { id, paise } = await paymentOf(orderId)
        await cancel(orderId)
        razorpayNow().refundStatus = "pending"
        const [request] = await requests()
        await sql(
          "update refund_request set status = 'started', started_at = now(), next_try_at = now() + interval '1 day' where id = ?",
          [request?.id as string],
        )
        await inTransaction(getContainer(), (tx) =>
          LedgerService.holdRefund(tx, { paymentId: id, amountPaise: paise }),
        )
        await inTransaction(getContainer(), (tx) =>
          LedgerService.releaseRefund(tx, { paymentId: id, amountPaise: paise }),
        )
        await sql(
          "update refund_request set status = 'failed', failures = 3, next_try_at = null where id = ?",
          [request?.id as string],
        )
        await sync(razorpayNow().dispute(id, paise))
        razorpayNow().refund(id, paise, { notes: { refund_request_id: request?.id as string } })
        const found = await checkRefunds(getContainer())
        expect(found).toMatchObject({ checked: 1 })
      })
    })

    describe("who decides", () => {
      it("a secret API key isn't a person: nobody approves their own refund with it", async () => {
        const orderId = await paid()
        const { data } = await refund(orderId)
        const [key] = await getContainer()
          .resolve(Modules.API_KEY)
          .createApiKeys([{ title: "Mine", type: ApiKeyType.SECRET, created_by: "asha" }])
        const basic = { authorization: `Basic ${Buffer.from(`${key?.token}:`).toString("base64")}` }
        const answer = await act(data.refund_request.id, "approve", basic)
        expect([401, 403]).toContain(answer.status)
        expect(await requests()).toMatchObject([{ status: "requested" }])
      })

      /** Delivered and paid in cash, with a refund that waits for an account */
      async function cashRefund() {
        const container = getContainer()
        const person = await logIn()
        const cart = await payableCart(
          container,
          shop(),
          [[shop().variantId, 1]],
          address(newPhone()),
          {
            email: person.email,
            customer_id: person.id,
          },
        )
        const ip = newIp()
        const totals = await computeCheckoutTotals(container, cart, { paymentMethod: "cod", ip })
        const started = await startPayment(container, cart, {
          method: "cod",
          seen: totals?.version ?? "",
          ip,
        })
        const orderId = started?.hold.orderId as string
        await confirmCashOrder(container, orderId, {
          actor: { type: "customer" },
          reason: "Button",
        })
        await deliver(container, orderId)
        return { person, orderId, refundId: await goodwill(orderId, 100_00) }
      }
      it("a cash order comes back damaged: money by UPI, and only then the return ends", async () => {
        const container = getContainer()
        const person = await logIn()
        const who = { email: person.email, customer_id: person.id }
        const items: [string, number][] = [[shop().variantId, 1]]
        const cart = await payableCart(container, shop(), items, address(newPhone()), who)
        const ip = newIp()
        const totals = await computeCheckoutTotals(container, cart, { paymentMethod: "cod", ip })
        const seen = totals?.version ?? ""
        const started = await startPayment(container, cart, { method: "cod", seen, ip })
        const orderId = started?.hold.orderId as string
        await confirmCashOrder(container, orderId, {
          actor: { type: "customer" },
          reason: "Button",
        })
        await deliver(container, orderId)
        const [line] = await packedLines(orderId)
        const asked = await ask(orderId, person.headers, {
          pieces: [{ order_line_id: line?.id, quantity: 1, reason: "damaged", outcome: "refund" }],
          files: [await customerPhoto(orderId, person.headers)],
        })
        expect([asked.status, asked.data.message]).toEqual([201, undefined])
        const [made] = await sql<{ id: string }>("select id from return_request")
        const id = made?.id as string
        await arrived(id)
        await passed(orderId, id)
        const [open] = await requests()
        // Everything was our fault: delivery and the fee for cash go back too
        expect(open).toMatchObject({ status: "requested", paise: totals?.grand_total_paise })
        expect((await act(open?.id as string, "approve")).status).toBe(200)
        await work()
        expect(await returnNow(id)).toEqual({ status: "checked", problem: null })
        const refundId = open?.id as string
        const chosen = await send(`POST /store/orders/${orderId}/money-back`, person.headers, {
          refund_id: refundId,
          ...upi("Asha Kumari"),
        })
        expect(chosen.status).toBe(200)
        await send(`GET /admin/refund-requests/${refundId}/account`, asha)
        expect((await act(refundId, "account/check", asha, { matches: true })).status).toBe(200)
        const paidOut = await act(refundId, "paid-out", asha, { utr: "UTR0012345678" })
        expect([paidOut.status, paidOut.data.message]).toEqual([200, undefined])
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await statusOf(container, orderId)).toBe("refunded")
        expect(await sql("select 1 from payout_account")).toHaveLength(0)
      })

      it("paid in two ways, and one half can't be sent: only that half becomes something else", async () => {
        const container = getContainer()
        const person = await logIn()
        await giveCredit(container, person.id, 400_00)
        const who = { email: person.email, customer_id: person.id }
        const cart = await payableCart(container, shop(), [[shop().variantId, 1]], address(), who)
        await inTransaction(container, (tx) => chooseCredit(tx, cart, true))
        const { orderId } = await payFor(container, cart)
        const [all] = await sql<{ paise: number }>(
          "select sum(captured_paise)::int as paise from payment_balance where order_id = ?",
          [orderId],
        )
        await delivered(orderId)
        const [line] = await packedLines(orderId)
        await ask(orderId, person.headers, {
          pieces: [
            { order_line_id: line?.id, quantity: 1, reason: "damaged", outcome: "store_credit" },
          ],
          files: [await customerPhoto(orderId, person.headers)],
        })
        const [made] = await sql<{ id: string }>("select id from return_request")
        const id = made?.id as string
        // They want the money after all, as long as nothing was asked for
        await arrived(id)
        await sql("update return_piece set outcome = 'refund' where return_id = ?", [id])
        await passed(orderId, id)
        const [first] = await sql<{ id: string }>(
          "select id from refund_request where part_of is null",
        )
        razorpayNow().refundStatus = "failed"
        expect((await act(first?.id as string, "approve")).status).toBe(200)
        await work()
        expect(await creditOf(person.headers)).toBe(400_00)
        const half = (await requests()).find(({ status }) => status === "failed")
        const reason = "The bank account is closed"
        expect((await act(half?.id as string, "reject", asha, { reason })).status).toBe(200)
        await work()
        expect(await returnNow(id)).toEqual({ status: "checked", problem: "refund_refused" })
        const [back] = await sql<{ id: string }>("select id from return_piece")
        const change = (outcome: string) =>
          send(`POST /admin/return-requests/${id}/outcome`, asha, {
            pieces: [{ id: back?.id, outcome }],
          })
        // A free replacement on top of the half that they have would be too much
        const no = await change("exchange")
        expect([no.status, no.data.message]).toEqual([
          400,
          expect.stringContaining("has gone back already"),
        ])
        const yes = await change("store_credit")
        expect([yes.status, yes.data.message]).toEqual([200, undefined])
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await creditOf(person.headers)).toBe(all?.paise)
      })

      it("paid with store credit and online, then damaged: each part goes back where it came from", async () => {
        const container = getContainer()
        const person = await logIn()
        await giveCredit(container, person.id, 400_00)
        const who = { email: person.email, customer_id: person.id }
        const cart = await payableCart(container, shop(), [[shop().variantId, 1]], address(), who)
        await inTransaction(container, (tx) => chooseCredit(tx, cart, true))
        const { orderId, paymentId } = await payFor(container, cart)
        expect(await creditOf(person.headers)).toBe(0)
        await delivered(orderId)
        const [line] = await packedLines(orderId)
        await ask(orderId, person.headers, {
          pieces: [{ order_line_id: line?.id, quantity: 1, reason: "damaged", outcome: "refund" }],
          files: [await customerPhoto(orderId, person.headers)],
        })
        const [made] = await sql<{ id: string }>("select id from return_request")
        const id = made?.id as string
        await arrived(id)
        await passed(orderId, id)
        const [first] = await sql<{ id: string }>(
          "select id from refund_request where part_of is null",
        )
        expect((await act(first?.id as string, "approve")).status).toBe(200)
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await creditOf(person.headers)).toBe(400_00)
        const [online] = await sql<{ left: number }>(
          "select (captured_paise - refunded_paise)::int as left from payment_balance where payment_id = ?",
          [paymentId],
        )
        expect(online?.left).toBe(0)
      })

      const upi = (name: string) => ({
        way: "upi",
        name,
        upi_id: `${name.split(" ")[0]?.toLowerCase()}@okaxis`,
      })

      it("only an account that the owner has seen can be marked as checked", async () => {
        const { person, orderId, refundId } = await cashRefund()
        const choose = (name: string) =>
          send(`POST /store/orders/${orderId}/money-back`, person.headers, {
            refund_id: refundId,
            ...upi(name),
          })
        expect((await choose("Asha Kumari")).status).toBe(200)
        const seen = await send(`GET /admin/refund-requests/${refundId}/account`, asha)
        expect(JSON.stringify(seen.data)).toContain("Asha Kumari")
        // Before the owner taps "matches", the customer enters another account
        expect((await choose("Ravi Sharma")).status).toBe(200)
        const matches = () => act(refundId, "account/check", asha, { matches: true })
        expect((await matches()).status).toBe(400)
        await send(`GET /admin/refund-requests/${refundId}/account`, asha)
        expect((await matches()).status).toBe(200)
      })

      it("changing the account again and again doesn't flood the owner's phone", async () => {
        const { person, orderId, refundId } = await cashRefund()
        const from = { ...person.headers, [IP_HEADER]: newIp() }
        const answers: number[] = []
        for (let time = 0; time < 40; time += 1) {
          const { status } = await send(`POST /store/orders/${orderId}/money-back`, from, {
            refund_id: refundId,
            ...upi("Asha Kumari"),
          })
          answers.push(status)
        }
        expect(answers).toContain(429)
        expect(new Set(alertsAbout("refund:account").map(({ key }) => key)).size).toBe(1)
      })

      it("a refund of the same amount was made in Razorpay's dashboard: the owner is warned not to approve it as well", async () => {
        const orderId = await paid()
        const { id } = await paymentOf(orderId)
        const { data } = await refund(orderId, { amount_paise: 100_00 })
        razorpayNow().refund(id, 100_00)
        await syncRefunds(getContainer(), razorpayFrom(process.env)!, id)
        const [alert] = alertsAbout("refund:foreign")
        expect(alert?.details).toContain(data.refund_request.id)
      })
    })

    describe("returns", () => {
      it("goodwill was paid before, then the only piece comes back: the customer gets the rest, and the return ends", async () => {
        const { orderId, id } = await sentBack(
          [[shop().variantId, 1]],
          [{ outcome: "refund" }],
          (order) => goodwill(order, 100_00),
        )
        const { paise } = await paymentOf(orderId)
        await passed(orderId, id)
        await work()
        const open = (await requests()).find(({ reason }) => reason === "returned")
        expect(open).toMatchObject({ status: "requested", paise: paise - 100_00 })
        expect((await act(open?.id as string, "approve")).status).toBe(200)
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await statusOf(getContainer(), orderId)).toBe("refunded")
        expect(razorpayNow().refunds.reduce((sum, { amount }) => sum + amount, 0)).toBe(paise)
      })

      it("goodwill was paid before, then the damaged piece is replaced: the replacement is still free", async () => {
        const { person, orderId, id } = await sentBack(
          [[shop().variantId, 1]],
          [{ outcome: "exchange" }],
          (order) => goodwill(order, 100_00),
        )
        await passed(orderId, id)
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await statusOf(getContainer(), orderId)).toBe("exchanged")
        expect(await creditOf(person.headers)).toBe(0)
      })

      it("a cheap piece passes and the pickup costs more than it is worth: the return ends, and the customer hears it", async () => {
        const cheap = await piece("SJ-NS-0922", 90_00)
        const { person, orderId, id } = await sentBack(
          [[cheap, 2]],
          [{ outcome: "store_credit", reason: "not_liked", quantity: 2 }],
        )
        await passed(orderId, id, (one, at) => (at === 1 ? { ...one, photos_match: false } : one))
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await requests()).toEqual([])
        expect(await creditOf(person.headers)).toBe(0)
        const told = await sql<{ template: string }>(
          "select template from message_log where template = 'return_result' and channel = 'email'",
        )
        // One about the piece that didn't pass, one about the fee
        expect(told).toHaveLength(2)
      })

      it("the server stops between the check and the credit: the minute job gives it", async () => {
        const { person, orderId, id } = await sentBack(
          [[shop().variantId, 1]],
          [{ outcome: "store_credit" }],
        )
        const stop = jest
          .spyOn(LedgerService, "issueCredit")
          .mockRejectedValueOnce(new Error("The server stops"))
        await passed(orderId, id)
        stop.mockRestore()
        expect(await creditOf(person.headers)).toBe(0)
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await creditOf(person.headers)).toBeGreaterThan(0)
      })

      it("three pieces of one line that can't be divided evenly: two replacements are free, to the paisa", async () => {
        // Together below the limit, so the check itself approves the credit
        const small = await piece("SJ-NS-0923", 500_00)
        const { person, orderId, id } = await sentBack(
          [[small, 3]],
          [{ outcome: "exchange", quantity: 2 }, { outcome: "refund" }],
        )
        const [uneven] = await sql<{ count: number }>(
          "select count(distinct value_paise)::int as count from return_piece where return_id = ?",
          [id],
        )
        expect(uneven?.count).toBe(2)
        await passed(orderId, id)
        await work()
        const [exchange] = await sql<{ status: string }>(
          "select status from return_exchange where return_id = ?",
          [id],
        )
        expect(exchange).toEqual({ status: "ordered" })
        expect(await creditOf(person.headers)).toBe(0)
      })

      it("a good piece whose way back into the stock failed is put back later", async () => {
        const { orderId, id } = await sentBack([[shop().variantId, 1]], [{ outcome: "refund" }])
        const { stocked } = await stockOf(getContainer(), shop().variantId)
        const inventory = getContainer().resolve(Modules.INVENTORY)
        const broken = jest
          .spyOn(inventory, "adjustInventory")
          .mockRejectedValueOnce(new Error("No answer"))
        await passed(orderId, id, (one) => ({ ...one, restock: true }))
        expect(broken).toHaveBeenCalledTimes(1)
        expect((await stockOf(getContainer(), shop().variantId)).stocked).toBe(stocked)
        await returnsJob(getContainer())
        await returnsJob(getContainer())
        expect((await stockOf(getContainer(), shop().variantId)).stocked).toBe(stocked + 1)
      })

      it("a piece that is on its way back can't be paid back by the staff as well", async () => {
        const { orderId, id, lines } = await sentBack(
          [[shop().variantId, 1]],
          [{ outcome: "refund" }],
        )
        const pieces = [{ order_line_id: lines[0]?.id, quantity: 1 }]
        const twice = await refund(orderId, { type: "partial", amount_paise: undefined, pieces })
        expect(twice.status).toBe(400)
        await passed(orderId, id)
        expect(await returnNow(id)).toEqual({ status: "checked", problem: null })
      })

      it("the bank disputes the payment while the piece is checked: nothing is lost, it goes on afterwards", async () => {
        const { orderId, id } = await sentBack([[shop().variantId, 1]], [{ outcome: "refund" }])
        const payment = await paymentOf(orderId)
        const dispute = razorpayNow().dispute(payment.id, payment.paise, {
          amount_deducted: payment.paise,
        })
        await sync(dispute)
        await passed(orderId, id)
        await work()
        expect(await returnNow(id)).toEqual({ status: "checked", problem: null })
        Object.assign(dispute, { status: "won", amount_deducted: 0 })
        await sync(dispute)
        await work()
        expect(await requests()).toMatchObject([{ status: "requested", paise: payment.paise }])
      })

      it("one part is refused after the other was given: the staff can still choose something else for it", async () => {
        const other = await piece("SJ-NS-0924", 300_00)
        const { person, orderId, id } = await sentBack(
          [
            [shop().variantId, 1],
            [other, 1],
          ],
          [
            { line: 0, outcome: "refund" },
            { line: 1, outcome: "store_credit" },
          ],
        )
        const pieces = await sql<{ id: string; outcome: string; value: number }>(
          "select id, outcome, value_paise as value from return_piece where return_id = ?",
          [id],
        )
        await passed(orderId, id)
        await work()
        const given = await creditOf(person.headers)
        expect(given).toBe(pieces.find(({ outcome }) => outcome === "store_credit")?.value)
        const money = (await requests()).find(({ status }) => status === "requested")
        const reason = "The customer wants store credit after all"
        expect((await act(money?.id as string, "reject", ravi, { reason })).status).toBe(200)
        await work()
        expect(await returnNow(id)).toEqual({ status: "checked", problem: "refund_refused" })
        const change = (outcome: string, wanted: string) =>
          send(`POST /admin/return-requests/${id}/outcome`, asha, {
            pieces: [{ id: pieces.find((one) => one.outcome === wanted)?.id, outcome }],
          })
        // What was given stays as it is
        expect((await change("refund", "store_credit")).status).toBe(400)
        const changed = await change("store_credit", "refund")
        expect([changed.status, changed.data.message]).toEqual([200, undefined])
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        // The whole order was our fault, so its delivery is in it as well
        expect(await creditOf(person.headers)).toBe((await paymentOf(orderId)).paise)
      })

      it("the replacement of one piece is sent although the money for the other one was refused", async () => {
        const other = await piece("SJ-NS-0925", 300_00)
        const { orderId, id } = await sentBack(
          [
            [shop().variantId, 1],
            [other, 1],
          ],
          [
            { line: 0, outcome: "refund" },
            { line: 1, outcome: "exchange" },
          ],
        )
        await passed(orderId, id)
        const money = (await requests()).find(({ way }) => way === "original")
        const reason = "The photos must be looked at again"
        expect((await act(money?.id as string, "reject", ravi, { reason })).status).toBe(200)
        await work()
        expect(await sql("select status from return_exchange where return_id = ?", [id])).toEqual([
          { status: "ordered" },
        ])
        const [first] = await sql<{ id: string }>(
          "select id from return_piece where return_id = ? and outcome = 'refund'",
          [id],
        )
        const again = await send(`POST /admin/return-requests/${id}/outcome`, asha, {
          pieces: [{ id: first?.id, outcome: "refund" }],
        })
        expect([again.status, again.data.message]).toEqual([200, undefined])
        const asked = (await requests()).find(({ status }) => status === "requested")
        expect((await act(asked?.id as string, "approve")).status).toBe(200)
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await statusOf(getContainer(), orderId)).toBe("refunded")
      })

      it("goodwill that isn't decided yet: the return waits for it, so the customer never gets too little", async () => {
        const { orderId, id } = await sentBack(
          [[shop().variantId, 1]],
          [{ outcome: "refund" }],
          (order) => refund(order, { amount_paise: 100_00 }),
        )
        const { paise } = await paymentOf(orderId)
        await passed(orderId, id)
        await work()
        const [gift] = await requests()
        const reason = "The piece came back anyway"
        expect((await act(gift?.id as string, "reject", ravi, { reason })).status).toBe(200)
        await work()
        expect((await requests()).filter((one) => one.reason === "returned")).toMatchObject([
          { status: "requested", paise },
        ])
      })

      it("two pieces come back one after the other: together exactly what was paid for them", async () => {
        const person = await logIn()
        const orderId = await paid(person, [[shop().variantId, 2]])
        await delivered(orderId)
        const [line] = await packedLines(orderId)
        for (const round of [1, 2]) {
          const { status, data } = await ask(orderId, person.headers, {
            pieces: [
              { order_line_id: line?.id, quantity: 1, reason: "damaged", outcome: "refund" },
            ],
            files: [await customerPhoto(orderId, person.headers)],
          })
          expect([status, data.message]).toEqual([201, undefined])
          const [made] = await sql<{ id: string }>(
            "select id from return_request where order_id = ? and status = 'requested'",
            [orderId],
          )
          await arrived(made?.id as string)
          const used = round - 1
          await passed(orderId, made?.id as string, (one) => ({
            ...one,
            tag_number: line?.tags[used]?.tag ?? null,
          }))
          const open = (await requests()).find((one) => one.status === "requested")
          expect((await act(open?.id as string, "approve")).status).toBe(200)
          await work()
          expect(await statusOf(getContainer(), orderId)).toBe("refunded")
        }
        const sent = razorpayNow().refunds.reduce((sum, { amount }) => sum + amount, 0)
        expect(sent).toBe(line?.to_pay_paise)
      })

      it("the checkout is closed for an hour: the replacement is ordered as soon as it is open again", async () => {
        const { orderId, id } = await sentBack([[shop().variantId, 1]], [{ outcome: "exchange" }])
        const pause = (checkout_paused: boolean) =>
          saveSetting(
            getContainer(),
            "switches",
            { ...SETTINGS.switches.parse({}), checkout_paused },
            "test",
          )
        await pause(true)
        await passed(orderId, id)
        await work()
        expect(await returnNow(id)).toEqual({ status: "checked", problem: null })
        await pause(false)
        await work()
        expect(await returnNow(id)).toEqual({ status: "settled", problem: null })
        expect(await statusOf(getContainer(), orderId)).toBe("exchanged")
      })
    })

    it("a cancelled order whose money didn't all go back is in the owner's daily list", async () => {
      const orderId = await paid()
      const { data } = await refund(orderId, { amount_paise: 200_00 })
      const { id } = data.refund_request
      expect((await act(id, "approve")).status).toBe(200)
      await cancel(orderId)
      // Razorpay never sends the first one, and somebody gives it up
      await sql("update refund_request set status = 'started', started_at = now() where id = ?", [
        id,
      ])
      await sql(
        "update refund_request set status = 'failed', failures = 3, next_try_at = null where id = ?",
        [id],
      )
      expect((await act(id, "reject", ravi, { reason: "It never worked" })).status).toBe(200)
      await work()
      await checkRefunds(getContainer())
      await tellOwnerAboutRefunds(getContainer())
      const [list] = alertsAbout("refunds:day")
      expect(list?.details).toMatch(/Cancelled orders.*: 1, ₹200/)
    })
  },
})
