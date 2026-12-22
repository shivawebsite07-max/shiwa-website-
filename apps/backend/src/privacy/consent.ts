/** Consent choices (Task 4.5; PRD GL-06, HM-11, CO-09, AC-04, §20). Design: docs/adr/0017. */
import type { MedusaRequest } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { clientIp } from "../api/_lib"
import { networkOf } from "../auth/codes"
import { keyedHash } from "../auth/keyed-hash"
import { PRIVACY_MODULE } from "../modules/privacy"
import type PrivacyModuleService from "../modules/privacy/service"
import type { Choices, ConsentRow, ConsentSource, Subject } from "../modules/privacy/service"
import { CURRENT_NOTICE, NOTICE_VERSIONS } from "./notice"

export const privacyOf = (container: MedusaContainer): PrivacyModuleService =>
  container.resolve(PRIVACY_MODULE)

export const MARKETING = ["marketing_email", "marketing_whatsapp"] as const

export const noticeVersion = z.enum(NOTICE_VERSIONS).optional()

/**
 * Saves choices with proof of when, where and under which notice. To agree, the notice that was shown must be named;
 * to withdraw, nothing is needed, so it can never be harder.
 */
export async function saveChoices(
  req: MedusaRequest,
  subject: Subject,
  choices: Choices,
  { source, notice_version }: { source: ConsentSource; notice_version?: string | undefined },
): Promise<void> {
  if (Object.values(choices).includes(true) && !notice_version) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "notice_version: name the privacy notice that was shown",
    )
  }
  await privacyOf(req.scope).recordChoices(subject, choices, {
    source,
    notice_version: notice_version ?? CURRENT_NOTICE,
    ip_hash: keyedHash("consent", "ip", networkOf(clientIp(req))),
    user_agent_hash: keyedHash("consent", "browser", req.headers["user-agent"] ?? ""),
  })
}

export type Preferences = Record<
  (typeof MARKETING)[number],
  { allowed: boolean; changed_at: Date | null }
>

/** Nothing on record means no. */
export function preferencesFrom(current: ConsentRow[]): Preferences {
  const of = (purpose: (typeof MARKETING)[number]) => {
    const newest = current.find((row) => row.purpose === purpose)
    return { allowed: newest?.action === "given", changed_at: newest?.created_at ?? null }
  }
  return {
    marketing_email: of("marketing_email"),
    marketing_whatsapp: of("marketing_whatsapp"),
  }
}

export async function preferencesOf(
  container: MedusaContainer,
  customerId: string,
): Promise<Preferences> {
  return preferencesFrom(await privacyOf(container).currentConsents({ customer_id: customerId }))
}
