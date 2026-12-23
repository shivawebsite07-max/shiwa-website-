/**
 * Marketing by email for people without an account (CO-09, Task 4.5). Anybody can type somebody else's address at
 * checkout, so the ticked box only sends an email with a link. The yes counts when it comes through that link, which
 * only the owner of the mailbox has. The same link says no at any time. Design: docs/adr/0017.
 */
import type { MedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { clientIp } from "../api/_lib"
import { receiverHash, takePlace } from "../auth/codes"
import { readReceiver } from "../auth/receiver"
import { sqlFrom } from "../lib/db"
import { requireEnv } from "../lib/env"
import { letterId } from "../lib/letter-id"
import { seal, unseal } from "../lib/seal"
import { storefrontUrl } from "../lib/storefront-url"
import { queueMessage } from "../messaging/queue"
import { saveChoices, withdrawFrom } from "./consent"
import { NOTICE_VERSIONS } from "./notice"

/** To agree. Stopping works for ever. */
export const LINK_DAYS = 7
const PURPOSE = "marketing-link"
/** Nobody needs more, and nobody shall get many because of somebody else */
const LIMITS = { per_receiver_10_min: 1, per_receiver_day: 2 }

const linkSchema = z.object({
  email: z.email(),
  notice_version: z.enum(NOTICE_VERSIONS),
  made_at: z.number(),
})
type Link = z.output<typeof linkSchema>
const cookieSecret = () => requireEnv(process.env, "COOKIE_SECRET")

/** Encrypted, so the address of the page shows no email. */
export const marketingToken = (link: Link): string => seal(link, PURPOSE, cookieSecret())

const wrongLink = () =>
  new MedusaError(
    MedusaError.Types.INVALID_DATA,
    "This link is not complete. Please open it again.",
  )

/** Sends the link. When a limit is full nothing goes out, and the visitor isn't told: the box isn't worth an error. */
export async function askToConfirm(
  req: MedusaRequest,
  email: string,
  notice_version: string,
): Promise<void> {
  const receiver = readReceiver({ email })
  const id = letterId("code")
  const place = await takePlace(
    req.scope,
    // There is no code to check: the hash fits nothing, and it ends at once
    {
      id,
      purpose: "confirm_marketing",
      receiver,
      code_hash: receiverHash(receiver),
      valid_minutes: 0,
    },
    clientIp(req),
    LIMITS,
  )
  if (!place.ok) return
  const link = linkSchema.parse({ email: receiver.to, notice_version, made_at: Date.now() })
  await queueMessage(req.scope, {
    event: "privacy.confirm_marketing",
    ...receiver,
    template: "confirm_marketing",
    // After the #, so it reaches no server log on the way
    params: { link: `${storefrontUrl(process.env)}/offers#${marketingToken(link)}` },
    idempotencyKey: `confirm-marketing:${id}`,
  })
}

/** Yes or no through the link. */
export async function answerLink(req: MedusaRequest, token: string, yes: boolean): Promise<void> {
  let link: Link
  try {
    link = linkSchema.parse(unseal(token, PURPOSE, cookieSecret()))
  } catch {
    throw wrongLink()
  }
  // The account first, if there is one
  const customers = await sqlFrom(req.scope)<{ id: string }>(
    `select id from customer where lower(email) = ? and deleted_at is null order by has_account desc, created_at desc`,
    [link.email],
  )
  if (!yes) {
    const ids = customers.map(({ id }) => id)
    return withdrawFrom(req, ids, ["marketing_email"], "email_link")
  }
  const [first] = customers
  if (!first || Date.now() - link.made_at > LINK_DAYS * 86_400_000) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "This link is too old to say yes. You can say yes again at your next order, or in your account.",
    )
  }
  await saveChoices(
    req,
    { customer_id: first.id },
    { marketing_email: true },
    { source: "email_link", notice_version: link.notice_version },
  )
}
