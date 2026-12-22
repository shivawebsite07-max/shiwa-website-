/**
 * The values of an approved WhatsApp template, in our own words. How they look in Meta's API is decided in
 * Phase 10, after reading Meta's documentation (CLAUDE.md rule 14).
 */
export type TemplateComponents = {
  /** {{1}}, {{2}} … of the text, in order */
  body: string[]
  /** What the "Copy code" button of a login message copies */
  copyCode?: string
}

export type WhatsAppResult = { provider: string; messageId: string }

/** One way of sending a WhatsApp template. Throws SendError when it was not sent. */
export interface WhatsAppSender {
  sendTemplate(
    /** +91 and 10 digits */
    to: string,
    /** The name in docs/whatsapp-templates.md, e.g. sj_login_otp */
    templateName: string,
    language: string,
    components: TemplateComponents,
    idempotencyKey: string,
  ): Promise<WhatsAppResult>
}
