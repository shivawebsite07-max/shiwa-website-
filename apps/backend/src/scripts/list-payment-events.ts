/**
 * Shows the last 20 messages that Razorpay sent to the shop, and what came out of them (Task 6.3). Changes nothing.
 * Run (with `pnpm dev:up` running):   pnpm razorpay:events
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { formatIstDateTime } from "../lib/time"

type Row = {
  at: Date
  type: string
  payment: string | null
  own_id: boolean
  outcome: string
  error: string | null
}

export default async function listPaymentEvents({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const rows = await sqlFrom(container)<Row>(
    `select created_at as at, type, payment_id as payment, event_id not like 'sha256:%' as own_id,
       coalesce(result, status) as outcome, case when status <> 'done' then last_error end as error
     from payment_event order by created_at desc limit 20`,
  )
  if (rows.length === 0) {
    logger.info(
      "No message from Razorpay has arrived yet. Is the tunnel's address in its dashboard?",
    )
  }
  for (const { at, type, payment, own_id, outcome, error } of rows) {
    logger.info(
      [
        formatIstDateTime(at),
        type,
        payment ?? "no payment",
        `result: ${outcome}${error ? ` (${error})` : ""}`,
        own_id ? "event id: yes" : "event id: MISSING",
      ].join(" · "),
    )
  }
}
