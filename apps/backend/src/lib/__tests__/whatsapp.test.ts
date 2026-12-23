import { describe, expect, it, vi } from "vitest"

import { EnvError } from "../env"
import { whatsAppSender } from "../whatsapp"
import { assertMessageSettings, testInbox, whatsAppProvider } from "../whatsapp/config"
import { ConsoleSender, TEST_INBOX_ADDRESS } from "../whatsapp/console-sender"

const live = {
  APP_ENV: "production",
  SMTP_HOST: "smtp.example.com",
  SMTP_USER: "shop@example.com",
  SMTP_PASSWORD: "fake",
}

describe("whatsAppProvider", () => {
  it("uses the test inbox on a laptop, and nothing on the live shop", () => {
    expect(whatsAppProvider({})).toBe("console")
    expect(whatsAppProvider({ APP_ENV: "staging" })).toBe("console")
    expect(whatsAppProvider({ APP_ENV: "production" })).toBe("off")
    expect(whatsAppProvider({ WHATSAPP_PROVIDER: "off" })).toBe("off")
  })

  it.each([
    [{ ...live, WHATSAPP_PROVIDER: "console" }, /live shop refuses it/],
    [{ WHATSAPP_PROVIDER: "meta" }, /not built yet/],
    [{ WHATSAPP_PROVIDER: "sms" }, /must be "console" or "off"/],
  ])("refuses %j", (env, message) => {
    expect(() => whatsAppProvider(env)).toThrow(EnvError)
    expect(() => whatsAppProvider(env)).toThrow(message)
  })
})

describe("assertMessageSettings", () => {
  it("lets a laptop use the test inbox, and the live shop a real email account", () => {
    expect(() => assertMessageSettings({})).not.toThrow()
    expect(() => assertMessageSettings(live)).not.toThrow()
  })

  it.each([
    ["the test inbox for email (by default)", { APP_ENV: "production" }, /test inbox/],
    ["Mailpit for email", { APP_ENV: "production", SMTP_HOST: "mailpit" }, /test inbox/],
    ["the test inbox for WhatsApp", { ...live, WHATSAPP_PROVIDER: "console" }, /live shop refuses/],
  ])("stops the live shop with %s", (_what, env, message) => {
    expect(() => assertMessageSettings(env)).toThrow(message)
  })

  it("stops wrong settings on a laptop too", () => {
    expect(() => assertMessageSettings({ SMTP_PORT: "abc" })).toThrow(/SMTP_PORT/)
    expect(() => assertMessageSettings({ TEST_INBOX_HOST: "smtp.gmail.com" })).toThrow(
      /on this computer/,
    )
  })
})

describe("the test inbox", () => {
  it("is never a mail server outside this computer", () => {
    expect(testInbox({ SMTP_HOST: "smtp.gmail.com" })).toEqual({ host: "localhost", port: 1025 })
    expect(testInbox({ TEST_INBOX_HOST: "mailpit" })).toEqual({ host: "mailpit", port: 1025 })
    expect(() => testInbox({ TEST_INBOX_PORT: "0" })).toThrow(/port number/)
  })

  it("shows the template and code, with the phone number masked", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "<1@test>", accepted: 1, rejected: 0 })
    const result = await new ConsoleSender({ send }).sendTemplate(
      "+919812345610",
      "sj_login_otp",
      "en",
      { body: ["482913"], copyCode: "482913" },
      "key-12345",
    )
    expect(result).toEqual({ provider: "console", messageId: "<1@test>" })
    const message = send.mock.calls[0]?.[0]
    expect(message.to).toBe(TEST_INBOX_ADDRESS)
    expect(message.subject).toBe("WhatsApp test: sj_login_otp for 98******10")
    expect(message.text).toContain("{{1}} = 482913")
    expect(message.text).toContain('Button "Copy code": 482913')
    expect(JSON.stringify(message)).not.toContain("9812345610")
  })

  it("answers with a SendError when the inbox is not running", async () => {
    const send = vi.fn().mockRejectedValue({ code: "ESOCKET", originalCode: "ECONNREFUSED" })
    await expect(
      new ConsoleSender({ send }).sendTemplate("+919812345610", "x", "en", { body: [] }, "k"),
    ).rejects.toMatchObject({ failure: "temporary" })
  })

  it("builds a sender, or none when WhatsApp is off", () => {
    expect(whatsAppSender({})).toBeInstanceOf(ConsoleSender)
    expect(whatsAppSender({ WHATSAPP_PROVIDER: "off" })).toBeNull()
  })
})
