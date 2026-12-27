/// <reference types="jest" />
/** Returns that can't be faked (Task 7.4; RX-01 to RX-06, AD-06, AD-20; Flow E; T18, T19; docs/adr/0037). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { orderAccess } from "../../src/auth/order-access"
import { TEMPLATES } from "../../src/messaging/templates"
import { closeOldOrders, remindOfOpenOrders } from "../../src/orders/close-old"
import { exportData } from "../../src/privacy/export"
import { eraseClosedGuestOrders } from "../../src/privacy/erase"
import { personOf, ordersOf } from "../../src/privacy/person"
import { workOnRefunds } from "../../src/refunds/due"
import { askForReturn, returnsOf } from "../../src/returns/request"
import { workOnReturns } from "../../src/returns/settle"
import { forgetReturnsOf } from "../../src/returns/personal"
import { sqlFrom } from "../../src/lib/db"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { stockOf } from "../helpers/holds"
import { returnTools, statusOf } from "../helpers/returns"
import { adminHeaders, refusal, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

const DAY = 86_400_000

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const visitors = shopVisitors(api, getContainer)
    const { send, sql, alerts, shop, logIn } = visitors
    let staff: Headers
    let results: jest.SpyInstance
    beforeEach(async () => {
      staff = (await adminHeaders(getContainer())).headers
      results = jest.spyOn(TEMPLATES.return_result.params, "safeParse")
    })
    const tools = returnTools(visitors, getContainer, () => staff)
    const { paid, delivered, ask, arrived, check, customerPhoto, packedLines, cleaned } = tools
    const db = () => sqlFrom(getContainer())
    const lineOf = async (orderId: string, at = 0) => (await packedLines(orderId))[at]?.id as string
    const piece = (order_line_id: string, change: object = {}) => ({
      order_line_id,
      quantity: 1,
      reason: "not_liked",
      outcome: "store_credit",
      ...change,
    })
    const step = (id: string, what: string, body: object = {}) =>
      send(`POST /admin/return-requests/${id}/${what}`, staff, body)
    const refunds = () =>
      sql<{ id: string; status: string; way: string; approval: string; paise: number }>(
        "select id, status, way, approval, amount_paise::int as paise from refund_request order by created_at, id",
      )
    const credit = async (headers: Headers) =>
      (await send("GET /store/customers/me/store-credit", headers)).data.store_credit
        .balance_paise as number
    /** A text is checked twice: when it is queued and when it is sent */
    const told = () => [
      ...new Set(results.mock.calls.map(([params]) => (params as { result: string }).result)),
    ]

    /** A delivered order of somebody with an account, and their return of the first piece */
    async function returned(change: object = {}, files = true) {
      const person = await logIn()
      const orderId = await paid(person)
      await delivered(orderId)
      const answer = await ask(orderId, person.headers, {
        pieces: [piece(await lineOf(orderId), change)],
        files: files ? [await customerPhoto(orderId, person.headers)] : [],
        note: "The clasp is broken",
      })
      if (answer.status !== 201) throw new Error(answer.data.message)
      const [made] = await sql<{ id: string }>("select id from return_request where order_id = ?", [
        orderId,
      ])
      return { person, orderId, id: made?.id as string, answer: answer.data }
    }

    it("T18: offered on day 6 and not on day 8; damage only in the first 48 hours and with a photo", async () => {
      const person = await logIn()
      const orderId = await paid(person)
      const route = `GET /store/orders/${orderId}/returns`
      const before = (await send(route, person.headers)).data
      expect(before).toMatchObject({
        can_return: false,
        problem: "This order can be returned after it was delivered.",
        pieces: [],
      })
      await delivered(orderId)
      const line = await lineOf(orderId)
      const now = (await send(route, person.headers)).data
      expect(now).toMatchObject({ can_return: true, problem: null, pickup_fee_paise: 99_00 })
      const possible = (data: {
        pieces: { reasons: { reason: string; outcomes: readonly string[] }[] }[]
      }) =>
        Object.fromEntries(
          data.pieces[0]!.reasons.map(({ reason, outcomes }) => [reason, outcomes.join(" ")]),
        )
      const all = "exchange refund store_credit"
      expect(possible(now)).toEqual({
        damaged: all,
        wrong_item: all,
        quality: all,
        not_liked: "exchange store_credit",
      })

      const day = async (days: number) => {
        const found = await returnsOf(db(), orderId, new Date(Date.now() + days * DAY))
        if (!found) throw new Error("No order")
        return found
      }
      const six = await day(6)
      expect(six.can_return).toBe(true)
      expect(possible(six)).toMatchObject({ damaged: "exchange store_credit" })
      expect(await day(8)).toMatchObject({
        can_return: false,
        problem: "The days for returning this order are over.",
        pieces: [],
      })
      // Whoever asks past the page hears the same
      const container = getContainer()
      const wish = { pieces: [piece(line) as never], files: [] }
      const late = { customerId: person.id, now: new Date(Date.now() + 8 * DAY) }
      expect(await refusal(askForReturn(container, orderId, wish, late))).toContain("are over")
      const refund = { pieces: [piece(line, { reason: "damaged", outcome: "refund" }) as never] }
      const third = { customerId: person.id, now: new Date(Date.now() + 3 * DAY) }
      expect(
        await refusal(askForReturn(container, orderId, { ...refund, files: [] }, third)),
      ).toContain("only go back for pieces that were damaged")

      const damaged = [piece(line, { reason: "damaged", outcome: "refund" })]
      const bare = await ask(orderId, person.headers, { pieces: damaged, files: [] })
      expect([bare.status, bare.data.type]).toEqual([409, "proof_needed"])
      expect(await statusOf(container, orderId)).toBe("delivered")
      expect(await sql("select 1 from return_request")).toHaveLength(0)
    })

    it("RX-02: what can't come back says why, and nobody asks for more than there is, or for somebody else's order", async () => {
      const container = getContainer()
      const earrings = await saveProduct(
        container,
        sheetProduct("SJ-ER-0905", { returnable: false }),
      )
      const [variant = ""] = await variantIds(container, earrings)
      const person = await logIn()
      const orderId = await paid(person, [
        [variant, 1],
        [shop().variantId, 1],
      ])
      await delivered(orderId)
      const { pieces } = (await send(`GET /store/orders/${orderId}/returns`, person.headers)).data
      const about = (variantLine: { reasons: { reason: string; problem: string | null }[] }) =>
        variantLine.reasons.find(({ reason }) => reason === "not_liked")?.problem ?? null
      const problems = pieces.map(about)
      expect(problems.filter(Boolean)).toEqual([expect.stringContaining("hygiene")])
      const [earring, necklace] = [
        problems.findIndex(Boolean),
        problems.findIndex((problem: string | null) => !problem),
      ].map((at) => pieces[at].order_line_id as string)
      const wants = async (
        list: object[],
        headers: Headers = person.headers,
        more: object = {},
      ) => {
        const { status, data } = await ask(orderId, headers, { pieces: list, files: [], ...more })
        return [status, data.type]
      }
      expect(await wants([piece(earring!)])).toEqual([409, "not_possible"])
      expect(await wants([piece(necklace!, { outcome: "refund" })])).toEqual([409, "not_possible"])
      expect(await wants([piece(necklace!, { quantity: 2 })])).toEqual([409, "too_many"])
      expect(await wants([piece(necklace!), piece(necklace!)])).toEqual([409, "too_many"])
      expect(await wants([piece("line_unknown")])).toEqual([400, "invalid_data"])
      expect(await wants([piece(necklace!, { value_paise: 1 })])).toEqual([400, "invalid_data"])
      // An exchange for the same piece only when it was our fault
      expect(await wants([piece(necklace!, { outcome: "exchange" })])).toEqual([
        400,
        "invalid_data",
      ])
      const stranger = await logIn()
      expect((await wants([piece(necklace!)], stranger.headers))[0]).toBe(404)
      expect((await wants([piece(necklace!)], {}))[0]).toBe(404)

      // Two taps at the same moment make one return
      const both = await runConcurrently(3, () => wants([piece(necklace!)]))
      expect(both.fulfilled.map(([status]) => status).sort()).toEqual([201, 409, 409])
      expect(await sql("select number, fee_paise from return_request")).toEqual([
        { number: 1, fee_paise: 99_00 },
      ])
      const past = sql(
        "insert into return_piece (id, return_id, order_id, order_line_id, reason, at_fault, outcome, value_paise) select 'x', return_id, order_id, order_line_id, reason, at_fault, outcome, value_paise from return_piece",
      )
      expect(await refusal(past)).toContain("more pieces than were sent")
      expect(await refusal(sql("delete from return_piece"))).toContain("can not be deleted")
    })

    it("RX-01: a guest can report damage with the pass for the order, but store credit needs an account", async () => {
      const container = getContainer()
      const orderId = await paid()
      await delivered(orderId)
      const guest = { "x-order-token": orderAccess(orderId, 30).token }
      const line = await lineOf(orderId)
      const files = [await customerPhoto(orderId, guest)]
      const wish = (outcome: string) => ({
        pieces: [piece(line, { reason: "wrong_item", outcome })],
        files,
      })
      const credited = await ask(orderId, guest, wish("store_credit"))
      expect([credited.status, credited.data.type]).toEqual([401, "login_needed"])
      const done = await ask(orderId, guest, wish("refund"))
      expect([done.status, done.data.message]).toEqual([201, undefined])
      expect(done.data.returns).toMatchObject([
        { status: "requested", fee_paise: 0, pieces: [{ outcome: "refund" }], exchange: null },
      ])
      expect(done.data.can_return).toBe(false)
      expect(await statusOf(container, orderId)).toBe("return_requested")
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringMatching(/^Return SJ\d+-R1 waits/) }),
      )
    })

    it("AD-06, RX-05: damaged, checked, and paid back only after somebody has approved it", async () => {
      const container = getContainer()
      const { orderId, id, answer, person } = await returned({
        reason: "damaged",
        outcome: "refund",
      })
      const value = answer.returns[0].pieces[0].value_paise as number
      // Nothing without the steps in their order
      expect((await step(id, "received")).status).toBe(400)
      expect((await check(orderId, id, (one) => one)).status).toBe(400)
      expect((await send(`GET /admin/return-requests`, staff)).data).toMatchObject({
        count: 1,
        returns: [{ id, number: expect.stringMatching(/^SJ\d+-R1$/), status: "requested" }],
      })
      await arrived(id)
      // Tapped twice
      expect((await step(id, "received")).status).toBe(200)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining("book its pickup") }),
      )
      const { stocked } = await stockOf(container, shop().variantId)
      const checks = await runConcurrently(2, () =>
        check(orderId, id, (one) => ({ ...one, weight_dg: 504, restock: true })),
      )
      expect(checks.fulfilled.map(({ status }) => status).sort()).toEqual([200, 400])
      expect((await stockOf(container, shop().variantId)).stocked).toBe(stocked + 1)

      const [refund] = await refunds()
      expect(await refunds()).toMatchObject([
        { status: "requested", way: "original", approval: "one" },
      ])
      // The only piece of the order, and our fault: everything that was paid goes back
      const [total] = await sql<{ paise: number }>(
        "select amount_paise::int as paise from gateway_payment",
      )
      expect(refund?.paise).toBe(total?.paise)
      expect(refund?.paise).toBeGreaterThanOrEqual(value)
      await workOnReturns(container)
      expect(await statusOf(container, orderId)).toBe("qc_passed")
      const approved = await send(`POST /admin/refund-requests/${refund?.id}/approve`, staff, {})
      expect(approved.status).toBe(200)
      await workOnRefunds(container)
      await workOnReturns(container)
      expect(await statusOf(container, orderId)).toBe("refunded")
      await workOnReturns(container)
      expect(await refunds()).toMatchObject([{ status: "completed" }])
      const shown = (await send(`GET /admin/return-requests/${id}`, staff)).data.return
      expect(shown).toMatchObject({
        status: "settled",
        note: "The clasp is broken",
        pieces: [{ result: "passed", problems: [], restock: true }],
        packing: { pieces: [{ weight_dg: 500 }] },
        refunds: [{ status: "completed" }],
      })
      expect(shown.files.map(({ purpose }: { purpose: string }) => purpose).sort()).toEqual([
        "qc",
        "return",
      ])
      // Everything is back, so nothing more can come
      const after = (await send(`GET /store/orders/${orderId}/returns`, person.headers)).data
      expect(after.problem).toContain("has come back already")
    })

    it("T19: another piece in the parcel: no money, no credit, and it goes back to the customer", async () => {
      const container = getContainer()
      const { orderId, id, person } = await returned({ reason: "damaged", outcome: "refund" })
      await arrived(id)
      const { stocked } = await stockOf(container, shop().variantId)
      const done = await check(orderId, id, (one) => ({
        ...one,
        tag_number: "FAKE 77",
        weight_dg: 310,
        photos_match: false,
        note: "Not our clasp",
        restock: true,
      }))
      expect(done.data.return).toMatchObject({
        status: "settled",
        to_send_back: true,
        pieces: [
          {
            result: "failed",
            problems: ["tag_unknown", "weight", "photos"],
            tag_seen: "FAKE77",
            restock: false,
          },
        ],
        refunds: [],
      })
      expect(await statusOf(container, orderId)).toBe("qc_failed")
      expect((await stockOf(container, shop().variantId)).stocked).toBe(stocked)
      expect(told()).toEqual([expect.stringContaining("didn't pass our check: the number of the")])
      // Nobody changes the check afterwards, and nobody pays past it
      expect(await refusal(sql("update return_piece set result = 'passed'"))).toBeTruthy()
      const forged = sql(
        `insert into refund_request (id, key, type, reason, order_id, amount_paise, computed_amount_paise, status, approval, way)
         values ('rreq_x', 'return-${id}-1-money', 'return_qc_passed', 'returned', ?, 100, 100, 'requested', 'one', 'original')`,
        [orderId],
      )
      expect(await refusal(forged)).toContain("needs a piece that has passed the check")

      // Still waits for the parcel back, also for the closing of old orders
      const later = new Date(Date.now() + 9 * DAY)
      expect(await closeOldOrders(container, later)).toBe(0)
      expect((await send("GET /admin/return-requests", staff)).data.count).toBe(1)
      const sent = await step(id, "sent-back", { note: "Courier number 123456" })
      expect(sent.data.return).toMatchObject({ to_send_back: false })
      expect((await send("GET /admin/return-requests", staff)).data.count).toBe(0)
      expect(told()).toHaveLength(2)
      // The customer sees the photos of our check
      await cleaned()
      const [shown] = (await send(`GET /store/orders/${orderId}/returns`, person.headers)).data
        .returns
      expect(shown.files.map(({ url }: { url: string }) => typeof url)).toEqual([
        "string",
        "string",
      ])
      expect(await closeOldOrders(container, later)).toBe(1)
      expect(await statusOf(container, orderId)).toBe("closed")
    })

    it("not liked: store credit without the pickup fee, given by the one who has checked it", async () => {
      const container = getContainer()
      const { orderId, id, person, answer } = await returned({}, false)
      const value = answer.returns[0].pieces[0].value_paise as number
      await arrived(id)
      expect((await check(orderId, id, (one) => one)).status).toBe(200)
      expect(await refunds()).toMatchObject([
        { way: "store_credit", approval: "one", status: "completed", paise: value - 99_00 },
      ])
      await workOnRefunds(container)
      await workOnReturns(container)
      await workOnReturns(container)
      expect(await credit(person.headers)).toBe(value - 99_00)
      expect(await statusOf(container, orderId)).toBe("store_credit")
      expect(
        await sql("select 1 from money_ledger where type = 'store_credit_issued'"),
      ).toHaveLength(1)
    })

    it("RX-04: refused with a reason; the piece can be asked for again until the days are over", async () => {
      const container = getContainer()
      const { orderId, id, person } = await returned({}, false)
      expect((await step(id, "refuse")).status).toBe(400)
      const no = await step(id, "refuse", { reason: "The photo shows normal wear" })
      expect(no.data.return).toMatchObject({
        status: "rejected",
        refuse_reason: "The photo shows normal wear",
      })
      expect(told()).toEqual([expect.stringContaining("The photo shows normal wear")])
      expect((await step(id, "approve")).status).toBe(400)
      expect(await statusOf(container, orderId)).toBe("return_rejected")
      const again = { pieces: [piece(await lineOf(orderId))], files: [] }
      expect((await ask(orderId, person.headers, again)).status).toBe(201)
      const [second] = await sql<{ id: string }>("select id from return_request where number = 2")
      // Approved, but the parcel never came
      await step(second?.id as string, "approve")
      const never = await step(second?.id as string, "refuse", { reason: "No parcel came" })
      expect(never.status).toBe(200)
      expect(await closeOldOrders(container, new Date(Date.now() + 6 * DAY))).toBe(0)
      expect(await closeOldOrders(container, new Date(Date.now() + 9 * DAY))).toBe(1)
      expect((await step("ret_unknown", "approve")).status).toBe(404)
      expect(
        (await send(`POST /admin/return-requests/${id}/approve`, person.headers, {})).status,
      ).toBe(401)
    })

    it("AC-05: returns are in the copy of the data, an open one blocks the deletion, and words and photos go", async () => {
      const container = getContainer()
      const { orderId, id, person } = await returned({ reason: "damaged", outcome: "refund" })
      const copy = await exportData(container, person.id)
      expect(copy?.returns).toMatchObject([
        {
          status: "requested",
          note: "The clasp is broken",
          photos_and_videos: 1,
          pieces: [{ reason: "damaged", wish: "refund", result: null }],
        },
      ])
      const open = async () => {
        const who = await personOf(container, person.id)
        return who && (await ordersOf(container, who)).map((order) => order.open)
      }
      expect(await open()).toEqual([true])
      expect((await step(id, "refuse", { reason: "The photo shows normal wear" })).status).toBe(200)
      expect(await open()).toEqual([true])
      await closeOldOrders(container, new Date(Date.now() + 9 * DAY))
      expect(await open()).toEqual([false])
      await forgetReturnsOf(db(), [orderId])
      expect(await sql("select note from return_request")).toEqual([{ note: null }])
      expect(await sql("select status from proof_file where sent_by is null")).toEqual([
        { status: "deleted" },
      ])
      expect(await eraseClosedGuestOrders(container)).toBe(0)

      // Forgotten orders are named to the owner once a week
      expect(await remindOfOpenOrders(container)).toBe(0)
      const old = await paid()
      await sql("alter table order_ops disable trigger all")
      await sql("update order_ops set placed_at = now() - interval '31 days' where order_id = ?", [
        old,
      ])
      await sql("alter table order_ops enable trigger all")
      expect(await remindOfOpenOrders(container)).toBe(1)
    })
  },
})
