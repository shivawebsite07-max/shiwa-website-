/**
 * Sends one test email with the SMTP settings in .env, to prove email works from your computer (Task 2A.3).
 *
 * Run (with `pnpm dev:up` running):   pnpm email:test you@example.com
 * Or directly:   cd apps/backend && pnpm exec medusa exec ./src/scripts/send-test-email.ts you@example.com
 *
 * With the default settings the email lands in Mailpit (http://localhost:8025). With the Gmail settings from
 * infra/email/README.md it really goes out, and the README shows how to check SPF, DKIM and DMARC.
 * Prints the address masked and never prints the password.
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { formatIstDateTime } from "../lib/time"
import { EmailSender, maskEmail, smtpConfig } from "../lib/email"

export default async function sendTestEmail({ container, args }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const to = args[0]?.trim()
  if (!to) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Give the address to send to, e.g. pnpm email:test you@example.com",
    )
  }
  const config = smtpConfig(process.env)
  const sender = new EmailSender(config)
  const sentAt = formatIstDateTime(new Date())
  const result = await sender.send({
    to,
    subject: "Shiva Jewel: test email",
    text: [
      "This is a test email from the Shiva Jewel store on your computer.",
      `Sent through ${config.host}:${config.port} at ${sentAt}.`,
      "If you can read this, email sending works.",
    ].join("\n"),
    html: [
      "<p>This is a test email from the Shiva Jewel store on your computer.</p>",
      `<p>Sent through ${config.host}:${config.port} at ${sentAt}.</p>`,
      "<p>If you can read this, email sending works.</p>",
    ].join(""),
  })
  if (result.accepted < 1) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `The server did not accept the email for ${maskEmail(to)}.`,
    )
  }
  logger.info(
    `Test email sent to ${maskEmail(to)} through ${config.host}:${config.port} (message id ${result.messageId}).`,
  )
}
