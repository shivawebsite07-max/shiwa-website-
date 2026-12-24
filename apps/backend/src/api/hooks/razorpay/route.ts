/**
 * POST /hooks/razorpay (Task 6.3; PRD §10 "eight rules", §9; ADR 0024, section 4). Check the signature, save, answer. The work is done
 * later (src/checkout/process-event.ts): Razorpay waits 5 seconds at most, and switches the webhook off after 24 hours of failures.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { RAZORPAY } from "../../../checkout/attempts"
import { PAYMENT_EVENT_RECEIVED, saveEvent } from "../../../checkout/payment-events"
import { sqlFrom } from "../../../lib/db"
import { alertOwner } from "../../../lib/owner-alerts"
import {
  bodyHash,
  eventIdOf,
  hasSignature,
  readWebhook,
  webhookSecrets,
} from "../../../lib/razorpay"
import { reportFalseWebhook } from "../../../lib/security-log"
import { clientIp } from "../../_lib"

const NUDGE_MS = 500

/** The queue only makes it quick. Without it the job of every minute takes the event, so nobody waits for a broken Redis. */
async function nudge(container: MedusaContainer, id: string): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const tooLong = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, NUDGE_MS)
  })
  const sent = Promise.resolve()
    .then(() =>
      container
        .resolve(Modules.EVENT_BUS)
        .emit(
          { name: PAYMENT_EVENT_RECEIVED, data: { id } },
          { priority: 5, attempts: 1, removeOnFail: true },
        ),
    )
    .catch(() => undefined)
  await Promise.race([sent, tooLong])
  clearTimeout(timer)
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const secrets = webhookSecrets(process.env)
  const raw: unknown = req.rawBody
  const signature = req.headers["x-razorpay-signature"]
  if (
    !Buffer.isBuffer(raw) ||
    typeof signature !== "string" ||
    !secrets.some((secret) => hasSignature(raw, signature, secret))
  ) {
    reportFalseWebhook(req, {
      ip: clientIp(req),
      route: "/hooks/razorpay",
      problem: secrets.length === 0 ? "no_secret_set" : signature ? "wrong" : "missing",
    })
    res.status(400).json({ message: "The signature is missing or wrong" })
    return
  }

  const sql = sqlFrom(req.scope)
  const hash = bodyHash(raw)
  const event = { ...readWebhook(req.body), provider: RAZORPAY, hash }
  let { id, saved } = await saveEvent(sql, {
    ...event,
    eventId: eventIdOf(req.headers["x-razorpay-event-id"], hash),
  })
  if (saved === "other_message") {
    // The id isn't signed, the message is. So the message is saved under its own hash, and nothing gets lost
    ;({ id, saved } = await saveEvent(sql, { ...event, eventId: `sha256:${hash}` }))
    if (saved === "new") {
      void alertOwner(req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
        severity: "warning",
        key: "webhook:razorpay:event_id",
        title: "Razorpay used one event id for two messages",
        details: `Both were saved and are handled. Payment event ${id}. Tell Claude if it happens again.`,
      })
    }
  }
  if (saved === "new") await nudge(req.scope, id)
  res.json({ ok: true })
}
