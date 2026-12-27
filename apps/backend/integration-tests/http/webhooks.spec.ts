/// <reference types="jest" />
/** Razorpay's webhooks: check, save, answer, work later (Task 6.3; PRD §10 "eight rules"; T29, T39, N10; docs/adr/0026). */
import { createHmac, randomBytes } from "node:crypto"

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { openAttempt, saveGatewayOrder } from "../../src/checkout/attempts"
import {
  claimEvent,
  closeEvent,
  forgetOldEvents,
  MAX_TRIES,
  RETRY_MINUTES,
} from "../../src/checkout/payment-events"
import { processPaymentEvent } from "../../src/checkout/process-event"
import checkoutTimers from "../../src/jobs/checkout-timers"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { RAZORPAY_API } from "../../src/lib/razorpay"
import { OwnerAlerts } from "../../src/lib/telegram"
import { runConcurrently } from "../../tests/helpers/concurrency"
import docsAuthorized from "../../tests/fixtures/razorpay/event-payment-authorized.docs.json"
import docsCaptured from "../../tests/fixtures/razorpay/event-payment-captured.docs.json"
import docsDispute from "../../tests/fixtures/razorpay/event-payment-dispute-created.docs.json"
import docsFailed from "../../tests/fixtures/razorpay/event-payment-failed.docs.json"
import docsOrderPaid from "../../tests/fixtures/razorpay/event-order-paid.docs.json"
import docsRefund from "../../tests/fixtures/razorpay/event-refund-processed.docs.json"
import { NO_BUYER, NO_SNAPSHOT, plainHold } from "../helpers/holds"
import { quiet } from "../helpers/login"
import { adminHeaders } from "../helpers/shop"

jest.setTimeout(120 * 1000)

const SECRET = "fakeFakeFakeFakeWebhook12"
const OLD_SECRET = "fakeFakeFakeFakeBefore123"
const ORDER = "order_FakeWebhook01"
const PAYMENT = "pay_FakeWebhook001"
const AMOUNT = 124_950

type Row = {
  id: string
  event_id: string
  type: string
  status: string
  result: string | null
  attempts: number
  last_error: string | null
  wait: number | null
}
type Message = { event: string; payload: Record<string, { entity: Record<string, unknown> }> }

/** One of the documentation's messages, about our payment */
const about = (docs: unknown, change: object = {}): Message => {
  const message = structuredClone(docs) as Message
  Object.assign(message.payload.payment?.entity ?? {}, { id: PAYMENT, order_id: ORDER, ...change })
  if (message.payload.order) message.payload.order.entity.id = ORDER
  return message
}
const newId = () => `FakeEvent${randomBytes(4).toString("hex")}`
const sign = (body: string, secret = SECRET) =>
  createHmac("sha256", secret).update(body).digest("hex")

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const sql = <Row_>(text: string) => sqlFrom(getContainer())<Row_>(text)
    let alerts: jest.SpyInstance

    const post = (
      body: string,
      headers: Record<string, string>,
      path = "/hooks/razorpay",
    ): Promise<{ status: number }> =>
      api.post(path, body, {
        headers: { "content-type": "application/json", ...headers },
        transformRequest: [(data: string) => data],
        ...quiet,
      })
    /** As Razorpay sends it */
    const deliver = (message: object, id: string | null = newId(), secret = SECRET) => {
      const body = JSON.stringify(message)
      return post(body, {
        "x-razorpay-signature": sign(body, secret),
        ...(id === null ? {} : { "x-razorpay-event-id": id }),
      })
    }
    const events = () =>
      sql<Row>(
        `select id, event_id, type, status, result, attempts, last_error,
           round(extract(epoch from next_try_at - updated_at) / 60)::int as wait
         from payment_event order by created_at, id`,
      )
    const settled = async (count = 1): Promise<Row[]> => {
      for (let i = 0; i < 100; i++) {
        const rows = await events()
        if (rows.length >= count && rows.every(({ status }) => status !== "open")) return rows
        await new Promise((done) => setTimeout(done, 50))
      }
      throw new Error(`Not finished in 5 seconds: ${JSON.stringify(await events())}`)
    }
    const alertKeys = (): string[] => alerts.mock.calls.map(([{ key }]) => key)
    const due = () => sql("update payment_event set next_try_at = now() where status = 'open'")
    /** Saved, but the queue has lost it */
    const withoutQueue = () =>
      jest.spyOn(getContainer().resolve(Modules.EVENT_BUS), "emit").mockResolvedValue()

    /** What Razorpay answers when it is asked for a payment */
    let truth: { status: string; amount: number; order_id: string; currency: string }
    /** Answers what is asked under this path */
    let razorpay: (path: string) => Response | Promise<Response>
    let asked: number
    const outside = { ...process.env }
    beforeEach(async () => {
      alerts = jest.spyOn(OwnerAlerts.prototype, "send").mockResolvedValue({ status: "disabled" })
      process.env.RAZORPAY_KEY_ID = "rzp_test_FakeFakeFake12"
      process.env.RAZORPAY_KEY_SECRET = "fakeFakeFakeFakeFake1234"
      process.env.RAZORPAY_WEBHOOK_SECRET = SECRET
      delete process.env.RAZORPAY_WEBHOOK_SECRET_OLD
      truth = { status: "refunded", amount: AMOUNT, order_id: ORDER, currency: "INR" }
      asked = 0
      razorpay = () =>
        Response.json({ id: PAYMENT, method: "upi", created_at: 1_798_128_952, ...truth })
      const real = globalThis.fetch
      jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        if (!String(input).startsWith(RAZORPAY_API)) return real(input, init)
        asked += 1
        return razorpay(String(input).slice(RAZORPAY_API.length))
      })
      await plainHold(getContainer(), "hold_1", "cart_1")
      const attempt = await inTransaction(getContainer(), (tx) =>
        openAttempt(tx, {
          holdId: "hold_1",
          cartId: "cart_1",
          method: "online",
          amountPaise: AMOUNT,
          version: "v1",
          snapshot: NO_SNAPSHOT,
          buyer: NO_BUYER,
          replacedUntil: null,
        }),
      )
      await saveGatewayOrder(sqlFrom(getContainer()), attempt.id, ORDER)
    })
    afterEach(() => {
      jest.restoreAllMocks()
      for (const name of ["KEY_ID", "KEY_SECRET", "WEBHOOK_SECRET", "WEBHOOK_SECRET_OLD"]) {
        const full = `RAZORPAY_${name}`
        if (outside[full] === undefined) delete process.env[full]
        else process.env[full] = outside[full]
      }
    })

    describe("who may send (rule 1)", () => {
      it("a missing or wrong signature gets 400, saves nothing and tells the owner when it goes on", async () => {
        const logger = getContainer().resolve(ContainerRegistrationKeys.LOGGER)
        const warn = jest.spyOn(logger, "warn")
        const body = JSON.stringify(about(docsCaptured))
        const good = sign(body)
        const tries: [string, Record<string, string>][] = [
          [body, {}],
          [body, { "x-razorpay-signature": "x" }],
          [body, { "x-razorpay-signature": sign(body, "anotherSecret1234567") }],
          // The same JSON written in another way: the signature is over the bytes
          [JSON.stringify(JSON.parse(body), null, 1), { "x-razorpay-signature": good }],
          [body.replace("captured", "Captured"), { "x-razorpay-signature": good }],
          // The key's secret isn't the webhook's
          [
            body,
            {
              "x-razorpay-signature": sign(body, process.env.RAZORPAY_KEY_SECRET),
            },
          ],
        ]
        for (const [text, headers] of tries) expect((await post(text, headers)).status).toBe(400)
        expect(await events()).toEqual([])
        expect(alertKeys()).toContain("webhook:signature:/hooks/razorpay")
        const log = JSON.stringify(warn.mock.calls)
        expect(log).toContain("false_webhook")
        for (const secret of [good, "gaurav", PAYMENT]) expect(log).not.toContain(secret)
      })

      it("no body, no JSON or no secret in the settings: refused as well", async () => {
        expect((await post("", { "x-razorpay-signature": sign("x") })).status).toBe(400)
        const text = "not json"
        expect((await post(text, { "x-razorpay-signature": sign(text) })).status).toBe(400)
        delete process.env.RAZORPAY_WEBHOOK_SECRET
        expect((await deliver(about(docsFailed))).status).toBe(400)
        expect(await events()).toEqual([])
      })

      it("repeats of older messages may be signed with the secret from before", async () => {
        expect((await deliver(about(docsFailed), newId(), OLD_SECRET)).status).toBe(400)
        process.env.RAZORPAY_WEBHOOK_SECRET_OLD = OLD_SECRET
        expect((await deliver(about(docsFailed), newId(), OLD_SECRET)).status).toBe(200)
        expect((await deliver(about(docsFailed))).status).toBe(200)
        expect(await settled(2)).toHaveLength(2)
      })

      it("Medusa's own way for webhooks is closed (N13)", async () => {
        for (const path of ["razorpay_india", "pp_razorpay_india", "pp_system_default"]) {
          const body = JSON.stringify(about(docsCaptured))
          const answer = await post(body, {}, `/hooks/payment/${path}`)
          expect(answer.status).toBe(404)
        }
      })
    })

    describe("T29: the same event several times", () => {
      it("three times, one after the other: saved once, worked on once", async () => {
        const id = newId()
        for (let i = 0; i < 3; i++) {
          expect((await deliver(about(docsCaptured), id)).status).toBe(200)
          await settled()
        }
        expect(await events()).toMatchObject([
          { event_id: id, type: "payment.captured", result: "refunded", attempts: 1 },
        ])
        expect(asked).toBe(1)
      })

      it("twenty times at the same moment: the same", async () => {
        const id = newId()
        const { fulfilled } = await runConcurrently(20, () => deliver(about(docsCaptured), id))
        expect(fulfilled.map(({ status }) => status)).toEqual(Array(20).fill(200))
        expect(await settled()).toHaveLength(1)
        expect(asked).toBe(1)
      })

      it("without an id from Razorpay, the message itself is the id", async () => {
        await deliver(about(docsCaptured), null)
        await deliver(about(docsCaptured), null)
        await deliver(about(docsOrderPaid), null)
        const rows = await settled(2)
        expect(rows).toHaveLength(2)
        for (const { event_id } of rows) expect(event_id).toMatch(/^sha256:[0-9a-f]{64}$/)
      })

      it("another message with a known id isn't lost, and the owner hears of it", async () => {
        const id = newId()
        await deliver(about(docsFailed), id)
        await deliver(about(docsCaptured), id)
        await deliver(about(docsCaptured), id)
        const rows = await settled(2)
        expect(rows.map(({ type }) => type)).toEqual(["payment.failed", "payment.captured"])
        expect(alertKeys().filter((key) => key === "webhook:razorpay:event_id")).toHaveLength(1)
      })

      it("two workers never have the same event, and a late one changes nothing", async () => {
        withoutQueue()
        await deliver(about(docsCaptured))
        const claims = await runConcurrently(10, () => claimEvent(sqlFrom(getContainer())))
        const [first] = claims.fulfilled.filter((claim) => claim !== null)
        expect(claims.fulfilled.filter((claim) => claim !== null)).toHaveLength(1)
        // The first one takes too long, and a second one finishes
        await due()
        await checkoutTimers(getContainer())
        const before = await events()
        expect(before).toMatchObject([{ status: "done", attempts: 2 }])
        const late = { status: "failed" as const, error: "late" }
        await closeEvent(sqlFrom(getContainer()), first!, late)
        expect(await events()).toEqual(before)
      })
    })

    describe("T39: any order of events gives the same end", () => {
      it("the payment as it is now decides, not the event that came last", async () => {
        const messages = [docsRefund, docsCaptured, docsAuthorized, docsOrderPaid, docsFailed]
        for (const list of [messages, [...messages].reverse()]) {
          await sql("delete from payment_event")
          for (const docs of list) expect((await deliver(about(docs))).status).toBe(200)
          const rows = await settled(5)
          const results = Object.fromEntries(rows.map(({ type, result }) => [type, result]))
          expect(results).toEqual({
            // A payment that isn't in our books
            "refund.processed": "not_ours",
            // Captured once, but the money has already gone back: no order may come from it
            "payment.captured": "refunded",
            "order.paid": "refunded",
            "payment.authorized": "noted",
            "payment.failed": "noted",
          })
        }
        expect(alertKeys()).toEqual([])
      })

      it("captured, but Razorpay's answer is still behind: tried again until it is there", async () => {
        withoutQueue()
        truth.status = "authorized"
        await deliver(about(docsCaptured))
        await checkoutTimers(getContainer())
        expect(await events()).toMatchObject([{ status: "open", attempts: 1, wait: 1 }])
        truth.status = "failed"
        await due()
        await checkoutTimers(getContainer())
        expect(await events()).toMatchObject([{ status: "done", result: "failed", attempts: 2 }])
      })
    })

    describe("what comes out (rules 4 to 6)", () => {
      it("a payment that is right is never taken for done when its order can't be made", async () => {
        withoutQueue()
        truth.status = "captured"
        await deliver(about(docsCaptured))
        await checkoutTimers(getContainer())
        expect(await events()).toMatchObject([
          { status: "open", result: null, last_error: expect.any(String) },
        ])
      })

      it("another amount or currency, or an order that isn't ours: no order, and the owner is told", async () => {
        truth.status = "captured"
        const wrong = [
          { amount: AMOUNT - 1 },
          { currency: "USD" },
          { order_id: "order_FakeForeign1" },
        ]
        // The message says that all is well. Only Razorpay's answer counts
        for (const [index, change] of wrong.entries()) {
          const right = { ...truth }
          Object.assign(truth, change)
          await deliver(about(docsCaptured, { amount: AMOUNT }))
          await settled(index + 1)
          truth = right
        }
        expect((await events()).map(({ result }) => result)).toEqual([
          "mismatch",
          "mismatch",
          "unknown",
        ])
        expect(alertKeys().filter((key) => key === `payment:mismatch:${PAYMENT}`)).toHaveLength(2)
        expect(alertKeys()).toContain(`payment:unknown:${PAYMENT}`)
      })

      it("a dispute alerts the owner; an unknown type is saved and ignored", async () => {
        const message = about(docsDispute)
        // Only the dispute as Razorpay shows it now counts, not the one in the message
        razorpay = () => Response.json({ ...message.payload.dispute?.entity, status: "won" })
        await deliver(message)
        await deliver({ ...about(docsCaptured), event: "invoice.partially_paid" })
        const rows = await settled(2)
        expect(rows.map(({ result }) => result).sort()).toEqual(["dispute: won", "ignored"])
        expect(alertKeys().filter((key) => key.startsWith("dispute:"))).toEqual([
          "dispute:disp_EsIAlDcoUr8CaQ:won",
        ])
        expect(asked).toBe(1)
      })

      it("a signed message that we can't read is saved, and a person is told", async () => {
        expect((await deliver({ hello: "world" })).status).toBe(200)
        const { payload: _, ...bare } = about(docsCaptured)
        expect((await deliver(bare)).status).toBe(200)
        const rows = await settled(2)
        expect(rows.map(({ type }) => type)).toEqual(["unreadable", "payment.captured"])
        for (const { id, status, attempts } of rows) {
          expect({ status, attempts }).toEqual({ status: "failed", attempts: 1 })
          expect(alertKeys()).toContain(`payment_event:failed:${id}`)
        }
      })
    })

    describe("when something is slow or broken (rules 3 and 7)", () => {
      it("Razorpay doesn't answer: the message is still accepted at once", async () => {
        let release = () => {}
        razorpay = () =>
          new Promise((resolve) => {
            release = () => resolve(new Response("", { status: 503 }))
          })
        const start = Date.now()
        expect((await deliver(about(docsCaptured))).status).toBe(200)
        expect(Date.now() - start).toBeLessThan(1000)
        for (let i = 0; i < 100 && asked === 0; i++) await new Promise((r) => setTimeout(r, 20))
        expect(asked).toBe(1)
        razorpay = () => new Response("", { status: 503 })
        release()
        for (let i = 0; i < 100 && !(await events())[0]?.last_error; i++) {
          await new Promise((r) => setTimeout(r, 50))
        }
        expect(await events()).toMatchObject([{ status: "open", attempts: 1, wait: 1 }])
      })

      it("the queue hangs or is down: still quick, and the job of every minute does the work", async () => {
        const bus = getContainer().resolve(Modules.EVENT_BUS)
        const emit = jest.spyOn(bus, "emit")
        for (const broken of [
          () => new Promise<void>(() => {}),
          () => Promise.reject(new Error("no Redis")),
        ]) {
          emit.mockImplementation(broken)
          const start = Date.now()
          expect((await deliver(about(docsCaptured))).status).toBe(200)
          expect(Date.now() - start).toBeLessThan(1500)
        }
        expect((await events()).map(({ status }) => status)).toEqual(["open", "open"])
        await checkoutTimers(getContainer())
        expect((await events()).map(({ result }) => result)).toEqual(["refunded", "refunded"])
      })

      it("tried again with longer and longer pauses, then failed, with an alert, and still in the list", async () => {
        withoutQueue()
        razorpay = () => new Response("", { status: 400 })
        await deliver(about(docsCaptured))
        const waits: (number | null)[] = []
        for (let i = 0; i < MAX_TRIES; i++) {
          expect(await processPaymentEvent(getContainer())).toBe(true)
          // Not due yet
          expect(await processPaymentEvent(getContainer())).toBe(false)
          waits.push((await events())[0]?.wait ?? null)
          await due()
        }
        expect(waits).toEqual([...RETRY_MINUTES, null])
        const [row] = await events()
        expect(row).toMatchObject({ status: "failed", attempts: MAX_TRIES })
        expect(row?.last_error).toMatch(/^Razorpay, GET payments: 400/)
        expect(alertKeys()).toEqual([`payment_event:failed:${row?.id}`])
      })

      it("an error of our own database: tried again, and its text stays out of the list", async () => {
        withoutQueue()
        await deliver(about(docsCaptured))
        await sql("alter table checkout_attempt rename to checkout_attempt_away")
        try {
          await checkoutTimers(getContainer())
        } finally {
          await sql("alter table checkout_attempt_away rename to checkout_attempt")
        }
        expect(await events()).toMatchObject([
          { status: "open", wait: 1, last_error: "Unexpected error, see the log" },
        ])
      })

      it("wrong keys are reported at once, not after the last try", async () => {
        withoutQueue()
        razorpay = () => new Response("", { status: 401 })
        await deliver(about(docsCaptured))
        await checkoutTimers(getContainer())
        expect(alertKeys()).toEqual(["razorpay:keys"])
        expect((await events())[0]?.status).toBe("open")
      })

      it("a worker that dies on it each time doesn't go on for ever", async () => {
        withoutQueue()
        await deliver(about(docsCaptured))
        for (let i = 0; i < MAX_TRIES; i++) {
          expect(await claimEvent(sqlFrom(getContainer()))).not.toBeNull()
          // Until the lease is over, nobody else gets it
          expect(await claimEvent(sqlFrom(getContainer()))).toBeNull()
          await due()
        }
        await checkoutTimers(getContainer())
        expect(await events()).toMatchObject([{ status: "failed" }])
        expect(asked).toBe(0)
      })
    })

    describe("what is kept (N10) and who sees it", () => {
      it("nothing about the customer in the table, the log or the alerts", async () => {
        const logger = getContainer().resolve(ContainerRegistrationKeys.LOGGER)
        const logs = (["info", "warn", "error"] as const).map((name) => jest.spyOn(logger, name))
        const secret = {
          email: "asha.secret@example.com",
          contact: "+919876501234",
          vpa: "asha@upi",
        }
        // Whatever Razorpay adds to a dispute, only what we need is kept
        const dispute = { ...docsDispute.payload.dispute.entity, evidence: secret, ...secret }
        const payment = razorpay
        razorpay = (path) =>
          path.startsWith("/disputes/") ? Response.json(dispute) : payment(path)
        for (const docs of [docsCaptured, docsOrderPaid, docsRefund, docsDispute, docsFailed]) {
          await deliver(about(docs, secret))
        }
        await settled(5)
        const kept = JSON.stringify([
          await sql("select * from payment_event"),
          await sql("select * from payment_dispute"),
          logs.map(({ mock }) => mock.calls.map((call) => call.map(String))),
          alerts.mock.calls,
        ])
        expect(kept).toContain(PAYMENT)
        expect(kept).toContain(`dispute:${dispute.id}:open`)
        for (const word of Object.values(secret)) expect(kept).not.toContain(word)
      })

      it("the database allows each event once, also a hidden one, and no half-finished row", async () => {
        await deliver(about(docsFailed), "FakeEventOnce")
        await settled()
        await sql("update payment_event set deleted_at = now()")
        const insert = (id: string, extra = "", value = "") =>
          sql(
            `insert into payment_event (id, provider, event_id, type, payload_hash${extra})
             values ('${id}', 'razorpay', '${id}', 'x.y', 'h'${value})`,
          )
        await expect(
          sql(
            "insert into payment_event (id, provider, event_id, type, payload_hash) values ('a', 'razorpay', 'FakeEventOnce', 'x.y', 'h')",
          ),
        ).rejects.toThrow("payment_event_once")
        await expect(insert("b", ", status", ", 'done'")).rejects.toThrow("payment_event_state")
        await expect(insert("c", ", amount_paise", ", -1")).rejects.toThrow("payment_event_amount")
        await insert("d", ", amount_paise", ", 9000000000")
      })

      it("kept for a year; what still waits is never deleted", async () => {
        withoutQueue()
        for (const docs of [docsFailed, docsRefund, docsCaptured]) await deliver(about(docs))
        await checkoutTimers(getContainer())
        await sql(
          "update payment_event set created_at = now() - interval '13 months' where type <> 'refund.processed'",
        )
        await sql(
          "update payment_event set status = 'open', processed_at = null, next_try_at = now() where type = 'payment.captured'",
        )
        expect(await forgetOldEvents(sqlFrom(getContainer()))).toBe(1)
        expect((await events()).map(({ type }) => type).sort()).toEqual([
          "payment.captured",
          "refund.processed",
        ])
      })

      it("staff can read the log and filter it; nobody else, and nobody can change it", async () => {
        await deliver(about(docsFailed))
        await deliver({ hello: "world" })
        await settled(2)
        const url = "GET /admin/payment-events"
        const send = (route: string, headers = {}, data?: object) => {
          const [method, path] = route.split(" ")
          return api.request({ method, url: path, headers, data, ...quiet })
        }
        expect((await send(url)).status).toBe(401)
        const staff = (await adminHeaders(getContainer())).headers
        const all = (await send(url, staff)).data
        expect(all).toMatchObject({ count: 2, open: 0, failed: 1, limit: 50, offset: 0 })
        expect(all.payment_events[1]).toMatchObject({
          type: "payment.failed",
          payment_id: PAYMENT,
          status: "done",
          result: "noted",
        })
        const failed = (await send(`${url}?status=failed`, staff)).data
        expect(failed).toMatchObject({ count: 1, failed: 1 })
        const ours = (await send(`${url}?payment_id=${PAYMENT}&type=payment.failed`, staff)).data
        expect(ours.count).toBe(1)
        expect((await send(`${url}?limit=1&offset=1`, staff)).data.payment_events).toHaveLength(1)
        for (const wrong of ["status=x", "limit=1000", "sort=id", "type='"]) {
          expect((await send(`${url}?${wrong}`, staff)).status).toBe(400)
        }
        for (const method of ["POST", "DELETE"]) {
          expect((await send(`${method} /admin/payment-events`, staff, {})).status).toBe(404)
        }
      })
    })
  },
})
