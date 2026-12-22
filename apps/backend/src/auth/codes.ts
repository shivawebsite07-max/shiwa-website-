/**
 * Login codes (Task 4.2; PRD AC-01, CO-02, §12; tests T21 and T37). Design: docs/adr/0014. Nothing here looks up a
 * customer, so no answer can tell whether an account exists.
 */
import { createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from "node:crypto"
import { isIPv6 } from "node:net"
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { requireEnv } from "../lib/env"
import { alertOwner } from "../lib/owner-alerts"
import { queueMessage } from "../messaging/queue"
import { LOGINS_MODULE } from "../modules/logins"
import type LoginsModuleService from "../modules/logins/service"
import type { AddCodeResult, CodePurpose, LimitName } from "../modules/logins/service"
import { getSetting } from "../settings"
import type { Receiver } from "./receiver"

export const CODE_MINUTES = 5

export const loginsOf = (container: MedusaContainer): LoginsModuleService =>
  container.resolve(LOGINS_MODULE)

/** A keyed hash: without the shop's secret nobody can try all codes or phone numbers against it. */
function hash(...parts: string[]): string {
  const secret = requireEnv(process.env, "COOKIE_SECRET")
  const key = Buffer.from(hkdfSync("sha256", secret, "", "shiva-jewel/login-codes/v1", 32))
  return createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex")
}

export const receiverHash = ({ channel, to }: Receiver): string => hash("receiver", channel, to)

/** One home connection owns a whole /64 of IPv6 addresses, so they count as one visitor. */
export function networkOf(ip: string): string {
  const plain = ip.replace(/^::ffff:(?=\d+\.)/i, "")
  if (!isIPv6(plain)) return plain
  const [head = "", tail = ""] = plain.toLowerCase().split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const zeros = Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0")
  const groups = plain.includes("::") ? [...left, ...zeros, ...right] : left
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")
}

/** 32 letters: a message key may not hold anything that looks like a phone number. */
const newRequestId = (): string =>
  `code_${randomBytes(16)
    .toString("hex")
    .replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)] as string)}`

/** Which customer the code is for, when somebody who is logged in adds a phone or email. */
type Use = { purpose: CodePurpose; receiver: Receiver; customerId?: string }

const codeHash = (requestId: string, { purpose, receiver, customerId = "" }: Use, code: string) =>
  hash("code", requestId, purpose, receiver.channel, receiver.to, customerId, code)

export type CodeRequestResult =
  { ok: true; request_id: string } | Extract<AddCodeResult, { ok: false }>

export async function requestCode(
  container: MedusaContainer,
  use: Use,
  ip: string,
): Promise<CodeRequestResult> {
  const { channel, to } = use.receiver
  const settings = await getSetting(container, "login_codes")
  const id = newRequestId()
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const added = await loginsOf(container).addCode(
    {
      id,
      purpose: use.purpose,
      channel,
      receiver_hash: receiverHash(use.receiver),
      ip_hash: hash("ip", networkOf(ip)),
      code_hash: codeHash(id, use, code),
      valid_minutes: CODE_MINUTES,
    },
    {
      per_receiver_10_min: settings.per_receiver_10_min,
      per_receiver_day: settings.per_receiver_day,
      per_ip_hour: settings.per_ip_hour,
      per_channel_day: channel === "email" ? settings.email_per_day : settings.whatsapp_per_day,
    },
  )
  if (!added.ok) return added
  for (const limit of added.reached) void tellOwner(container, limit, channel)
  await queueMessage(container, {
    event: "auth.login_code",
    channel,
    to,
    template: "login_code",
    params: { code, minutes: CODE_MINUTES },
    idempotencyKey: `login-code:${id}`,
    expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
  })
  return { ok: true, request_id: id }
}

/** Reported when the last allowed code goes out, so exactly once each time a limit fills up. */
async function tellOwner(container: MedusaContainer, limit: LimitName, channel: string) {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  if (limit === "per_channel_day") {
    await alertOwner(logger, {
      severity: "critical",
      key: `login-codes:day:${channel}`,
      title: `Today's limit for ${channel} login codes is used up`,
      details:
        "Nobody gets a new code on this channel until midnight. If you didn't expect this many, it may be an attack. You can change the limit in admin, Login codes.",
    })
  } else if (limit === "per_ip_hour") {
    await alertOwner(logger, {
      severity: "warning",
      key: "login-codes:ip",
      title: "One internet address asked for too many login codes",
      details:
        "It gets no more codes for now. Many customers can share one address, for example an office or a mobile network.",
    })
  }
}

export type CodeCheck =
  { result: "right" } | { result: "wrong"; attempts_left: number } | { result: "gone" }

/** "gone": unknown, too old, already used or tried too often. The visitor gets the same answer for all of them. */
export async function checkCode(
  container: MedusaContainer,
  use: Use,
  requestId: string,
  code: string,
): Promise<CodeCheck> {
  const logins = loginsOf(container)
  const attempt = await logins.takeAttempt(requestId)
  const given = Buffer.from(codeHash(requestId, use, code), "hex")
  // Compared also when there is nothing to compare with, so both take the same time
  const same = timingSafeEqual(
    given,
    attempt ? Buffer.from(attempt.code_hash, "hex") : Buffer.alloc(32),
  )
  if (!attempt) return { result: "gone" }
  if (!same) {
    return attempt.attempts_left > 0
      ? { result: "wrong", attempts_left: attempt.attempts_left }
      : { result: "gone" }
  }
  return (await logins.useCode(requestId)) ? { result: "right" } : { result: "gone" }
}
