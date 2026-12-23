/** Shared by the routes that ask for and check codes (Task 4.2). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { checkCode, requestCode, type CodeCheck, type CodeUse } from "../../../auth/codes"
import { alertOwner } from "../../../lib/owner-alerts"
import { checkHuman } from "../../../lib/turnstile"
import { whatsAppProvider } from "../../../lib/whatsapp/config"
import { getSetting } from "../../../settings"
import { clientIp } from "../../_lib"

export const receiverFields = {
  email: z.string().max(254).optional(),
  phone: z.string().max(25).optional(),
}
export const turnstileToken = z.string().min(1).max(2048)
export const codeFields = {
  ...receiverFields,
  request_id: z.string().regex(/^code_[a-p]{32}$/),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6 digits of the code"),
}

/** Which ways to log in customers can use now */
export async function loginMethods(container: MedusaContainer) {
  const settings = await getSetting(container, "login_codes")
  return {
    email: settings.email_per_day > 0,
    whatsapp:
      settings.whatsapp_login &&
      settings.whatsapp_per_day > 0 &&
      whatsAppProvider(process.env) !== "off",
  }
}

function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return minutes === 1 ? "1 minute" : `${minutes} minutes`
  const hours = Math.ceil(minutes / 60)
  return hours === 1 ? "1 hour" : `${hours} hours`
}

/**
 * Checks that a person is asking, then sends a code. Answers the request itself. `onlyIf` runs in between; when it
 * says no, it has answered. `more` is added to the answer.
 */
export async function answerCodeRequest(
  req: MedusaRequest,
  res: MedusaResponse,
  use: CodeUse,
  token: string,
  { more = {}, onlyIf }: { more?: object; onlyIf?: () => Promise<boolean> } = {},
): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const { channel } = use.receiver
  if (!(await loginMethods(req.scope))[channel]) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      channel === "email"
        ? "Codes by email are not available right now. You can still check out as a guest."
        : "Codes on WhatsApp are not available yet. Please use your email address.",
    )
  }
  const ip = clientIp(req)
  const human = await checkHuman(token, ip, process.env)
  if (human.result === "wrong") {
    res.status(400).json({
      type: "human_check_failed",
      message: "We couldn't check that you're a person. Please try again.",
    })
    return
  }
  if (human.result === "down") {
    await alertOwner(req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
      severity: "critical",
      key: "login-codes:turnstile",
      title: "Customers can't log in: the Turnstile check doesn't work",
      details: `Reason: ${human.reasons.join(", ") || "unknown"}. Check Cloudflare and TURNSTILE_SECRET_KEY.`,
    })
    res.status(503).json({
      type: "human_check_unavailable",
      message: "Login isn't working right now. Please try again in a few minutes.",
    })
    return
  }
  if (onlyIf && !(await onlyIf())) return
  const result = await requestCode(req.scope, use, ip)
  if (!result.ok) {
    res.setHeader("Retry-After", String(result.wait_seconds))
    res.status(429).json({
      type: "too_many_requests",
      message: `Too many codes were asked for. Please try again in ${waitText(result.wait_seconds)}.`,
      retry_after: result.wait_seconds,
    })
    return
  }
  const { request_id, valid_minutes } = result
  res.status(200).json({ request_id, valid_minutes, ...more })
}

/** True when the code is right. Otherwise the answer has been sent. */
export async function acceptCode(
  req: MedusaRequest,
  res: MedusaResponse,
  use: CodeUse,
  { request_id, code }: { request_id: string; code: string },
): Promise<boolean> {
  res.setHeader("Cache-Control", "no-store")
  const check: CodeCheck = await checkCode(req.scope, use, request_id, code)
  if (check.result === "right") return true
  if (check.result === "wrong") {
    const { attempts_left } = check
    res.status(400).json({
      type: "wrong_code",
      message: `This code is not right. You have ${attempts_left} ${attempts_left === 1 ? "try" : "tries"} left.`,
      attempts_left,
    })
  } else {
    res.status(400).json({
      type: "code_expired",
      message: "This code doesn't work any more. Please ask for a new one.",
    })
  }
  return false
}
