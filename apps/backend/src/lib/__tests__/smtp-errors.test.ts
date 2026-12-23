import { createServer, type AddressInfo, type Socket } from "node:net"
import { afterEach, describe, expect, it } from "vitest"

import { EmailSender, smtpConfig } from "../email"
import { smtpSendError } from "../smtp-errors"

let close = () => {}
afterEach(() => close())

/** A real, tiny mail server that answers as told. `null` cuts the connection instead. */
async function serverThat(answers: Record<string, string | null>): Promise<number> {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    let inMessage = false
    socket.on("error", () => {})
    socket.write("220 test\r\n")
    socket.on("data", (chunk) => {
      for (const line of chunk.toString().split("\r\n").filter(Boolean)) {
        if (inMessage && line !== ".") continue
        const command = inMessage ? "END" : (line.split(/[ :]/)[0] ?? "").toUpperCase()
        inMessage = false
        const answer =
          command in answers ? answers[command] : command === "DATA" ? "354 go" : "250 ok"
        if (answer === null) return void socket.destroy()
        if (answer?.startsWith("354")) inMessage = true
        socket.write(`${answer}\r\n`)
      }
    })
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  close = () => {
    sockets.forEach((socket) => socket.destroy())
    server.close()
  }
  return (server.address() as AddressInfo).port
}

async function failureOn(port: number) {
  const sender = new EmailSender(smtpConfig({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port) }))
  const error = await sender
    .send({ to: "customer@example.com", subject: "Hi", text: "Hello" })
    .then(() => null, smtpSendError)
  return error && { failure: error.failure, canRetry: error.canRetry, message: error.message }
}

describe("smtpSendError, against a real connection", () => {
  it.each([
    [
      "the address does not exist",
      { RCPT: "550 no customer@example.com" },
      "invalid_recipient",
      false,
    ],
    ["the mailbox is busy", { RCPT: "450 later" }, "temporary", true],
    ["the text is refused", { END: "554 spam" }, "rejected", false],
    ["the server is busy", { DATA: "451 later" }, "temporary", true],
    ["the line breaks after the text was sent", { END: null }, "unknown", false],
  ])("when %s", async (_what, answers, failure, canRetry) => {
    const result = await failureOn(await serverThat(answers))
    expect(result).toEqual({ failure, canRetry, message: `The message was not sent (${failure})` })
  })

  it("tries again later when nothing answers", async () => {
    const port = await serverThat({})
    close()
    expect(await failureOn(port)).toMatchObject({ failure: "temporary", canRetry: true })
  })

  it("sends when the server accepts", async () => {
    expect(await failureOn(await serverThat({}))).toBeNull()
  })
})

describe("smtpSendError, from nodemailer's fields", () => {
  it.each([
    [{ code: "EAUTH", responseCode: 535 }, "not_set_up"],
    [{ code: "EAUTH" }, "not_set_up"],
    [{ code: "EAUTH", responseCode: 454 }, "temporary"],
    [{ code: "EENVELOPE" }, "invalid_recipient"],
    [{ code: "EDNS" }, "temporary"],
    [{ code: "ETIMEDOUT", timeoutType: "CONNECT_TIMEOUT" }, "temporary"],
    [{ code: "ETIMEDOUT", timeoutType: "GREETING_TIMEOUT" }, "temporary"],
    [{ code: "ETIMEDOUT", timeoutType: "SOCKET_TIMEOUT" }, "unknown"],
    [undefined, "unknown"],
  ])("%j → %s", (error, failure) => {
    expect(smtpSendError(error).failure).toBe(failure)
  })
})
