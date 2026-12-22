import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { maskEmail } from "../lib/email"
import { maskPhone, parseIndianMobile } from "../lib/phone"
import type { Channel } from "../modules/messages/service"

/** Who gets the code: an email address, or an Indian mobile through WhatsApp. */
export type Receiver = { channel: Channel; to: string }

/** Which login a receiver belongs to (medusa-config.ts). */
export const LOGIN_PROVIDERS: Record<Channel, string> = {
  email: "email-code",
  whatsapp: "phone-code",
}

export const maskReceiver = ({ channel, to }: Receiver): string =>
  channel === "email" ? maskEmail(to) : maskPhone(to)

const emailSchema = z.email().max(254)

/** Either `email` or `phone`, never both. The same address always gives the same text. */
export function readReceiver(input: { email?: string; phone?: string }): Receiver {
  const wrong = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
  if ((input.email === undefined) === (input.phone === undefined)) {
    throw wrong("Enter your email address or your mobile number.")
  }
  if (input.phone !== undefined) {
    const to = parseIndianMobile(input.phone)
    if (!to) throw wrong("Enter a 10-digit Indian mobile number that starts with 6, 7, 8 or 9.")
    return { channel: "whatsapp", to }
  }
  const to = emailSchema.safeParse(input.email?.trim().toLowerCase())
  if (!to.success) throw wrong("This email address doesn't look right. Please check it.")
  return { channel: "email", to: to.data }
}
