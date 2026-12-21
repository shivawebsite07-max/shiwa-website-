/**
 * Sends one test alert to the owner's Telegram chat, to prove owner alerts work (Task 2A.5).
 *
 * Run (with `pnpm dev:up` running):   pnpm alert:test
 * Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env (setup: infra/cloudflare/README-2A.md, "Telegram
 * owner alerts"). Never prints the token.
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { formatIstDateTime } from "../lib/time"
import { OwnerAlerts, telegramConfig } from "../lib/telegram"

export default async function sendTestAlert({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const config = telegramConfig(process.env)
  if (!config) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are not set in .env. See infra/cloudflare/README-2A.md.",
    )
  }
  const result = await new OwnerAlerts({ config }).send({
    severity: "info",
    key: "test:alert",
    title: "Test alert: owner alerts work",
    details: `Sent from the ${config.environment} shop at ${formatIstDateTime(new Date())}.`,
  })
  if (result.status !== "sent") {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `The test alert was not sent: ${"reason" in result ? result.reason : result.status}`,
    )
  }
  logger.info(
    `Test alert sent to Telegram chat ${config.chatId} (message ${result.messageId ?? "?"}).`,
  )
}
