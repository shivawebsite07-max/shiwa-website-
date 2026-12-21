import type { Logger } from "@medusajs/framework/types"

import { OwnerAlerts, telegramConfig, type Alert } from "./telegram"

let alerts: OwnerAlerts | undefined

/**
 * Tells the owner on Telegram, and always writes the log. Never throws: a broken alert must not break the work
 * that raised it. One sender per process, so its limits on repeated messages hold.
 */
export async function alertOwner(logger: Logger, alert: Alert): Promise<void> {
  alerts ??= new OwnerAlerts({ config: telegramConfig(process.env) })
  logger.error(`Owner alert (${alert.severity}): ${alert.title}. ${alert.details ?? ""}`)
  const result = await alerts.send(alert)
  if (result.status === "failed") logger.warn(`The Telegram alert was not sent: ${result.reason}`)
}
