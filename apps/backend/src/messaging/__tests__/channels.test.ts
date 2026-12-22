import { describe, expect, it, vi } from "vitest"

import { channelsFrom, emailChannel, whatsAppChannel, type Outgoing } from "../channels"
import { TEMPLATES } from "../templates"

const login = (to: string): Outgoing => ({
  to,
  template: "login_code",
  language: "en",
  params: { code: "482913", minutes: 5 },
  idempotencyKey: "key-12345",
})

describe("login_code", () => {
  it("shows the code in the email, but not in the subject", () => {
    const email = TEMPLATES.login_code.email({ code: "482913", minutes: 5 })
    expect(email.subject).not.toMatch(/\d/)
    expect(email.text).toContain("482913 is your Shiva Jewel login code")
    expect(email.text).toContain("5 minutes")
    expect(email.html).toContain("482913")
  })

  it.each([
    { code: "12345", minutes: 5 },
    { code: "<b>1</b>", minutes: 5 },
    { code: "482913", minutes: 0 },
    { code: "482913", minutes: 5, extra: 1 },
  ])("refuses %j", (params) => {
    expect(TEMPLATES.login_code.params.safeParse(params).success).toBe(false)
  })
})

describe("channels", () => {
  it("sends an email", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "<1@test>", accepted: 1, rejected: 0 })
    expect(await emailChannel({ send }, "smtp")(login("a@example.com"))).toEqual({
      provider: "smtp",
      messageId: "<1@test>",
    })
    expect(send.mock.calls[0]?.[0]).toMatchObject({ to: "a@example.com" })
  })

  it("counts an email nobody accepted as refused", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "<1@test>", accepted: 0, rejected: 1 })
    await expect(emailChannel({ send }, "smtp")(login("a@example.com"))).rejects.toMatchObject({
      failure: "rejected",
    })
  })

  it("sends the approved WhatsApp template", async () => {
    const sendTemplate = vi.fn().mockResolvedValue({ provider: "console", messageId: "1" })
    await whatsAppChannel({ sendTemplate })(login("+919812345610"))
    expect(sendTemplate).toHaveBeenCalledWith(
      "+919812345610",
      "sj_login_otp",
      "en",
      { body: ["482913"], copyCode: "482913" },
      "key-12345",
    )
  })

  it("refuses WhatsApp while it is off", async () => {
    const { whatsapp } = channelsFrom({ WHATSAPP_PROVIDER: "off" })
    await expect(whatsapp(login("+919812345610"))).rejects.toMatchObject({ failure: "not_set_up" })
  })
})
