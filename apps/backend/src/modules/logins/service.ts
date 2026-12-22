import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import type { Channel } from "../messages/service"
import CustomerSession from "./models/customer-session"
import LoginCode, { type CODE_PURPOSES } from "./models/login-code"

type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }
const sqlOf = (context: Context) => context.transactionManager as unknown as SqlManager

export type CodePurpose = (typeof CODE_PURPOSES)[number]
export const MAX_CODE_ATTEMPTS = 5

export type CodeLimits = {
  per_receiver_10_min: number
  per_receiver_day: number
  per_ip_hour: number
  /** For this channel, all customers together, from midnight to midnight in India */
  per_channel_day: number
}
export type NewCode = {
  id: string
  purpose: CodePurpose
  channel: Channel
  receiver_hash: string
  ip_hash: string
  code_hash: string
  valid_minutes: number
}
export type LimitName = keyof CodeLimits
export type AddCodeResult =
  /** `reached`: limits that this code used up, so each is reported once */
  { ok: true; reached: LimitName[] } | { ok: false; limit: LimitName; wait_seconds: number }

const INDIA_TODAY = `(date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')`

/** Codes and sessions. Every decision is made inside the database, so many requests at once can't slip past it. */
class LoginsModuleService extends MedusaService({ LoginCode, CustomerSession }) {
  /** Saves a new code if every limit still allows it. A refused request doesn't count. */
  @InjectTransactionManager()
  async addCode(
    code: NewCode,
    limits: CodeLimits,
    @MedusaContext() context: Context = {},
  ): Promise<AddCodeResult> {
    const sql = sqlOf(context)
    // One at a time, or two requests at the same moment could both take the last free place
    await sql.execute("select pg_advisory_xact_lock(hashtext('login_code'))")

    const windows: {
      limit: LimitName
      where: string
      value: string
      since: string
      free: string
    }[] = [
      {
        limit: "per_receiver_10_min",
        where: "receiver_hash = ?",
        value: code.receiver_hash,
        since: "now() - interval '10 minutes'",
        free: "created_at + interval '10 minutes'",
      },
      {
        limit: "per_receiver_day",
        where: "receiver_hash = ?",
        value: code.receiver_hash,
        since: "now() - interval '1 day'",
        free: "created_at + interval '1 day'",
      },
      {
        limit: "per_ip_hour",
        where: "ip_hash = ?",
        value: code.ip_hash,
        since: "now() - interval '1 hour'",
        free: "created_at + interval '1 hour'",
      },
      {
        limit: "per_channel_day",
        where: "channel = ?",
        value: code.channel,
        since: INDIA_TODAY,
        free: `${INDIA_TODAY} + interval '1 day'`,
      },
    ]
    const reached: LimitName[] = []
    for (const { limit, where, value, since, free } of windows) {
      const max = limits[limit]
      // The code that has to grow old before the next one is allowed
      const [full] = await sql.execute<{ wait: number }[]>(
        `select ceil(extract(epoch from ${free} - now()))::int as wait from login_code
         where ${where} and created_at > ${since} order by created_at desc offset ? limit 1`,
        [value, Math.max(max - 1, 0)],
      )
      if (full || max === 0) {
        return { ok: false, limit, wait_seconds: Math.max(full?.wait ?? 3600, 1) }
      }
      const [{ count }] = await sql.execute<[{ count: number }]>(
        `select count(*)::int as count from login_code where ${where} and created_at > ${since}`,
        [value],
      )
      if (count + 1 === max) reached.push(limit)
    }
    await sql.execute(
      `insert into login_code (id, purpose, channel, receiver_hash, ip_hash, code_hash, expires_at)
       values (?, ?, ?, ?, ?, ?, now() + ? * interval '1 minute')`,
      [
        code.id,
        code.purpose,
        code.channel,
        code.receiver_hash,
        code.ip_hash,
        code.code_hash,
        code.valid_minutes,
      ],
    )
    return { ok: true, reached }
  }

  /** Counts one try before the code is compared, so tries at the same moment can't exceed the maximum. */
  @InjectTransactionManager()
  async takeAttempt(
    id: string,
    @MedusaContext() context: Context = {},
  ): Promise<{ code_hash: string; attempts_left: number } | null> {
    const [row] = await sqlOf(context).execute<{ code_hash: string; attempts_left: number }[]>(
      `update login_code set attempts = attempts + 1, updated_at = now()
       where id = ? and used_at is null and expires_at > now() and attempts < ${MAX_CODE_ATTEMPTS}
       returning code_hash, ${MAX_CODE_ATTEMPTS} - attempts as attempts_left`,
      [id],
    )
    return row ?? null
  }

  /** True for exactly one caller. */
  @InjectTransactionManager()
  async useCode(id: string, @MedusaContext() context: Context = {}): Promise<boolean> {
    const rows = await sqlOf(context).execute<unknown[]>(
      "update login_code set used_at = now(), updated_at = now() where id = ? and used_at is null returning id",
      [id],
    )
    return rows.length === 1
  }

  @InjectTransactionManager()
  async openSession(
    customerId: string,
    days: number,
    @MedusaContext() context: Context = {},
  ): Promise<string> {
    const id = generateEntityId(undefined, "cses")
    await sqlOf(context).execute(
      `insert into customer_session (id, customer_id, expires_at)
       values (?, ?, now() + ? * interval '1 day')`,
      [id, customerId, days],
    )
    return id
  }

  @InjectTransactionManager()
  async isSessionOpen(
    id: string,
    customerId: string,
    @MedusaContext() context: Context = {},
  ): Promise<boolean> {
    const rows = await sqlOf(context).execute<unknown[]>(
      `select 1 from customer_session
       where id = ? and customer_id = ? and ended_at is null and expires_at > now()`,
      [id, customerId],
    )
    return rows.length === 1
  }

  /** Logs out one device, or all of them when no session is named. */
  @InjectTransactionManager()
  async endSessions(
    customerId: string,
    sessionId: string | null,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    await sqlOf(context).execute(
      `update customer_session set ended_at = now(), updated_at = now()
       where customer_id = ? and ended_at is null and (?::text is null or id = ?)`,
      [customerId, sessionId, sessionId],
    )
  }

  /** Codes asked for today in India, per channel (the owner's counter). */
  @InjectTransactionManager()
  async codesToday(@MedusaContext() context: Context = {}): Promise<Record<Channel, number>> {
    const [row] = await sqlOf(context).execute<[Record<Channel, number>]>(
      `select count(*) filter (where channel = 'email')::int as email,
         count(*) filter (where channel = 'whatsapp')::int as whatsapp
       from login_code where created_at >= ${INDIA_TODAY}`,
    )
    return row
  }

  /** Deletes what is no longer needed: codes after 2 days, ended or expired sessions after 30. */
  @InjectTransactionManager()
  async forgetOld(@MedusaContext() context: Context = {}): Promise<void> {
    const sql = sqlOf(context)
    await sql.execute("delete from login_code where created_at < now() - interval '2 days'")
    await sql.execute(
      `delete from customer_session where least(ended_at, expires_at) < now() - interval '30 days'`,
    )
  }
}

export default LoginsModuleService
