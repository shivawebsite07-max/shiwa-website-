import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"
import { mswServer } from "../../../tests/helpers/msw"
import { EnvError } from "../env"
import {
  formatAlert,
  MAX_TEXT,
  OwnerAlerts,
  PRUNE_AT,
  telegramConfig,
  type TelegramConfig,
} from "../telegram"

const TOKEN = "1234567890:AAFakeFakeFakeFakeFakeFakeFakeFake12"
const config: TelegramConfig = { botToken: TOKEN, chatId: "111222333", environment: "staging" }
const URL = `https://api.telegram.org/bot${TOKEN}/sendMessage`

type Sent = {
  chat_id: string
  text: string
  link_preview_options: { is_disabled: boolean }
  disable_notification: boolean
}

function fakeTelegram(
  answer: () => Response = () => HttpResponse.json({ ok: true, result: { message_id: 7 } }),
) {
  const sent: Sent[] = []
  mswServer.use(
    http.post(URL, async ({ request }) => {
      sent.push((await request.json()) as Sent)
      return answer()
    }),
  )
  return sent
}

function clock(start = 1_000_000) {
  let time = start
  return { now: () => time, advance: (ms: number) => (time += ms) }
}

describe("telegramConfig", () => {
  it("is off when nothing is set", () => {
    expect(telegramConfig({})).toBeNull()
  })

  it("reads both settings", () => {
    expect(telegramConfig({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: "-1001234" })).toEqual({
      botToken: TOKEN,
      chatId: "-1001234",
      environment: "development",
    })
  })

  it("refuses half or malformed settings without echoing the token", () => {
    expect(() => telegramConfig({ TELEGRAM_BOT_TOKEN: TOKEN })).toThrow(EnvError)
    expect(() => telegramConfig({ TELEGRAM_CHAT_ID: "1" })).toThrow(EnvError)
    expect(() => telegramConfig({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: "@me" })).toThrow(
      EnvError,
    )
    try {
      telegramConfig({ TELEGRAM_BOT_TOKEN: "not-a-token-value", TELEGRAM_CHAT_ID: "1" })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError)
      expect(String(error)).not.toContain("not-a-token-value")
    }
  })
})

describe("formatAlert", () => {
  it("labels the level and environment and scrubs personal data", () => {
    const text = formatAlert(
      {
        severity: "critical",
        key: "webhook:razorpay",
        title: "Webhook failed",
        details: "Customer 9876543210, a@b.co",
      },
      "production",
      3,
    )
    expect(text).toBe(
      [
        "🔴 CRITICAL · Shiva Jewel (production)",
        "Webhook failed",
        "",
        "Customer 98******10, [email]",
        "",
        "(3 more of the same held back since the last message)",
        "",
        "Key: webhook:razorpay",
      ].join("\n"),
    )
    expect(
      formatAlert({ severity: "info", key: "k", title: "Hi", details: "  " }, "development", 0),
    ).toBe("🔵 INFO · Shiva Jewel (development)\nHi\n\nKey: k")
  })

  it("stays under Telegram's message length", () => {
    const text = formatAlert(
      { severity: "warning", key: "k", title: "x", details: "word ".repeat(2000) },
      "staging",
      0,
    )
    expect(text.length).toBe(MAX_TEXT)
    expect(text.endsWith("…")).toBe(true)
  })
})

describe("OwnerAlerts", () => {
  it("does nothing when not set up", async () => {
    expect(
      await new OwnerAlerts({ config: null }).send({ severity: "critical", key: "k", title: "t" }),
    ).toEqual({
      status: "disabled",
    })
  })

  it("sends to the chat with previews off, and info alerts silently", async () => {
    const sent = fakeTelegram()
    const alerts = new OwnerAlerts({ config })
    expect(await alerts.send({ severity: "warning", key: "a", title: "Disk 80% full" })).toEqual({
      status: "sent",
      messageId: 7,
    })
    await alerts.send({ severity: "info", key: "b", title: "Daily report ready" })
    expect(sent[0]).toMatchObject({
      chat_id: "111222333",
      link_preview_options: { is_disabled: true },
      disable_notification: false,
    })
    expect(sent[0]!.text).toContain("🟠 WARNING · Shiva Jewel (staging)")
    expect(sent[1]!.disable_notification).toBe(true)
  })

  it("rate-limits the same incident and reports how many were held back", async () => {
    const sent = fakeTelegram()
    const time = clock()
    const alerts = new OwnerAlerts({ config, now: time.now })
    const alert = {
      severity: "critical" as const,
      key: "jobs:invoice",
      title: "Invoice job failed",
    }

    expect((await alerts.send(alert)).status).toBe("sent")
    time.advance(60_000)
    expect(await alerts.send(alert)).toEqual({ status: "rate_limited", reason: "incident" })
    expect(await alerts.send(alert)).toEqual({ status: "rate_limited", reason: "incident" })
    // A different incident is not held back
    expect((await alerts.send({ ...alert, key: "jobs:email" })).status).toBe("sent")
    time.advance(5 * 60_000)
    expect((await alerts.send(alert)).status).toBe("sent")
    expect(sent).toHaveLength(3)
    expect(sent[2]!.text).toContain("(2 more of the same held back")
    // The count starts again after it was reported
    time.advance(5 * 60_000)
    await alerts.send(alert)
    expect(sent[3]!.text).not.toContain("held back")
  })

  it("forgets expired incidents so memory doesn't grow, but keeps ones with repeats held back", async () => {
    fakeTelegram()
    const time = clock()
    const alerts = new OwnerAlerts({ config, now: time.now, hourlyCap: 10_000 })
    for (let i = 0; i < PRUNE_AT; i++)
      await alerts.send({ severity: "warning", key: `order:${i}`, title: "t" })
    // One incident gets a repeat held back, so it must be remembered
    expect((await alerts.send({ severity: "warning", key: "order:0", title: "t" })).status).toBe(
      "rate_limited",
    )
    expect(alerts.trackedIncidents).toBe(PRUNE_AT)

    time.advance(15 * 60_000)
    await alerts.send({ severity: "critical", key: "new", title: "t" })
    // Expired incidents are forgotten, except the one with a held-back repeat; plus the new one
    expect(alerts.trackedIncidents).toBe(2)
    expect((await alerts.send({ severity: "warning", key: "order:0", title: "t" })).status).toBe(
      "sent",
    )
  })

  it("caps the total per hour", async () => {
    const sent = fakeTelegram()
    const time = clock()
    const alerts = new OwnerAlerts({ config, now: time.now, hourlyCap: 2 })
    await alerts.send({ severity: "critical", key: "1", title: "t" })
    await alerts.send({ severity: "critical", key: "2", title: "t" })
    expect(await alerts.send({ severity: "critical", key: "3", title: "t" })).toEqual({
      status: "rate_limited",
      reason: "hourly_cap",
    })
    time.advance(60 * 60_000)
    expect((await alerts.send({ severity: "critical", key: "3", title: "t" })).status).toBe("sent")
    expect(sent.at(-1)!.text).toContain("(1 more of the same held back")
  })

  it("reports Telegram errors and retry_after without the token, and retries the incident next time", async () => {
    let answer = () =>
      HttpResponse.json(
        {
          ok: false,
          error_code: 429,
          description: `Too Many Requests: retry after 9 (${TOKEN})`,
          parameters: { retry_after: 9 },
        },
        { status: 429 },
      )
    fakeTelegram(() => answer())
    const alerts = new OwnerAlerts({ config })
    const result = await alerts.send({ severity: "critical", key: "k", title: "t" })
    expect(result).toEqual({
      status: "failed",
      reason: "Telegram answered 429: Too Many Requests: retry after 9 ([token])",
      retryAfterSeconds: 9,
    })
    expect(JSON.stringify(result)).not.toContain(TOKEN)

    // A failed send doesn't count as sent, so the next try goes out
    answer = () => HttpResponse.json({ ok: true, result: { message_id: 8 } })
    expect((await alerts.send({ severity: "critical", key: "k", title: "t" })).status).toBe("sent")
  })

  it("handles a non-JSON answer, a network error and an unknown level", async () => {
    mswServer.use(http.post(URL, () => new HttpResponse("bad gateway", { status: 502 })))
    const alerts = new OwnerAlerts({ config })
    expect(await alerts.send({ severity: "warning", key: "k", title: "t" })).toEqual({
      status: "failed",
      reason: "Telegram answered 502",
      retryAfterSeconds: undefined,
    })

    mswServer.use(http.post(URL, () => HttpResponse.error()))
    const failed = await alerts.send({ severity: "warning", key: "k", title: "t" })
    expect(failed.status).toBe("failed")
    expect(JSON.stringify(failed)).toContain("could not reach Telegram")
    expect(JSON.stringify(failed)).not.toContain(TOKEN)

    const thrower = new OwnerAlerts({ config, fetch: () => Promise.reject("plain string") })
    expect(await thrower.send({ severity: "info", key: "k", title: "t" })).toEqual({
      status: "failed",
      reason: "could not reach Telegram (Error)",
    })
    // @ts-expect-error: a level that doesn't exist
    expect(await alerts.send({ severity: "panic", key: "k", title: "t" })).toEqual({
      status: "failed",
      reason: "unknown severity",
    })
  })
})
