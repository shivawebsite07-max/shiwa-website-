/**
 * Login codes (Task 4.2; PRD AC-01, CO-02, §12; tests T21 and T37). Design: docs/adr/0014. Nothing here looks up a
 * customer, so no answer can tell whether an account exists.
 */
import { randomInt, timingSafeEqual } from "node:crypto"
import { isIPv6 } from "node:net"
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { letterId } from "../lib/letter-id"
import { alertOwner } from "../lib/owner-alerts"
import { queueMessage } from "../messaging/queue"
import type { TemplateName } from "../messaging/templates"
import { LOGINS_MODULE } from "../modules/logins"
import type LoginsModuleService from "../modules/logins/service"
import type { AddCodeResult, CodePurpose, LimitName } from "../modules/logins/service"
import type { Channel } from "../modules/messages/service"
import { getSetting, type Setting } from "../settings"
import { keyedHash } from "./keyed-hash"
import type { Receiver } from "./receiver"

export const loginsOf = (container: MedusaContainer): LoginsModuleService =>
  container.resolve(LOGINS_MODULE)

const hash = (...parts: string[]): string => keyedHash("login-codes", ...parts)

export const receiverHash = ({ channel, to }: Receiver): string => hash("receiver", channel, to)

/**
 * One mailbox, for the limits only: most mail services ignore "+something" before the @, and Gmail also ignores dots.
 * Logins use the address exactly as it was typed.
 */
export function mailboxOf(email: string): string {
  const at = email.lastIndexOf("@")
  const domain = email.slice(at + 1).replace(/^googlemail\.com$/, "gmail.com")
  const name = email.slice(0, at).replace(/(?<=.)\+.*$/, "")
  return `${domain === "gmail.com" ? name.replaceAll(".", "") : name}@${domain}`
}

const limitHash = ({ channel, to }: Receiver): string =>
  receiverHash({ channel, to: channel === "email" ? mailboxOf(to) : to })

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

/** `about`: the customer who changes a contact or deletes the account, or the order to open. The code works for nothing else. */
export type CodeUse = {
  purpose: Exclude<CodePurpose, "confirm_marketing">
  receiver: Receiver
  about?: string
}

const codeHash = (requestId: string, { purpose, receiver, about = "" }: CodeUse, code: string) =>
  hash("code", requestId, purpose, receiver.channel, receiver.to, about, code)

const TEMPLATE_FOR = {
  login: "login_code",
  confirm_change: "change_code",
  add_contact: "login_code",
  order_details: "order_code",
  delete_account: "deletion_code",
} as const satisfies Record<CodeUse["purpose"], TemplateName>

/**
 * How much of the shop's daily limit this purpose may use up. Anybody can ask for a login code or tick the marketing
 * box, so a part stays free for customers who are logged in or have an order.
 */
export function dailyShare(purpose: CodePurpose, perDay: number): number {
  if (purpose === "login") return perDay - Math.min(50, Math.floor(perDay / 10))
  if (purpose === "confirm_marketing") return Math.floor(perDay / 2)
  return perDay
}

type Place = {
  id: string
  purpose: CodePurpose
  receiver: Receiver
  code_hash: string
  valid_minutes: number
}

/** Counts one message against all limits, or says which limit is full. */
export async function takePlace(
  container: MedusaContainer,
  { receiver, ...place }: Place,
  ip: string,
  perReceiver?: Pick<Setting<"login_codes">, "per_receiver_10_min" | "per_receiver_day">,
): Promise<AddCodeResult> {
  const { channel } = receiver
  const settings = { ...(await getSetting(container, "login_codes")), ...perReceiver }
  const perDay = channel === "email" ? settings.email_per_day : settings.whatsapp_per_day
  const added = await loginsOf(container).addCode(
    {
      ...place,
      channel,
      receiver_hash: limitHash(receiver),
      ip_hash: hash("ip", networkOf(ip)),
    },
    {
      per_receiver_10_min: settings.per_receiver_10_min,
      per_receiver_day: settings.per_receiver_day,
      per_ip_hour: settings.per_ip_hour,
      per_channel_day: dailyShare(place.purpose, perDay),
    },
  )
  if (added.ok) {
    for (const limit of added.reached) void tellOwner(container, limit, place.purpose, channel)
  }
  return added
}

export type CodeRequestResult =
  { ok: true; request_id: string; valid_minutes: number } | Extract<AddCodeResult, { ok: false }>

export async function requestCode(
  container: MedusaContainer,
  use: CodeUse,
  ip: string,
): Promise<CodeRequestResult> {
  const { purpose, receiver } = use
  const id = letterId("code")
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const { code_valid_minutes: minutes } = await getSetting(container, "login_codes")
  const added = await takePlace(
    container,
    { id, purpose, receiver, code_hash: codeHash(id, use, code), valid_minutes: minutes },
    ip,
  )
  if (!added.ok) return added
  await queueMessage(container, {
    event: `auth.${TEMPLATE_FOR[purpose]}`,
    channel: receiver.channel,
    to: receiver.to,
    template: TEMPLATE_FOR[purpose],
    params: { code, minutes },
    idempotencyKey: `login-code:${id}`,
    expiresAt: new Date(Date.now() + minutes * 60_000),
    ...(purpose === "order_details" && use.about ? { orderId: use.about } : {}),
  })
  return { ok: true, request_id: id, valid_minutes: minutes }
}

/** Reported when the last allowed code goes out, so exactly once each time a limit fills up. */
async function tellOwner(
  container: MedusaContainer,
  limit: LimitName,
  purpose: CodePurpose,
  channel: Channel,
) {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  if (limit === "per_channel_day" && purpose === "confirm_marketing") {
    await alertOwner(logger, {
      severity: "warning",
      key: "login-codes:marketing",
      title: "Many people were asked today to confirm offers by email",
      details:
        "No more of these emails go out until midnight. Login codes still work. If you didn't expect this many, it may be a robot.",
    })
  } else if (limit === "per_channel_day") {
    await alertOwner(logger, {
      severity: "critical",
      key: `login-codes:day:${channel}`,
      title: `Today's limit for ${channel} login codes is used up`,
      details:
        "Nobody gets a new login code on this channel until midnight. A small part is kept for customers who are already logged in or track an order. If you didn't expect this many, it may be an attack. You can change the limit in admin, Login codes.",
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
  use: CodeUse,
  requestId: string,
  code: string,
): Promise<CodeCheck> {
  const logins = loginsOf(container)
  const { code_max_attempts } = await getSetting(container, "login_codes")
  const attempt = await logins.takeAttempt(requestId, code_max_attempts)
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
