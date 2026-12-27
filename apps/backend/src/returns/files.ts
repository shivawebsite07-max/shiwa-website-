/**
 * Photos and videos as proof (Task 7.4; RX-02, AD-19, AD-20; PRD §12 "Uploads", §19; ADR 0037). The browser sends them straight to the private
 * storage. Then they are looked at twice: once when they are handed in with a record, and once more by the minute job, which moves them to their
 * final place without the place, phone model and date that phones hide in photos. Only from there can they be seen.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { Refusal } from "../checkout/refusal"
import { sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { cleanImage, ImageError } from "../lib/image-clean"
import { letterId } from "../lib/letter-id"
import { alertOwner } from "../lib/owner-alerts"
import { privateFiles } from "../lib/private-files"
import {
  FILE_TYPE_NAMES,
  FILE_TYPES,
  fileProblem,
  fileType,
  MAX_BYTES,
  type FileKind,
  type FileType,
} from "./file-types"

export type Purpose = "packing" | "return" | "qc"

/** For the routes. The name of the file isn't needed, and may hold something personal */
export const uploadSchema = {
  type: z.enum(FILE_TYPE_NAMES),
  size: z
    .number()
    .int()
    .min(1)
    .max(Math.max(...Object.values(MAX_BYTES))),
}
export const fileIds = (max: number) =>
  z
    .array(z.string().regex(/^proof_[a-z]{32}$/))
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, "has the same file twice")

/** For one order and purpose. More than anybody needs, few enough to do no harm */
const MOST_FILES = 40
const wrong = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

/** Where the browser puts it, and where it stays. Only the second one is ever shown */
const inbox = (id: string) => `in/${id}`
const place = (id: string) => `proof/${id}`

/** `by`: null for the customer */
export async function askForUpload(
  container: MedusaContainer,
  { orderId, purpose, by }: { orderId: string; purpose: Purpose; by: string | null },
  { type, size }: { type: FileType; size: number },
) {
  const kind = FILE_TYPES[type]
  if (size > MAX_BYTES[kind]) {
    throw wrong(`This ${kind} is larger than ${MAX_BYTES[kind] / 1024 / 1024} MB.`)
  }
  const sql = sqlFrom(container)
  const [{ count } = { count: 0 }] = await sql<{ count: number }>(
    "select count(*)::int as count from proof_file where order_id = ? and purpose = ? and status <> 'deleted'",
    [orderId, purpose],
  )
  if (count >= MOST_FILES) {
    throw new Refusal(409, {
      type: "too_many_files",
      message: "There are too many photos and videos for this order already.",
    })
  }
  const id = letterId("proof")
  await sql(
    `insert into proof_file (id, order_id, purpose, kind, type, size_bytes, sent_by, next_try_at) values (?, ?, ?, ?, ?, ?, ?, now() + interval '1 day')`,
    [id, orderId, purpose, kind, type, size, by],
  )
  return { id, upload: privateFiles().uploadLink(inbox(id), { type, size }) }
}

type Waiting = { id: string; kind: FileKind }

/** Are these files there, and what they should be? Asks the storage, so call it before a transaction. */
export async function lookAtFiles(
  container: MedusaContainer,
  ids: readonly string[],
  { orderId, purpose, by }: { orderId: string; purpose: Purpose; by: string | null },
): Promise<Waiting[]> {
  const rows = await sqlFrom(container)<Waiting>(
    `select id, kind from proof_file where id = any(?) and order_id = ? and purpose = ? and (sent_by is null) = ? and status = 'waiting' order by id`,
    [ids, orderId, purpose, by === null],
  )
  if (rows.length !== ids.length) throw wrong("A photo or video isn't known. Please send it again.")
  const files = privateFiles()
  await Promise.all(
    rows.map(async ({ id, kind }) => {
      const head = await files.look(inbox(id))
      const problem = head ? fileProblem(kind, head) : "hasn't arrived yet"
      if (problem) throw wrong(`A ${kind} ${problem}. Please send it again.`)
    }),
  )
  return rows
}

/** They belong to this record from now on, and are cleaned by the minute job. In the transaction that writes the record. */
export async function keepFiles(
  sql: Sql,
  files: readonly Waiting[],
  returnId: string | null = null,
): Promise<void> {
  const kept = await sql(
    `update proof_file set status = 'sent', sent_at = now(), next_try_at = now(), return_id = ?, updated_at = now()
     where id = any(?) and status = 'waiting' returning id`,
    [returnId, files.map(({ id }) => id)],
  )
  if (kept.length !== files.length) throw wrong("A photo or video was used already.")
}

export type ShownFile = {
  id: string
  kind: FileKind
  purpose: Purpose
  /** `sent`: it is being prepared */
  status: string
  sent_at: Date
  /** For a few minutes */
  url: string | null
}
export async function filesOf(
  sql: Sql,
  about: { orderId: string; purpose: Purpose } | { returnId: string },
): Promise<ShownFile[]> {
  const columns = "select id, kind, purpose, status, sent_at from proof_file where"
  const rest = "and status in ('sent', 'ready', 'refused') order by sent_at, id"
  const rows = await ("returnId" in about
    ? sql<Omit<ShownFile, "url">>(`${columns} return_id = ? ${rest}`, [about.returnId])
    : sql<Omit<ShownFile, "url">>(`${columns} order_id = ? and purpose = ? ${rest}`, [
        about.orderId,
        about.purpose,
      ]))
  const files = rows.length > 0 ? privateFiles() : null
  return rows.map((row) => ({
    ...row,
    url: row.status === "ready" && files ? files.viewLink(place(row.id)) : null,
  }))
}

export type ProofFile = Pick<ShownFile, "id" | "kind" | "purpose"> & { type: string; sentAt: Date }
/** Everything of an order that can be seen, for the evidence pack (Task 7.5) */
export const proofFilesOf = (sql: Sql, orderId: string): Promise<ProofFile[]> =>
  sql<ProofFile>(
    `select id, kind, purpose, type, sent_at as "sentAt" from proof_file where order_id = ? and status = 'ready' order by purpose, sent_at, id`,
    [orderId],
  )
export const readProof = (id: string): Promise<Buffer> => privateFiles().read(place(id))

const MOST_TRIES = 6
/** Every minute: files that were handed in. Returns how many are ready now. */
export async function prepareFiles(
  container: MedusaContainer,
  { stopAt = Date.now() + 20_000 } = {},
): Promise<number> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  let ready = 0
  while (Date.now() < stopAt) {
    const [file] = await sql<{ id: string; kind: FileKind; type: FileType; tries: number }>(
      // Tried again later if we stop in the middle
      `update proof_file set tries = tries + 1, next_try_at = now() + make_interval(mins => (2 ^ tries)::int), updated_at = now()
       where id = (select id from proof_file where status = 'sent' and next_try_at <= now() order by next_try_at limit 1 for update skip locked)
       returning id, kind, type, tries`,
    )
    if (!file) break
    try {
      const problem = await prepare(file)
      const { type = file.type, text = null } = problem
      await sql(
        `update proof_file set status = ?, problem = ?, type = ?, ready_at = now(), next_try_at = null, updated_at = now() where id = ? and status = 'sent'`,
        [text ? "refused" : "ready", text, type, file.id],
      )
      if (!text) ready += 1
      // What was handed in was fine, so somebody has put another file in its place, or it is damaged
      else logger.warn(`Proof file ${file.id} was refused: it ${text}`)
      await privateFiles().remove(inbox(file.id))
    } catch (error) {
      logger.error(`Proof file ${file.id} could not be prepared: ${errorNote(error)}`)
      if (file.tries < MOST_TRIES) continue
      await sql("update proof_file set next_try_at = now() + interval '1 day' where id = ?", [
        file.id,
      ])
      await alertOwner(logger, {
        severity: "warning",
        key: `proof:${file.id}`,
        title: "A photo or video of a parcel or return could not be saved",
        details: `File ${file.id}. It is tried again once a day. Please tell the developer.`,
      })
    }
  }
  return ready
}

async function prepare({
  id,
  kind,
}: {
  id: string
  kind: FileKind
}): Promise<{ type?: FileType; text?: string }> {
  const files = privateFiles()
  const head = await files.look(inbox(id))
  if (!head) {
    // Prepared before, and we stopped right after that
    const done = await files.look(place(id))
    const type = done && fileType(done.bytes)
    return type ? { type } : { text: "is gone" }
  }
  const problem = fileProblem(kind, head)
  if (problem) return { text: problem }
  if (kind === "photo") {
    try {
      const clean = cleanImage(await files.read(inbox(id)))
      await files.write(place(id), clean.bytes, clean.type)
      return { type: clean.type }
    } catch (error) {
      if (error instanceof ImageError) return { text: error.message }
      throw error
    }
  }
  // Too large to read here. It is looked at again after it was copied, because the link for uploading may still work
  await files.copy(inbox(id), place(id), fileType(head.bytes) as string)
  const copied = await files.look(place(id))
  const later = copied ? fileProblem(kind, copied) : "is gone"
  if (later) {
    await files.remove(place(id))
    return { text: later }
  }
  return { type: fileType((copied as { bytes: Buffer }).bytes) as FileType }
}

async function forget(sql: Sql, rows: readonly { id: string }[]): Promise<number> {
  // Without files the storage isn't needed, so it need not be set up either
  if (rows.length === 0) return 0
  const files = privateFiles()
  for (const { id } of rows) {
    await files.remove(inbox(id))
    await files.remove(place(id))
    await sql(
      "update proof_file set status = 'deleted', next_try_at = null, updated_at = now() where id = ?",
      [id],
    )
  }
  return rows.length
}

/** Links that were asked for a day ago and never used with a record */
export const forgetUnusedFiles = async (sql: Sql): Promise<number> =>
  forget(
    sql,
    await sql(
      "select id from proof_file where status = 'waiting' and next_try_at < now() order by id limit 2000",
    ),
  )

const KEEP = "6 months"
/** Photos and videos of returns: 6 months after the return is closed. Of parcels: 6 months after the order's last step (PRD §19). */
export const forgetOldFiles = async (sql: Sql): Promise<number> =>
  forget(
    sql,
    await sql(
      `select f.id from proof_file f left join return_request r on r.id = f.return_id join order_ops s on s.order_id = f.order_id
       where f.status in ('sent', 'ready', 'refused') and not exists (select 1 from payment_dispute d where d.order_id = f.order_id and d.ended_at is null)
         and case when f.return_id is null
         then s.status in ('delivered', 'closed', 'cancelled', 'rto_received', 'refunded', 'exchanged', 'store_credit') and s.updated_at < now() - interval '${KEEP}'
         else r.status in ('rejected', 'settled') and r.updated_at < now() - interval '${KEEP}' end
       order by f.id limit 2000`,
    ),
  )

/** "Delete my data": what the customer has sent goes at once. Our own photos are proof of what was sent, and go after 6 months. */
export const forgetFilesOfCustomer = async (sql: Sql, orderIds: readonly string[]) =>
  forget(
    sql,
    await sql(
      "select id from proof_file where order_id = any(?) and sent_by is null and status <> 'deleted'",
      [[...orderIds]],
    ),
  )
