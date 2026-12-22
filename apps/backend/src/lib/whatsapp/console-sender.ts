import type { EmailSender } from "../email"
import { maskPhone } from "../phone"
import { smtpSendError } from "../smtp-errors"
import type { TemplateComponents, WhatsAppResult, WhatsAppSender } from "./types"

/** example.com is reserved for tests, so this address belongs to nobody. */
export const TEST_INBOX_ADDRESS = "whatsapp-test@example.com"

/**
 * Stands in for WhatsApp until Phase 10: the message lands in the test inbox (http://localhost:8025), where the
 * owner and the tests can read it. `inbox` must send to Mailpit, never to a real mail server (testInbox()).
 */
export class ConsoleSender implements WhatsAppSender {
  constructor(private readonly inbox: Pick<EmailSender, "send">) {}

  async sendTemplate(
    to: string,
    templateName: string,
    language: string,
    { body, copyCode }: TemplateComponents,
    _idempotencyKey: string,
  ): Promise<WhatsAppResult> {
    const lines = [
      `This message would go to ${maskPhone(to)} on WhatsApp.`,
      "",
      `Template: ${templateName} (${language})`,
      ...body.map((value, index) => `{{${index + 1}}} = ${value}`),
      ...(copyCode ? [`Button "Copy code": ${copyCode}`] : []),
    ]
    try {
      const { messageId } = await this.inbox.send({
        to: TEST_INBOX_ADDRESS,
        subject: `WhatsApp test: ${templateName} for ${maskPhone(to)}`,
        text: lines.join("\n"),
      })
      return { provider: "console", messageId }
    } catch (error) {
      throw smtpSendError(error)
    }
  }
}
