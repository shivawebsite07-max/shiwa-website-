/**
 * Sending email over SMTP (Task 2A.3, PRD §8 "Email that reaches the inbox", owner choice 21 Dec 2026:
 * Gmail SMTP for now, see docs/decisions.md Part 0 item 6).
 *
 * One small sender for every email the shop sends. Which server it uses is only a setting:
 *  - On your computer the default is Mailpit (http://localhost:8025 shows every email; nothing leaves the laptop).
 *  - Gmail: SMTP_HOST=smtp.gmail.com, SMTP_PORT=465, SMTP_SECURE=true, SMTP_USER=<the Gmail address>,
 *    SMTP_PASSWORD=<a Google app password>. About 500 emails a day.
 *  - Later (Resend, Brevo, Google Workspace, Amazon SES) only the same settings change.
 *
 * Orders and messages go through the queue from Phase 10 (CLAUDE.md rule 9); this file only sends one email.
 * Never logs the password, and masks email addresses in anything it returns for logs (rule 10).
 */

import nodemailer from "nodemailer"
import { z } from "@medusajs/framework/zod"

import { EnvError, booleanEnv, optionalEnv, type Env } from "./env"

export type SmtpConfig = {
  host: string
  port: number
  /** true: TLS from the first byte (port 465). false: plain start, upgraded with STARTTLS when required. */
  secure: boolean
  /** Refuse to send unless the connection is encrypted (always on for servers outside this computer). */
  requireTLS: boolean
  auth: { user: string; pass: string } | null
  /** The "From" line, e.g. "Shiva Jewel <shop@gmail.com>". Gmail only allows its own address or a verified alias. */
  from: string
}

/** Servers that are on this computer or in our own Docker network, where no password or TLS is needed. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "mailpit"])
export const isLocalMailHost = (host: string): boolean => LOCAL_HOSTS.has(host)

const fromSchema = z
  .string()
  .regex(/^(?:[^<>@\r\n]+ <[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)$/)

/**
 * Reads SMTP_* and EMAIL_FROM. Defaults send to Mailpit on this computer. A server elsewhere must have a login
 * and an encrypted connection, so an email (and its customer details) never travels in the clear.
 */
export function smtpConfig(env: Env): SmtpConfig {
  const host = optionalEnv(env, "SMTP_HOST", "localhost").toLowerCase()
  const portText = optionalEnv(env, "SMTP_PORT", "1025")
  const port = Number(portText)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new EnvError(`SMTP_PORT must be a port number (got "${portText}").`)
  }
  const secure = booleanEnv(env, "SMTP_SECURE", port === 465)
  const user = env.SMTP_USER?.trim() ?? ""
  const pass = env.SMTP_PASSWORD ?? ""
  const local = isLocalMailHost(host)

  if (user && !pass.trim()) throw new EnvError("SMTP_USER is set but SMTP_PASSWORD is empty.")
  if (!user && pass.trim()) throw new EnvError("SMTP_PASSWORD is set but SMTP_USER is empty.")
  if (!local && !user) {
    throw new EnvError(
      `SMTP_HOST ${host} needs SMTP_USER and SMTP_PASSWORD (see infra/email/README.md).`,
    )
  }

  const from = optionalEnv(env, "EMAIL_FROM", "Shiva Jewel <shop@example.com>")
  if (!fromSchema.safeParse(from).success) {
    throw new EnvError(
      'EMAIL_FROM must look like "Shiva Jewel <name@example.com>" or name@example.com.',
    )
  }
  return {
    host,
    port,
    secure,
    requireTLS: !local,
    // Gmail shows app passwords in groups of four ("abcd efgh ijkl mnop"); spaces are not part of it
    auth: user ? { user, pass: pass.replace(/\s+/g, "") } : null,
    from,
  }
}

/** "priya.sharma@gmail.com" → "pr***@gmail.com", for logs and script output. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@")
  if (at < 1) return "***"
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`
}

const messageSchema = z
  .object({
    to: z.email(),
    subject: z.string().min(1).max(200),
    text: z.string().min(1),
    html: z.string().min(1).optional(),
    /** Whole files, so only small ones. A server takes about 25 MB in all */
    attachments: z
      .array(
        z.strictObject({
          filename: z.string().regex(/^[\w.-]{1,100}$/),
          content: z.instanceof(Buffer),
          contentType: z.string().regex(/^[\w.+/-]+$/),
        }),
      )
      .max(10)
      .optional(),
  })
  .strict()

export type EmailMessage = z.infer<typeof messageSchema>
export type SendResult = { messageId: string; accepted: number; rejected: number }

/** The part of a nodemailer transporter we use; tests pass a fake or nodemailer's own stream transport. */
export type MailTransport = {
  sendMail(message: {
    from: string
    to: string
    subject: string
    text: string
    html?: string
    attachments?: { filename: string; content: Buffer; contentType: string }[]
  }): Promise<{ messageId: string; accepted?: unknown[]; rejected?: unknown[] }>
}

export function createSmtpTransport(config: SmtpConfig): MailTransport {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTLS,
    ...(config.auth ? { auth: config.auth } : {}),
    // Fail fast instead of hanging a job for minutes
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
}

export class EmailSender {
  constructor(
    private readonly config: SmtpConfig,
    private readonly transport: MailTransport = createSmtpTransport(config),
  ) {}

  /** Sends one email. Rejects bad input (Zod) before anything is sent. */
  async send(message: EmailMessage): Promise<SendResult> {
    const valid = messageSchema.parse(message)
    const info = await this.transport.sendMail({
      from: this.config.from,
      to: valid.to,
      subject: valid.subject,
      text: valid.text,
      ...(valid.html ? { html: valid.html } : {}),
      ...(valid.attachments ? { attachments: valid.attachments } : {}),
    })
    return {
      messageId: info.messageId,
      accepted: info.accepted?.length ?? 0,
      rejected: info.rejected?.length ?? 0,
    }
  }
}
