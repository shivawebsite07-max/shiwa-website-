/**
 * Writes down each run of a check (Task 6.7; ADR 0029). The database allows one running at a time per kind, whichever process starts it, and
 * a run that was cut off doesn't block the next ones for long.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { alertOwner } from "../lib/owner-alerts"
import { scrubText } from "../lib/scrub"

export type RunKind =
  | "payments"
  | "payments_week"
  | "stock"
  | "shipments"
  | "refunds"
  | "cod_remittance"
  | "settlements"
export type Found = {
  checked: number
  fixed: number
  mismatches: number
  details?: Record<string, unknown>
}

/** Longer than any run takes. Then it counts as cut off */
const CUT_OFF_MINUTES = 30
/** After so many failures in a row the owner hears of it: for payments, an hour */
const FAILURES_TO_ALERT = 4

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

/** Null when another run of this kind is still going, or when this one failed. Never throws because of `work`. */
export async function recordRun(
  container: MedusaContainer,
  kind: RunKind,
  work: () => Promise<Found>,
): Promise<Found | null> {
  const sql = sqlFrom(container)
  await sql(
    `update reconciliation_run set status = 'failed', finished_at = now(), updated_at = now(), error = 'It was cut off'
     where kind = ? and status = 'running' and created_at < now() - make_interval(mins => ?)`,
    [kind, CUT_OFF_MINUTES],
  )
  const id = letterId("rrun")
  const started = await sql(
    `insert into reconciliation_run (id, kind) values (?, ?) on conflict (kind) where status = 'running' do nothing returning id`,
    [id, kind],
  )
  if (started.length === 0) return null
  try {
    const { checked, fixed, mismatches, details } = await work()
    await sql(
      `update reconciliation_run set status = 'done', finished_at = now(), updated_at = now(), checked = ?, fixed = ?, mismatches = ?,
         details = ?::jsonb where id = ?`,
      [checked, fixed, mismatches, details ? JSON.stringify(details) : null, id],
    )
    return { checked, fixed, mismatches, ...(details ? { details } : {}) }
  } catch (error) {
    const text = scrubText(error instanceof Error ? error.message : String(error)).slice(0, 300)
    loggerOf(container).error(`The check "${kind}" failed: ${text}`)
    await sql(
      "update reconciliation_run set status = 'failed', finished_at = now(), updated_at = now(), error = ? where id = ?",
      [text, id],
    )
    await warnAboutFailures(container, sql, kind, text)
    return null
  }
}

async function warnAboutFailures(
  container: MedusaContainer,
  sql: Sql,
  kind: RunKind,
  text: string,
): Promise<void> {
  const last = await sql<{ status: string }>(
    "select status from reconciliation_run where kind = ? order by created_at desc, id limit ?",
    [kind, FAILURES_TO_ALERT],
  )
  if (last.length < FAILURES_TO_ALERT || last.some(({ status }) => status !== "failed")) return
  await alertOwner(loggerOf(container), {
    severity: "warning",
    key: `reconciliation:${kind}`,
    title: "A regular check of the shop doesn't work",
    details: `The check "${kind}" failed ${FAILURES_TO_ALERT} times in a row: ${text}`,
  })
}

export const listRuns = (sql: Sql, kind: RunKind | null, page: { limit: number; offset: number }) =>
  sql(
    `select id, kind, status, created_at as started_at, finished_at, checked, fixed, mismatches, details, error from reconciliation_run
     where kind = coalesce(?, kind) order by created_at desc, id limit ? offset ?`,
    [kind, page.limit, page.offset],
  )

/** Runs are kept for a year. The daily clean-up calls this. */
export const forgetOldRuns = async (sql: Sql): Promise<number> =>
  (
    await sql(
      "delete from reconciliation_run where created_at < now() - interval '1 year' returning 1",
    )
  ).length
