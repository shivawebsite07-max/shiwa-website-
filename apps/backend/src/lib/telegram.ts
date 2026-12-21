/**
 * Owner alerts on Telegram (Task 2A.5, CLAUDE.md rule 9 "owner alert after the last attempt", PRD §12).
 *
 * A private bot sends short messages to the owner's own Telegram chat: a payment webhook failed, a job gave up,
 * the server is unhealthy. Customers never see these. Setup (BotFather, finding the chat id):
 * infra/cloudflare/README-2A.md, section "Telegram owner alerts".
 *
 * - Three levels: info (silent notification), warning, critical.
 * - Rate limit per incident key: the same problem is sent at most once per window (critical 5 min, warning
 *   15 min, info 60 min); the next message says how many repeats were held back. Plus a cap of 30 messages an
 *   hour in total, so a storm of errors can't flood the phone or hit Telegram's limits.
 * - Text goes through scrubText(): no phone numbers, emails, tokens or PIN codes in a chat app.
 * - Never throws: an alert problem must not break the work that raised it. The bot token never appears in a
 *   result or a log.
 * - The limits live in this process's memory. TODO(Phase 5, BullMQ queue): send alerts through the queue with
 *   the limits kept in Redis, so several processes share them and a failed send is retried (rule 9).
 *
 * Telegram Bot API (CLAUDE.md rule 14): core.telegram.org could not be opened from the build machine on
 * 21 Dec 2026. Field names were checked in Telegram's official Bot API server source instead
 * (github.com/tdlib/telegram-bot-api, telegram-bot-api/Client.cpp and Query.cpp): sendMessage reads chat_id,
 * text, link_preview_options (is_disabled) and disable_notification; errors are
 * {"ok":false,"error_code":…,"description":…,"parameters":{"retry_after":…}}. The method URL
 * https://api.telegram.org/bot<token>/<method> is the documented form; the test script proves it end to end.
 */

import { EnvError, type Env } from "./env"
import { appEnv, type AppEnv } from "./live-key-guard"
import { scrubText } from "./scrub"

export const SEVERITIES = ["info", "warning", "critical"] as const
export type Severity = (typeof SEVERITIES)[number]

export type TelegramConfig = { botToken: string; chatId: string; environment: AppEnv }

const TOKEN_PATTERN = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/
const CHAT_ID_PATTERN = /^-?\d{1,20}$/

/** The bot settings, or null when alerts are not set up (fine on a laptop). Throws EnvError on a bad value. */
export function telegramConfig(env: Env): TelegramConfig | null {
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim()
  const chatId = env.TELEGRAM_CHAT_ID?.trim()
  if (!botToken && !chatId) return null
  if (!botToken || !chatId) {
    throw new EnvError(
      "Set both TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID, or neither. See .env.example.",
    )
  }
  if (!TOKEN_PATTERN.test(botToken)) {
    throw new EnvError(
      "TELEGRAM_BOT_TOKEN does not look like a bot token from BotFather (digits:letters).",
    )
  }
  if (!CHAT_ID_PATTERN.test(chatId)) {
    throw new EnvError("TELEGRAM_CHAT_ID must be a number (a group's id starts with -).")
  }
  return { botToken, chatId, environment: appEnv(env) }
}

export const DEFAULT_WINDOWS_MS: Record<Severity, number> = {
  critical: 5 * 60_000,
  warning: 15 * 60_000,
  info: 60 * 60_000,
}
export const HOURLY_CAP = 30
/** Above this many remembered incidents, expired ones are forgotten before each send. */
export const PRUNE_AT = 200
/** Telegram allows 4096 characters; stay below it. */
export const MAX_TEXT = 3500

const LABELS: Record<Severity, string> = {
  critical: "🔴 CRITICAL",
  warning: "🟠 WARNING",
  info: "🔵 INFO",
}

export type Alert = {
  severity: Severity
  /** Same key = same incident, rate-limited together, e.g. "webhook:razorpay:signature" */
  key: string
  title: string
  details?: string
}

export type AlertResult =
  | { status: "sent"; messageId?: number }
  | { status: "disabled" }
  | { status: "rate_limited"; reason: "incident" | "hourly_cap" }
  | { status: "failed"; reason: string; retryAfterSeconds?: number }

type FetchFn = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>

export type OwnerAlertsOptions = {
  config: TelegramConfig | null
  fetch?: FetchFn
  now?: () => number
  windowsMs?: Record<Severity, number>
  hourlyCap?: number
  timeoutMs?: number
}

export function formatAlert(alert: Alert, environment: AppEnv, heldBack: number): string {
  const lines = [
    `${LABELS[alert.severity]} · Shiva Jewel (${environment})`,
    scrubText(alert.title.trim()),
  ]
  if (alert.details?.trim()) lines.push("", scrubText(alert.details.trim()))
  if (heldBack > 0)
    lines.push("", `(${heldBack} more of the same held back since the last message)`)
  lines.push("", `Key: ${scrubText(alert.key)}`)
  const text = lines.join("\n")
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text
}

export class OwnerAlerts {
  private readonly config: TelegramConfig | null
  private readonly fetchFn: FetchFn
  private readonly now: () => number
  private readonly windowsMs: Record<Severity, number>
  private readonly hourlyCap: number
  private readonly timeoutMs: number
  private readonly lastSent = new Map<string, number>()
  private readonly heldBack = new Map<string, number>()
  private sentTimes: number[] = []

  constructor(options: OwnerAlertsOptions) {
    this.config = options.config
    this.fetchFn = options.fetch ?? (globalThis.fetch as unknown as FetchFn)
    this.now = options.now ?? Date.now
    this.windowsMs = options.windowsMs ?? DEFAULT_WINDOWS_MS
    this.hourlyCap = options.hourlyCap ?? HOURLY_CAP
    this.timeoutMs = options.timeoutMs ?? 10_000
  }

  /** How many incidents the rate limiter currently remembers (for tests and debugging). */
  get trackedIncidents(): number {
    return this.lastSent.size
  }

  /**
   * Forgets incidents whose window has passed and that have nothing held back, so memory can't grow with every
   * new key (keys may contain order numbers). Nothing is lost: an expired incident would be sent anyway.
   */
  private forgetExpired(now: number): void {
    for (const [incident, last] of this.lastSent) {
      const severity = incident.slice(0, incident.indexOf(":")) as Severity
      if (now - last >= this.windowsMs[severity] && !this.heldBack.has(incident)) {
        this.lastSent.delete(incident)
      }
    }
  }

  async send(alert: Alert): Promise<AlertResult> {
    if (!this.config) return { status: "disabled" }
    if (!SEVERITIES.includes(alert.severity))
      return { status: "failed", reason: "unknown severity" }

    const now = this.now()
    if (this.lastSent.size >= PRUNE_AT) this.forgetExpired(now)
    const incident = `${alert.severity}:${alert.key}`
    const last = this.lastSent.get(incident)
    if (last !== undefined && now - last < this.windowsMs[alert.severity]) {
      this.heldBack.set(incident, (this.heldBack.get(incident) ?? 0) + 1)
      return { status: "rate_limited", reason: "incident" }
    }
    this.sentTimes = this.sentTimes.filter((time) => now - time < 60 * 60_000)
    if (this.sentTimes.length >= this.hourlyCap) {
      this.heldBack.set(incident, (this.heldBack.get(incident) ?? 0) + 1)
      return { status: "rate_limited", reason: "hourly_cap" }
    }

    const heldBack = this.heldBack.get(incident) ?? 0
    const result = await this.post(
      formatAlert(alert, this.config.environment, heldBack),
      alert.severity,
    )
    if (result.status === "sent") {
      this.lastSent.set(incident, now)
      this.heldBack.delete(incident)
      this.sentTimes.push(now)
    }
    return result
  }

  private async post(text: string, severity: Severity): Promise<AlertResult> {
    const { botToken, chatId } = this.config!
    const hide = (message: string) => message.split(botToken).join("[token]")
    try {
      const response = await this.fetchFn(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          link_preview_options: { is_disabled: true },
          disable_notification: severity === "info",
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      })
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean
        result?: { message_id?: number }
        error_code?: number
        description?: string
        parameters?: { retry_after?: number }
      }
      if (response.status === 200 && body.ok === true) {
        return { status: "sent", messageId: body.result?.message_id }
      }
      const description =
        typeof body.description === "string" ? hide(body.description).slice(0, 200) : ""
      return {
        status: "failed",
        reason: `Telegram answered ${body.error_code ?? response.status}${description ? `: ${description}` : ""}`,
        retryAfterSeconds: body.parameters?.retry_after,
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error"
      const message = error instanceof Error ? hide(error.message).slice(0, 200) : ""
      return {
        status: "failed",
        reason: `could not reach Telegram (${name}${message ? `: ${message}` : ""})`,
      }
    }
  }
}
