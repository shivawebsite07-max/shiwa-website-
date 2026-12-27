import nodemailer from "nodemailer"
import { describe, expect, it, vi } from "vitest"

import { EnvError } from "../env"
import { EmailSender, maskEmail, smtpConfig, type MailTransport } from "../email"

const gmail = {
  SMTP_HOST: "smtp.gmail.com",
  SMTP_PORT: "465",
  SMTP_USER: "shop@example.com",
  SMTP_PASSWORD: "abcd efgh ijkl mnop",
  EMAIL_FROM: "Shiva Jewel <shop@example.com>",
}

describe("smtpConfig", () => {
  it("defaults to Mailpit on this computer, with no login and no TLS demand", () => {
    expect(smtpConfig({})).toEqual({
      host: "localhost",
      port: 1025,
      secure: false,
      requireTLS: false,
      auth: null,
      from: "Shiva Jewel <shop@example.com>",
    })
  })

  it("reads Gmail settings: TLS on 465, login required, app-password spaces removed", () => {
    expect(smtpConfig(gmail)).toEqual({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      requireTLS: true,
      auth: { user: "shop@example.com", pass: "abcdefghijklmnop" },
      from: "Shiva Jewel <shop@example.com>",
    })
  })

  it("uses STARTTLS (required) on port 587", () => {
    const config = smtpConfig({ ...gmail, SMTP_PORT: "587" })
    expect(config.secure).toBe(false)
    expect(config.requireTLS).toBe(true)
  })

  it("treats the Docker Mailpit service as local", () => {
    expect(smtpConfig({ SMTP_HOST: "mailpit" }).requireTLS).toBe(false)
  })

  it.each([
    [{ SMTP_PORT: "abc" }, /SMTP_PORT must be a port number/],
    [{ SMTP_PORT: "70000" }, /SMTP_PORT must be a port number/],
    [{ SMTP_HOST: "smtp.gmail.com" }, /needs SMTP_USER and SMTP_PASSWORD/],
    [{ SMTP_USER: "a@example.com" }, /SMTP_PASSWORD is empty/],
    [{ SMTP_PASSWORD: "x" }, /SMTP_USER is empty/],
    [{ EMAIL_FROM: "not an email" }, /EMAIL_FROM must look like/],
    [{ EMAIL_FROM: "Bad\r\nBcc: x@example.com <a@example.com>" }, /EMAIL_FROM must look like/],
    [{ SMTP_SECURE: "yes" }, /SMTP_SECURE must be "true" or "false"/],
  ])("refuses %j", (env, message) => {
    expect(() => smtpConfig(env)).toThrow(EnvError)
    expect(() => smtpConfig(env)).toThrow(message)
  })

  it("never puts the password in an error message", () => {
    try {
      smtpConfig({ ...gmail, EMAIL_FROM: "bad" })
    } catch (error) {
      expect((error as Error).message).not.toContain("abcd")
    }
  })
})

describe("maskEmail", () => {
  it.each([
    ["priya.sharma@gmail.com", "pr***@gmail.com"],
    ["a@example.com", "a***@example.com"],
    ["nope", "***"],
    ["@x.com", "***"],
  ])("%s → %s", (input, output) => {
    expect(maskEmail(input)).toBe(output)
  })
})

describe("EmailSender", () => {
  it("builds a real message with our From, subject and both bodies", async () => {
    const stream = nodemailer.createTransport({ streamTransport: true, buffer: true })
    const sent: string[] = []
    const transport: MailTransport = {
      async sendMail(message) {
        const info = await stream.sendMail(message)
        sent.push(String(info.message))
        return { messageId: info.messageId, accepted: [message.to], rejected: [] }
      },
    }
    const sender = new EmailSender(smtpConfig(gmail), transport)
    const result = await sender.send({
      to: "customer@example.com",
      subject: "Test from Shiva Jewel",
      text: "Hello",
      html: "<p>Hello</p>",
    })
    expect(result).toMatchObject({ accepted: 1, rejected: 0 })
    expect(result.messageId).toMatch(/^<.+>$/)
    const raw = sent[0] ?? ""
    expect(raw).toContain("From: Shiva Jewel <shop@example.com>")
    expect(raw).toContain("To: customer@example.com")
    expect(raw).toContain("Subject: Test from Shiva Jewel")
    expect(raw).toContain("text/plain")
    expect(raw).toContain("text/html")
  })

  it.each([
    [{ to: "not-an-email", subject: "s", text: "t" }],
    [{ to: "a@example.com", subject: "", text: "t" }],
    [{ to: "a@example.com", subject: "s", text: "t", bcc: "x@example.com" }],
  ])("rejects bad input before sending: %j", async (message) => {
    const sendMail = vi.fn()
    const sender = new EmailSender(smtpConfig({}), { sendMail })
    await expect(sender.send(message as never)).rejects.toThrow()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it("AD-05: sends small files with it, and refuses names that lead somewhere else", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "1", accepted: ["a"] })
    const sender = new EmailSender(smtpConfig({}), { sendMail })
    const file = {
      filename: "sales-2026-12.csv",
      content: Buffer.from("a"),
      contentType: "text/csv",
    }
    const mail = { to: "ca@example.com", subject: "Files", text: "Here" }
    await sender.send({ ...mail, attachments: [file] })
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ attachments: [file] }))
    const wrong = { ...file, filename: "../secret" }
    await expect(sender.send({ ...mail, attachments: [wrong] })).rejects.toThrow()
    expect(sendMail).toHaveBeenCalledTimes(1)
  })

  it("passes on a server failure", async () => {
    const sender = new EmailSender(smtpConfig({}), {
      sendMail: () => Promise.reject(new Error("535 Bad credentials")),
    })
    await expect(sender.send({ to: "a@example.com", subject: "s", text: "t" })).rejects.toThrow(
      "535 Bad credentials",
    )
  })
})
