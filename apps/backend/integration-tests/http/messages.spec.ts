/// <reference types="jest" />
// Messages to customers through the real queue, database and test inbox (Task 4.1).
import { randomUUID } from "node:crypto"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import stuckMessages from "../../src/jobs/stuck-messages"
import { sqlFrom } from "../../src/lib/db"
import { seal } from "../../src/lib/seal"
import { SendError, type SendFailure } from "../../src/lib/send-error"
import type { Channels } from "../../src/messaging/channels"
import { SEND_EVENT, deliverMessage, queueMessage, type Message } from "../../src/messaging/queue"
import { runConcurrently } from "../../tests/helpers/concurrency"

jest.setTimeout(120 * 1000)

const MAILPIT = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025/api/v1"
type Mail = { ID: string; Subject: string; To: { Address: string }[] }
type Row = Record<string, unknown> & { id: string; status: string; error: string | null }

async function mailsAbout(words: string): Promise<(Mail & { Text: string })[]> {
  const found = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(words)}`)
  const { messages } = (await found.json()) as { messages: Mail[] }
  return Promise.all(
    messages.map(async (mail) => (await fetch(`${MAILPIT}/message/${mail.ID}`)).json() as never),
  )
}

const newCode = () => String(Math.floor(100_000 + Math.random() * 900_000))
/** Letters only, because a key may not hold anything like a phone number */
const newKey = () => `test:${randomUUID().replace(/\d/g, "x")}${randomUUID().replace(/\d/g, "y")}`

const loginCode = (
  changes: Partial<Message<"login_code">> & { code?: string } = {},
): Message<"login_code"> => {
  const { code = newCode(), ...rest } = changes
  return {
    event: "auth.login_code",
    channel: "email",
    to: "priya.test@example.com",
    template: "login_code",
    params: { code, minutes: 5 },
    idempotencyKey: newKey(),
    ...rest,
  }
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const rowOf = async (id: string): Promise<Row> => {
      const [row] = await sqlFrom(getContainer())<Row>("select * from message_log where id = ?", [
        id,
      ])
      if (!row) throw new Error("No such message")
      return row
    }

    const finished = async (id: string): Promise<Row> => {
      for (let i = 0; i < 100; i++) {
        const row = await rowOf(id)
        if (["sent", "failed", "unknown"].includes(row.status)) return row
        await new Promise((done) => setTimeout(done, 100))
      }
      throw new Error("The message was not finished within 10 seconds")
    }

    /** Notes a message without the queue, so a test can send it itself, step by step. */
    const noted = async (message: Message<"login_code">) => {
      const bus = getContainer().resolve(Modules.EVENT_BUS)
      const emit = jest.spyOn(bus, "emit").mockResolvedValue()
      const { id } = await queueMessage(getContainer(), message)
      const [[event, options]] = emit.mock.calls as never as [
        [{ name: string; data: { id: string; sealed: string } }, object],
      ]
      emit.mockRestore()
      return { id, event, options }
    }

    const failing = (failure: SendFailure | Error) => {
      const send = jest
        .fn()
        .mockRejectedValue(failure instanceof Error ? failure : new SendError(failure))
      return { send, channels: (): Channels => ({ email: send, whatsapp: send }) }
    }

    it("sends a login code by email, and logs neither the code nor the address", async () => {
      const logger = getContainer().resolve(ContainerRegistrationKeys.LOGGER)
      const lines: unknown[] = []
      const spies = (["info", "warn", "error", "debug"] as const).map((level) =>
        jest.spyOn(logger, level).mockImplementation((...args: unknown[]) => void lines.push(args)),
      )
      const message = loginCode()
      const { id } = await queueMessage(getContainer(), message)
      const row = await finished(id)
      await new Promise((done) => setTimeout(done, 200))
      spies.forEach((spy) => spy.mockRestore())

      expect(row).toMatchObject({
        status: "sent",
        attempts: 1,
        to_masked: "pr***@example.com",
        provider: "test-inbox",
        error: null,
      })
      const mails = await mailsAbout(message.params.code)
      expect(mails).toHaveLength(1)
      expect(mails[0]).toMatchObject({ To: [{ Address: "priya.test@example.com" }] })

      const kept = JSON.stringify([row, lines])
      expect(kept).toContain("pr***@example.com")
      expect(kept).not.toContain(message.params.code)
      expect(kept).not.toContain("priya.test")
    })

    it("puts a WhatsApp code into the test inbox, with the number masked everywhere", async () => {
      const message = loginCode({ channel: "whatsapp", to: "+919812345610" })
      const { id } = await queueMessage(getContainer(), message)
      const row = await finished(id)
      expect(row).toMatchObject({ status: "sent", to_masked: "98******10", provider: "console" })
      const [mail, ...more] = await mailsAbout(message.params.code)
      expect(more).toEqual([])
      expect(mail?.Subject).toBe("WhatsApp test: sj_login_otp for 98******10")
      expect(JSON.stringify([mail, row])).not.toContain("9812345610")
    })

    it("sends once when the same message is queued 10 times at the same moment", async () => {
      const message = loginCode()
      const { fulfilled, rejected } = await runConcurrently(10, () =>
        queueMessage(getContainer(), message),
      )
      expect(rejected).toEqual([])
      const ids = fulfilled.map((queued) => queued.id)
      expect(new Set(ids).size).toBe(1)
      expect(await finished(ids[0] ?? "")).toMatchObject({ status: "sent", attempts: 1 })
      await new Promise((done) => setTimeout(done, 500))
      expect(await mailsAbout(message.params.code)).toHaveLength(1)

      expect(await queueMessage(getContainer(), message)).toMatchObject({ status: "sent" })
      expect(await mailsAbout(message.params.code)).toHaveLength(1)
    })

    it("lets only one of 10 workers send the same message", async () => {
      const { event } = await noted(loginCode())
      const send = jest.fn().mockResolvedValue({ provider: "fake", messageId: "1" })
      await runConcurrently(10, () =>
        deliverMessage(getContainer(), event.data, () => ({ email: send, whatsapp: send })),
      )
      expect(send).toHaveBeenCalledTimes(1)
    })

    it("puts nothing readable into the queue", async () => {
      const message = loginCode()
      const { event, options } = await noted(message)
      expect(event.name).toBe(SEND_EVENT)
      expect(Object.keys(event.data).sort()).toEqual(["id", "sealed"])
      expect(JSON.stringify(event)).not.toContain(message.params.code)
      expect(JSON.stringify(event)).not.toContain("priya")
      expect(options).toMatchObject({ attempts: 3, removeOnFail: true })
    })

    it("tries a temporary problem 3 times, then lists it as failed", async () => {
      const { id, event } = await noted(loginCode())
      const { send, channels } = failing("temporary")
      const attempt = () => deliverMessage(getContainer(), event.data, channels)
      await expect(attempt()).rejects.toThrow(/try 1 failed \(temporary\)/)
      expect(await rowOf(id)).toMatchObject({ status: "retrying", error: "temporary" })
      await expect(attempt()).rejects.toThrow(/try 2 failed/)
      await attempt()
      expect(await rowOf(id)).toMatchObject({ status: "failed", error: "temporary", attempts: 3 })
      await attempt()
      expect(send).toHaveBeenCalledTimes(3)
    })

    it("the real queue tries again by itself when the test inbox was away", async () => {
      const before = process.env.TEST_INBOX_PORT
      process.env.TEST_INBOX_PORT = "9" // nothing answers there
      try {
        const message = loginCode({ channel: "whatsapp", to: "+919812345610" })
        const { id } = await queueMessage(getContainer(), message)
        // Up to 20 seconds, because on a slow computer the queue starts late (audit of Phases 1 to 5, finding 21)
        for (let i = 0; i < 200 && (await rowOf(id)).status !== "retrying"; i++) {
          await new Promise((done) => setTimeout(done, 100))
        }
        expect(await rowOf(id)).toMatchObject({ status: "retrying", error: "temporary" })
        if (before === undefined) delete process.env.TEST_INBOX_PORT
        else process.env.TEST_INBOX_PORT = before
        expect(await finished(id)).toMatchObject({ status: "sent", attempts: 2, error: null })
        expect(await mailsAbout(message.params.code)).toHaveLength(1)
      } finally {
        if (before === undefined) delete process.env.TEST_INBOX_PORT
        else process.env.TEST_INBOX_PORT = before
      }
    })

    it.each<[string, SendFailure | Error, string, string]>([
      ["a wrong address", "invalid_recipient", "failed", "invalid_recipient"],
      ["a broken connection", "unknown", "unknown", "unknown"],
      ["an unexpected error", new Error("secret details"), "unknown", "unknown"],
    ])("never tries %s again", async (_what, failure, status, error) => {
      const { id, event } = await noted(loginCode())
      const { send, channels } = failing(failure)
      await deliverMessage(getContainer(), event.data, channels)
      await deliverMessage(getContainer(), event.data, channels)
      expect(send).toHaveBeenCalledTimes(1)
      expect(await rowOf(id)).toMatchObject({ status, error })
    })

    it("does not send a code that has run out, or a content that was swapped", async () => {
      const { send, channels } = failing("unknown")
      const late = await noted(loginCode({ expiresAt: new Date(Date.now() - 1000) }))
      await deliverMessage(getContainer(), late.event.data, channels)
      expect(await rowOf(late.id)).toMatchObject({ status: "failed", error: "expired" })

      const swapped = await noted(loginCode())
      const sealed = seal({ to: "x@example.com", params: {} }, late.id, "test-only-cookie")
      await deliverMessage(getContainer(), { id: swapped.id, sealed }, channels)
      expect(await rowOf(swapped.id)).toMatchObject({ status: "failed", error: "unreadable" })
      expect(send).not.toHaveBeenCalled()
    })

    it.each([
      ["receiver", { to: "+15551234567", channel: "whatsapp" as const }],
      ["receiver", { to: "+915812345610", channel: "whatsapp" as const }],
      ["receiver", { to: "not-an-email" }],
      ["content", { code: "12" }],
      ["idempotency key", { idempotencyKey: "login:9812345610" }],
    ])("refuses a wrong %s without repeating it", async (what, changes) => {
      const attempt = queueMessage(getContainer(), loginCode(changes))
      await expect(attempt).rejects.toThrow(new Error(`This message has a wrong ${what}`))
    })

    it("closes messages that a crash left behind", async () => {
      const sql = sqlFrom(getContainer())
      const { id: crashed } = await noted(loginCode())
      const { id: forgotten } = await noted(loginCode())
      const { id: waiting } = await noted(loginCode())
      await sql(
        "update message_log set status = 'sending', updated_at = now() - interval '11 minutes' where id = ?",
        [crashed],
      )
      await sql("update message_log set updated_at = now() - interval '25 hours' where id = ?", [
        forgotten,
      ])
      await stuckMessages(getContainer())
      expect(await rowOf(crashed)).toMatchObject({ status: "unknown", error: "interrupted" })
      expect(await rowOf(forgotten)).toMatchObject({ status: "failed", error: "lost" })
      expect(await rowOf(waiting)).toMatchObject({ status: "queued", error: null })
    })

    it.each([
      ["a full phone number", "channel = 'whatsapp', to_masked = '9812345610'"],
      ["a full email address", "to_masked = 'priya.test@example.com'"],
      ["the server's own text", "error = 'No such user priya'"],
      ["sent without a time", "status = 'sent'"],
    ])("the database refuses %s", async (_what, change) => {
      const { id } = await noted(loginCode())
      await expect(
        sqlFrom(getContainer())(`update message_log set ${change} where id = ?`, [id]),
      ).rejects.toThrow(/violates check constraint/)
    })
  },
})
