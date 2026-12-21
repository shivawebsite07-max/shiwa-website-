/**
 * Real SMTP: sends through the Mailpit container from `pnpm dev:up` (port 1025) and reads it back from
 * Mailpit's API (port 8025). Proves the whole path a Gmail send takes, without sending anything outside.
 */
import { randomUUID } from "node:crypto"
import { describe, expect, it } from "vitest"

import { EmailSender, smtpConfig } from "../email"

const MAILPIT_API = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025/api/v1"

describe("EmailSender against Mailpit", () => {
  it("delivers a message that Mailpit received with our subject and From", async () => {
    const subject = `Integration test ${randomUUID()}`
    const sender = new EmailSender(
      smtpConfig({
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: "1025",
        EMAIL_FROM: "Shiva Jewel <shop@example.com>",
      }),
    )
    const result = await sender.send({
      to: "customer@example.com",
      subject,
      text: "Hello from the test",
    })
    expect(result.accepted).toBe(1)

    const response = await fetch(
      `${MAILPIT_API}/search?query=${encodeURIComponent(`subject:"${subject}"`)}`,
    )
    expect(response.ok).toBe(true)
    const body = (await response.json()) as {
      messages: { Subject: string; From: { Address: string; Name: string } }[]
    }
    expect(body.messages).toHaveLength(1)
    expect(body.messages[0]).toMatchObject({
      Subject: subject,
      From: { Address: "shop@example.com", Name: "Shiva Jewel" },
    })
  })
})
