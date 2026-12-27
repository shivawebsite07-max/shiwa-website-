import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import type { Channel } from "../messages/service"
import CustomerSession from "./models/customer-session"
import FormerContact from "./models/former-contact"
import LoginCode, { type CODE_PURPOSES } from "./models/login-code"

type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }
const sqlOf = (context: Context) => context.transactionManager as unknown as SqlManager

export type CodePurpose = (typeof CODE_PURPOSES)[number]

export type CodeLimits = {
  per_receiver_10_min: number
  per_receiver_day: number
  per_ip_hour: number
  /** For this channel, all customers and purposes together, from midnight to midnight in India */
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
class LoginsModuleService extends MedusaService({ LoginCode, CustomerSession, FormerContact }) {
  /**
   * Saves a new code if every limit still allows it. A refused request doesn't count. The limits per receiver count
   * each purpose on its own: a stranger who asks for login codes can't stop somebody's deletion or order code.
   */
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
      values: string[]
      since: string
      free: string
    }[] = [
      {
        limit: "per_receiver_10_min",
        where: "receiver_hash = ? and purpose = ?",
        values: [code.receiver_hash, code.purpose],
        since: "now() - interval '10 minutes'",
        free: "created_at + interval '10 minutes'",
      },
      {
        limit: "per_receiver_day",
        where: "receiver_hash = ? and purpose = ?",
        values: [code.receiver_hash, code.purpose],
        since: "now() - interval '1 day'",
        free: "created_at + interval '1 day'",
      },
      {
        limit: "per_ip_hour",
        where: "ip_hash = ?",
        values: [code.ip_hash],
        since: "now() - interval '1 hour'",
        free: "created_at + interval '1 hour'",
      },
      {
        limit: "per_channel_day",
        where: "channel = ?",
        values: [code.channel],
        since: INDIA_TODAY,
        free: `${INDIA_TODAY} + interval '1 day'`,
      },
    ]
    const reached: LimitName[] = []
    for (const { limit, where, values, since, free } of windows) {
      const max = limits[limit]
      // The code that has to grow old before the next one is allowed
      const [full] = await sql.execute<{ wait: number }[]>(
        `select ceil(extract(epoch from ${free} - now()))::int as wait from login_code
         where ${where} and created_at > ${since} order by created_at desc offset ? limit 1`,
        [...values, Math.max(max - 1, 0)],
      )
      if (full || max === 0) {
        return { ok: false, limit, wait_seconds: Math.max(full?.wait ?? 3600, 1) }
      }
      const [{ count }] = await sql.execute<[{ count: number }]>(
        `select count(*)::int as count from login_code where ${where} and created_at > ${since}`,
        values,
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
    max: number,
    @MedusaContext() context: Context = {},
  ): Promise<{ code_hash: string; attempts_left: number } | null> {
    const [row] = await sqlOf(context).execute<{ code_hash: string; attempts_left: number }[]>(
      `update login_code set attempts = attempts + 1, updated_at = now()
       where id = ? and used_at is null and expires_at > now() and attempts < ?
       returning code_hash, ?::int - attempts as attempts_left`,
      [id, max, max],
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

  /**
   * Null when the account was deleted in the meantime. The lock on the customer makes a deletion that runs right now
   * wait, so it finds this session and ends it.
   */
  @InjectTransactionManager()
  async openSession(
    customerId: string,
    days: number,
    @MedusaContext() context: Context = {},
  ): Promise<string | null> {
    const rows = await sqlOf(context).execute<{ id: string }[]>(
      `insert into customer_session (id, customer_id, expires_at)
       select ?, c.id, now() + ? * interval '1 day' from customer c
       where c.id = ? and c.has_account and c.deleted_at is null and (c.email is not null or c.phone is not null)
       for share of c returning id`,
      [generateEntityId(undefined, "cses"), days, customerId],
    )
    return rows[0]?.id ?? null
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

  /** Logs out every device except this one. */
  @InjectTransactionManager()
  async endOtherSessions(
    customerId: string,
    keep: string,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    await sqlOf(context).execute(
      `update customer_session set ended_at = now(), updated_at = now()
       where customer_id = ? and ended_at is null and id <> ?`,
      [customerId, keep],
    )
  }

  @InjectTransactionManager()
  async rememberContacts(
    customerId: string,
    channel: Channel,
    contacts: string[],
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    for (const contact of contacts) {
      await sqlOf(context).execute(
        `insert into former_contact (id, customer_id, channel, contact) values (?, ?, ?, ?)
         on conflict (customer_id, channel, contact) where deleted_at is null do nothing`,
        [generateEntityId(undefined, "fcon"), customerId, channel, contact],
      )
    }
  }

  /** Emails and numbers this customer proved earlier. One that somebody else logs in with today is theirs now. */
  @InjectTransactionManager()
  async formerContacts(
    customerId: string,
    @MedusaContext() context: Context = {},
  ): Promise<{ channel: Channel; contact: string }[]> {
    return sqlOf(context).execute<{ channel: Channel; contact: string }[]>(
      `select f.channel, f.contact from former_contact f where f.customer_id = ? and not exists (
         select 1 from provider_identity p join auth_identity a on a.id = p.auth_identity_id
         where p.entity_id = f.contact and p.deleted_at is null and a.deleted_at is null
           and p.provider in ('email-code', 'phone-code')
           and a.app_metadata->>'customer_id' is distinct from f.customer_id)
       order by f.created_at`,
      [customerId],
    )
  }

  @InjectTransactionManager()
  async forgetContacts(customerId: string, @MedusaContext() context: Context = {}): Promise<void> {
    await sqlOf(context).execute("delete from former_contact where customer_id = ?", [customerId])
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

  /** Deletes what is no longer needed: codes after 2 days, ended or expired sessions after 30. Returns how many. */
  @InjectTransactionManager()
  async forgetOld(@MedusaContext() context: Context = {}): Promise<number> {
    const sql = sqlOf(context)
    const codes = await sql.execute<unknown[]>(
      "delete from login_code where created_at < now() - interval '2 days' returning id",
    )
    const sessions = await sql.execute<unknown[]>(
      `delete from customer_session where least(ended_at, expires_at) < now() - interval '30 days' returning id`,
    )
    return codes.length + sessions.length
  }
}

export default LoginsModuleService
