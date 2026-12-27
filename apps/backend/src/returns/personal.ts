/** Returns in "Download my data" and "Delete my data" (Task 7.4; AC-05; ADR 0017, 0037) */
import type { Sql } from "../lib/db"
import { fromPaise, type Paise } from "../lib/money"
import { forgetFilesOfCustomer } from "./files"
import { returnNumber } from "./request"

/** The customer's own words and photos go. What was returned, and what our check found, stays with the order. */
export async function forgetReturnsOf(sql: Sql, orderIds: readonly string[]): Promise<void> {
  await forgetFilesOfCustomer(sql, orderIds)
  await sql(
    "update return_request set note = null, sent_back_note = null, updated_at = now() where order_id = any(?) and (note is not null or sent_back_note is not null)",
    [[...orderIds]],
  )
}

type Row = {
  display_id: number
  number: number
  status: string
  note: string | null
  asked_at: Date
  refuse_reason: string | null
  photos: number
  pieces: { reason: string; wish: string; value_paise: Paise; result: string | null }[]
}
export async function returnsForExport(sql: Sql, orderIds: readonly string[]) {
  const rows = await sql<Row>(
    `select o.display_id, r.number, r.status, r.note, r.created_at as asked_at, r.refuse_reason,
       (select count(*)::int from proof_file f where f.return_id = r.id and f.sent_by is null and f.status <> 'deleted') as photos,
       (select jsonb_agg(jsonb_build_object('reason', p.reason, 'wish', p.outcome, 'value_paise', p.value_paise, 'result', p.result) order by p.id)
        from return_piece p where p.return_id = r.id) as pieces
     from return_request r join "order" o on o.id = r.order_id where r.order_id = any(?) order by r.created_at`,
    [[...orderIds]],
  )
  return rows.map(({ display_id, number, pieces, photos, ...row }) => ({
    number: returnNumber(display_id, number),
    ...row,
    photos_and_videos: photos,
    pieces: pieces.map(({ value_paise, ...piece }) => ({
      ...piece,
      value: fromPaise(value_paise),
    })),
  }))
}
