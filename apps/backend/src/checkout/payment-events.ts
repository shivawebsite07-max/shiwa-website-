/**
 * The log of payment webhooks, which is also the list of work (Task 6.3; PRD §10 "eight rules"; ADR 0024, section 4, and 0026).
 * Each function is one SQL statement, so two workers never have the same event at the same time.
 */
import type { Sql } from "../lib/db"
import type { EventNote } from "../lib/razorpay"
import { letterId } from "../lib/letter-id"

export const PAYMENT_EVENT_RECEIVED = "payment_event.received"

/** Minutes until the next try. After the last one the event is "failed" and the owner is told. */
export const RETRY_MINUTES = [1, 2, 4, 8, 15, 30, 60, 120] as const
export const MAX_TRIES = RETRY_MINUTES.length + 1
/** So long an event belongs to one worker. A worker that died has lost it afterwards. */
const LEASE = "2 minutes"

export type NewEvent = EventNote & { provider: string; eventId: string; hash: string }

/** `other_message`: this id is known, but with another message. That should never happen. */
export async function saveEvent(
  sql: Sql,
  { provider, eventId, hash, ...note }: NewEvent,
): Promise<{ id: string; saved: "new" | "known" | "other_message" }> {
  const [added] = await sql<{ id: string }>(
    `insert into payment_event (id, provider, event_id, type, payload_hash, payment_id, gateway_order_id, refund_id, dispute_id,
       amount_paise, event_created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (provider, event_id) do nothing returning id`,
    [
      letterId("payevt"),
      provider,
      eventId,
      note.type,
      hash,
      note.paymentId,
      note.gatewayOrderId,
      note.refundId,
      note.disputeId,
      note.amountPaise,
      note.createdAt,
    ],
  )
  if (added) return { id: added.id, saved: "new" }
  const [known] = await sql<{ id: string; hash: string }>(
    "select id, payload_hash as hash from payment_event where provider = ? and event_id = ?",
    [provider, eventId],
  )
  if (!known) throw new Error("The payment event is neither new nor known")
  return { id: known.id, saved: known.hash === hash ? "known" : "other_message" }
}

export type ClaimedEvent = {
  id: string
  type: string
  paymentId: string | null
  disputeId: string | null
  tries: number
}

/** Takes one event that is due: this one, or the one that waits longest. */
export async function claimEvent(sql: Sql, id: string | null = null): Promise<ClaimedEvent | null> {
  const [row] = await sql<ClaimedEvent>(
    `update payment_event set attempts = attempts + 1, next_try_at = now() + interval '${LEASE}', updated_at = now()
     where id = (select id from payment_event where status = 'open' and next_try_at <= now() and (?::text is null or id = ?)
       order by next_try_at limit 1 for update skip locked)
     returning id, type, payment_id as "paymentId", dispute_id as "disputeId", attempts as tries`,
    [id, id],
  )
  return row ?? null
}

/** Only the worker that has the event may close it: after the lease somebody else may be at it, with a higher number of tries. */
const MINE = "where id = ? and attempts = ? and status = 'open'"

export async function closeEvent(
  sql: Sql,
  { id, tries }: ClaimedEvent,
  end: { status: "done"; result: string } | { status: "failed"; error: string },
): Promise<void> {
  await sql(
    `update payment_event set status = ?, result = ?, last_error = coalesce(?, last_error), next_try_at = null,
       processed_at = now(), updated_at = now() ${MINE}`,
    [
      end.status,
      end.status === "done" ? end.result : null,
      end.status === "failed" ? end.error : null,
      id,
      tries,
    ],
  )
}

export async function tryEventAgain(
  sql: Sql,
  { id, tries }: ClaimedEvent,
  minutes: number,
  error: string,
): Promise<void> {
  await sql(
    `update payment_event set next_try_at = now() + ? * interval '1 minute', last_error = ?, updated_at = now() ${MINE}`,
    [minutes, error, id, tries],
  )
}

export type EventFilter = {
  status?: "open" | "done" | "failed" | undefined
  type?: string | undefined
  payment_id?: string | undefined
  limit: number
  offset: number
}

/** For staff, newest first (AD-18). `open` and `failed` count all events, whatever the filter says. */
export async function listEvents(sql: Sql, { limit, offset, ...filter }: EventFilter) {
  const wanted = Object.entries(filter).filter(([, value]) => value !== undefined)
  // The names come from the type above, never from the request
  const where = wanted.map(([name]) => `${name} = ?`).join(" and ") || "true"
  const values = wanted.map(([, value]) => value as string)
  const payment_events = await sql(
    `select id, provider, event_id, type, payment_id, gateway_order_id, refund_id, dispute_id, amount_paise::float8 as amount_paise,
       event_created_at, created_at as received_at, status, result, attempts, next_try_at, processed_at, last_error
     from payment_event where ${where} order by created_at desc, id limit ? offset ?`,
    [...values, limit, offset],
  )
  const [count] = await sql<{ count: number }>(
    `select count(*)::int as count from payment_event where ${where}`,
    values,
  )
  const [all] = await sql<{ open: number; failed: number }>(
    `select count(*) filter (where status = 'open')::int as open, count(*) filter (where status = 'failed')::int as failed
     from payment_event`,
  )
  return {
    payment_events,
    count: count?.count ?? 0,
    open: all?.open ?? 0,
    failed: all?.failed ?? 0,
  }
}

/** Kept for one year, like the other logs (PRD §19). Events that still wait stay. Returns how many went. */
export async function forgetOldEvents(sql: Sql): Promise<number> {
  const rows = await sql(
    "delete from payment_event where status <> 'open' and created_at < now() - interval '1 year' returning id",
  )
  return rows.length
}
