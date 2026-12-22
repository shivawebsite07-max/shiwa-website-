import { z } from "@medusajs/framework/zod"

import type { EmailMessage } from "../lib/email"
import type { TemplateComponents } from "../lib/whatsapp"

/**
 * Every message the shop sends, with its text per channel (Task 4.1; Phase 10 adds the order messages of PRD §14.14).
 * WhatsApp names and values follow docs/whatsapp-templates.md.
 */
type Template<Params> = {
  params: z.ZodType<Params>
  email: (params: Params) => Omit<EmailMessage, "to">
  whatsapp: (params: Params) => { name: string; components: TemplateComponents }
}
const template = <Params>(definition: Template<Params>): Template<Params> => definition

/** `what` is part of the text, e.g. "login code". WhatsApp has one text for all codes, set by Meta. */
const codeTemplate = (what: string) =>
  template({
    params: z
      .object({
        code: z.string().regex(/^\d{6}$/),
        minutes: z.number().int().min(1).max(60),
      })
      .strict(),
    email: ({ code, minutes }) => ({
      // Without the code: subjects show on locked phones
      subject: `Your Shiva Jewel ${what}`,
      text: [
        `${code} is your Shiva Jewel ${what}.`,
        `It works for ${minutes} minutes.`,
        "",
        "For your security, do not share this code. We never ask for it by phone or WhatsApp.",
        "If you didn't ask for a code, you can ignore this email.",
      ].join("\n"),
      html: [
        `<p>Your Shiva Jewel ${what}:</p>`,
        `<p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>`,
        `<p>It works for ${minutes} minutes.</p>`,
        `<p>For your security, do not share this code. We never ask for it by phone or WhatsApp.</p>`,
        `<p>If you didn't ask for a code, you can ignore this email.</p>`,
      ].join("\n"),
    }),
    whatsapp: ({ code }) => ({
      name: "sj_login_otp",
      components: { body: [code], copyCode: code },
    }),
  })

export const TEMPLATES = {
  login_code: codeTemplate("login code"),
  /** Opens the details of one order for somebody who isn't logged in (TR-01) */
  order_code: codeTemplate("order code"),
}

export type TemplateName = keyof typeof TEMPLATES
export type TemplateParams<Name extends TemplateName> = z.output<(typeof TEMPLATES)[Name]["params"]>
