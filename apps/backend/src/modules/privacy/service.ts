import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import ConsentRecord, { type CONSENT_PURPOSES, type CONSENT_SOURCES } from "./models/consent-record"
import ErasureRequest, { type ERASURE_STATUSES } from "./models/erasure-request"
import PrivacyEvent, { type PRIVACY_EVENTS } from "./models/privacy-event"

type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }
const sqlOf = (context: Context) => context.transactionManager as unknown as SqlManager

export type Purpose = (typeof CONSENT_PURPOSES)[number]
export type ConsentSource = (typeof CONSENT_SOURCES)[number]
/** Whose choice it is: a customer's, or that of a browser we don't know */
export type Subject = { customer_id: string } | { anonymous_id: string }
export type Choices = Partial<Record<Purpose, boolean>>
export type Circumstances = {
  source: ConsentSource
  notice_version: string
  ip_hash: string
  user_agent_hash: string
}
export type ConsentRow = {
  purpose: Purpose
  action: "given" | "withdrawn"
  source: ConsentSource
  notice_version: string
  created_at: Date
}
export type ErasureStatus = (typeof ERASURE_STATUSES)[number]
export type ErasureRow = {
  id: string
  customer_id: string
  customer_ids: string[]
  status: ErasureStatus
  attempts: number
  sealed_contact: string | null
}
export type PrivacyEventName = (typeof PRIVACY_EVENTS)[number]

const ERASURE_COLUMNS = "id, customer_id, customer_ids, status, attempts, sealed_contact"
const UNFINISHED = "status in ('queued', 'erasing', 'failed') and deleted_at is null"
/** A list of ids as one value */
const IDS = "(select jsonb_array_elements_text(?::jsonb))"

const columnOf = (subject: Subject): [string, string] =>
  "customer_id" in subject
    ? ["customer_id", subject.customer_id]
    : ["anonymous_id", subject.anonymous_id]

class PrivacyModuleService extends MedusaService({ ConsentRecord, ErasureRequest, PrivacyEvent }) {
  /** Adds a row for every choice that differs from the newest one. The same choice twice leaves one row. */
  @InjectTransactionManager()
  async recordChoices(
    subject: Subject,
    choices: Choices,
    { source, notice_version, ip_hash, user_agent_hash }: Circumstances,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    const sql = sqlOf(context)
    const [column, value] = columnOf(subject)
    // One at a time per person, so the order of two quick changes is certain
    await sql.execute("select pg_advisory_xact_lock(hashtext('consent'), hashtext(?))", [value])
    for (const [purpose, allowed] of Object.entries(choices)) {
      const action = allowed ? "given" : "withdrawn"
      const [newest] = await sql.execute<Pick<ConsentRow, "action">[]>(
        `select action from consent_record where ${column} = ? and purpose = ?
         order by position desc limit 1`,
        [value, purpose],
      )
      if (newest?.action === action) continue
      await sql.execute(
        `insert into consent_record
           (id, ${column}, purpose, action, source, notice_version, ip_hash, user_agent_hash)
         values (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          generateEntityId(undefined, "cons"),
          value,
          purpose,
          action,
          source,
          notice_version,
          ip_hash,
          user_agent_hash,
        ],
      )
    }
  }

  /** The newest choice per purpose. A purpose that is missing was never agreed to. */
  @InjectTransactionManager()
  async currentConsents(
    subject: Subject,
    @MedusaContext() context: Context = {},
  ): Promise<ConsentRow[]> {
    const [column, value] = columnOf(subject)
    return sqlOf(context).execute<ConsentRow[]>(
      `select distinct on (purpose) purpose, action, source, notice_version, created_at
       from consent_record where ${column} = ? order by purpose, position desc`,
      [value],
    )
  }

  /** For a customer with an account: their own newest choice, or else the newest one made as a guest. */
  @InjectTransactionManager()
  async effectiveConsents(
    customerId: string,
    guestIds: string[],
    @MedusaContext() context: Context = {},
  ): Promise<ConsentRow[]> {
    return sqlOf(context).execute<ConsentRow[]>(
      `select distinct on (purpose) purpose, action, source, notice_version, created_at
       from consent_record where customer_id = ? or customer_id in ${IDS}
       order by purpose, (customer_id = ?) desc, position desc`,
      [customerId, JSON.stringify(guestIds), customerId],
    )
  }

  /** Every choice, oldest first */
  @InjectTransactionManager()
  async consentHistory(
    customerIds: string[],
    @MedusaContext() context: Context = {},
  ): Promise<ConsentRow[]> {
    return sqlOf(context).execute<ConsentRow[]>(
      `select purpose, action, source, notice_version, created_at from consent_record
       where customer_id in ${IDS} order by position`,
      [JSON.stringify(customerIds)],
    )
  }

  /**
   * Withdraws what is still agreed to, then keeps only the proof: the last "given" per purpose and its withdrawal,
   * without the hashes. Works only during a deletion (database trigger). Returns how many rows went.
   */
  @InjectTransactionManager()
  async forgetConsents(
    customerIds: string[],
    noticeVersion: string,
    @MedusaContext() context: Context = {},
  ): Promise<number> {
    const sql = sqlOf(context)
    const ids = JSON.stringify(customerIds)
    const agreed = await sql.execute<{ customer_id: string; purpose: Purpose }[]>(
      `select customer_id, purpose from (
         select distinct on (customer_id, purpose) customer_id, purpose, action
         from consent_record where customer_id in ${IDS} order by customer_id, purpose, position desc
       ) newest where action = 'given'`,
      [ids],
    )
    for (const { customer_id, purpose } of agreed) {
      await sql.execute(
        `insert into consent_record (id, customer_id, purpose, action, source, notice_version)
         values (?, ?, ?, 'withdrawn', 'deletion', ?)`,
        [generateEntityId(undefined, "cons"), customer_id, purpose, noticeVersion],
      )
    }
    const gone = await sql.execute<unknown[]>(
      `delete from consent_record c where customer_id in ${IDS} and not exists (
         select 1 from (
           select max(position) as position from consent_record g
           where g.customer_id = c.customer_id and g.purpose = c.purpose and g.action = 'given'
         ) last_given where c.position >= last_given.position
       ) returning id`,
      [ids],
    )
    await sql.execute(
      `update consent_record set ip_hash = null, user_agent_hash = null
       where customer_id in ${IDS} and (ip_hash is not null or user_agent_hash is not null)`,
      [ids],
    )
    return gone.length
  }

  /** Cookie choices of browsers we don't know: after 12 months they are asked again. Returns how many rows went. */
  @InjectTransactionManager()
  async forgetOldVisitors(@MedusaContext() context: Context = {}): Promise<number> {
    const gone = await sqlOf(context).execute<unknown[]>(
      "delete from consent_record where anonymous_id is not null and created_at < now() - interval '12 months' returning id",
    )
    return gone.length
  }

  /** Notes a deletion request. While one is unfinished, the same one comes back. */
  @InjectTransactionManager()
  async addErasure(
    request: { id: string; customer_id: string; sealed_contact: string },
    @MedusaContext() context: Context = {},
  ): Promise<ErasureRow & { isNew: boolean }> {
    const sql = sqlOf(context)
    const [added] = await sql.execute<ErasureRow[]>(
      `insert into erasure_request (id, customer_id, customer_ids, sealed_contact)
       values (?, ?, '[]'::jsonb, ?)
       on conflict (customer_id) where ${UNFINISHED} do nothing returning ${ERASURE_COLUMNS}`,
      [request.id, request.customer_id, request.sealed_contact],
    )
    if (added) return { ...added, isNew: true }
    const [open] = await sql.execute<ErasureRow[]>(
      `select ${ERASURE_COLUMNS} from erasure_request where customer_id = ? and ${UNFINISHED}`,
      [request.customer_id],
    )
    if (!open) throw new Error("The deletion request finished at the same moment")
    return { ...open, isNew: false }
  }

  /** Counts one try. Null when there is nothing left to do. */
  @InjectTransactionManager()
  async claimErasure(
    id: string,
    @MedusaContext() context: Context = {},
  ): Promise<ErasureRow | null> {
    const [row] = await sqlOf(context).execute<ErasureRow[]>(
      `update erasure_request set attempts = attempts + 1, updated_at = now()
       where id = ? and status in ('queued', 'erasing') and deleted_at is null
       returning ${ERASURE_COLUMNS}`,
      [id],
    )
    return row ?? null
  }

  /** From here on the customer's consent rows may be deleted, and there is no way back. */
  @InjectTransactionManager()
  async beginErasing(
    id: string,
    customerIds: string[],
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    await sqlOf(context).execute(
      `update erasure_request set status = 'erasing', customer_ids = ?::jsonb, updated_at = now()
       where id = ? and status = 'queued'`,
      [JSON.stringify(customerIds), id],
    )
  }

  /** Ends a request together with its line in the audit log. False when it had ended already. */
  @InjectTransactionManager()
  async endErasure(
    id: string,
    status: "done" | "blocked",
    details: Record<string, number>,
    waitingOrderIds: string[] = [],
    @MedusaContext() context: Context = {},
  ): Promise<boolean> {
    const [row] = await sqlOf(context).execute<{ customer_id: string }[]>(
      `update erasure_request set status = ?, sealed_contact = null, waiting_order_ids = ?::jsonb,
         finished_at = now(), updated_at = now()
       where id = ? and ${UNFINISHED} returning customer_id`,
      [status, JSON.stringify(waitingOrderIds), id],
    )
    if (!row) return false
    await this.addEvent(
      status === "done" ? "deletion_done" : "deletion_refused",
      "system",
      row.customer_id,
      { request: id, ...details },
      context,
    )
    return true
  }

  /** Finished deletions with guest orders that were still open */
  @InjectTransactionManager()
  async waitingErasures(
    @MedusaContext() context: Context = {},
  ): Promise<{ id: string; waiting_order_ids: string[] }[]> {
    return sqlOf(context).execute(
      `select id, waiting_order_ids from erasure_request
       where status = 'done' and waiting_order_ids <> '[]'::jsonb and deleted_at is null`,
    )
  }

  @InjectTransactionManager()
  async setWaitingOrders(
    id: string,
    orderIds: string[],
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    await sqlOf(context).execute(
      "update erasure_request set waiting_order_ids = ?::jsonb, updated_at = now() where id = ?",
      [JSON.stringify(orderIds), id],
    )
  }

  /** Keeps how far it got: `customer_ids` is only filled once the erasing has begun. */
  @InjectTransactionManager()
  async pauseErasure(id: string, @MedusaContext() context: Context = {}): Promise<void> {
    const [row] = await sqlOf(context).execute<{ customer_id: string }[]>(
      `update erasure_request set status = 'failed', updated_at = now()
       where id = ? and status in ('queued', 'erasing') returning customer_id`,
      [id],
    )
    if (row)
      await this.addEvent("deletion_failed", "system", row.customer_id, { request: id }, context)
  }

  /** Requests that a crash, a stopped queue or repeated errors left behind; ready to be tried again. */
  @InjectTransactionManager()
  async reopenErasures(@MedusaContext() context: Context = {}): Promise<string[]> {
    const rows = await sqlOf(context).execute<{ id: string }[]>(
      `update erasure_request set attempts = 0, updated_at = now(),
         status = case when customer_ids = '[]'::jsonb then 'queued' else 'erasing' end
       where ${UNFINISHED} and updated_at < now() - interval '1 hour' returning id`,
    )
    return rows.map(({ id }) => id)
  }

  @InjectTransactionManager()
  async addEvent(
    event: PrivacyEventName,
    actor: "customer" | "system",
    customerId: string | null,
    details: Record<string, string | number>,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    await sqlOf(context).execute(
      `insert into privacy_event (id, event, actor, customer_id, details)
       values (?, ?, ?, ?, ?::jsonb)`,
      [generateEntityId(undefined, "prev"), event, actor, customerId, JSON.stringify(details)],
    )
  }
}

export default PrivacyModuleService
