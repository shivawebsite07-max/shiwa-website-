import type { MedusaContainer } from "@medusajs/framework/types"

import { inTransaction, sqlFrom } from "../../src/lib/db"
import { letterId } from "../../src/lib/letter-id"
import { prepareFiles } from "../../src/returns/files"
import { payableCart } from "./holds"
import { newEmail } from "./login"
import { moveTo, notePacking, payFor } from "./orders"
import type { Headers, shopVisitors } from "./visitors"

/** A small JPEG with the kind of note that phones hide in photos */
export const HIDDEN = "GPS 28.61 N FakePhone"
const segment = (marker: number, body: string): Buffer => {
  const head = Buffer.from([0xff, marker, 0, 0])
  head.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([head, Buffer.from(body, "latin1")])
}
export const photo = (): Buffer =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe1, `Exif\0\0${HIDDEN}`),
    segment(0xdb, "\0".repeat(65)),
    segment(0xda, "\0".repeat(8)),
    Buffer.from("picture"),
    Buffer.from([0xff, 0xd9]),
  ])
export const video = (): Buffer =>
  Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom\0\0\0\0isommp42 film")])

type Tools = Pick<ReturnType<typeof shopVisitors>, "send" | "sql" | "shop" | "address">
export type Person = { id?: string; email: string; headers: Headers }
export type PackedLine = {
  id: string
  quantity: number
  tags: { tag: string; weight: number }[]
  to_pay_paise: number
}

export function returnTools(
  { send, sql, shop, address }: Tools,
  getContainer: () => MedusaContainer,
  staff: () => Headers,
) {
  const packedLines = (orderId: string) =>
    sql<PackedLine>(
      `select l->>'order_line_id' as id, (l->>'quantity')::int as quantity, (l->>'to_pay_paise')::int as to_pay_paise,
         (select jsonb_agg(jsonb_build_object('tag', p.tag_number, 'weight', p.weight_dg) order by p.tag_number)
          from packed_piece p where p.order_line_id = l->>'order_line_id') as tags
       from order_ops s join checkout_attempt a on a.id = s.attempt_id, jsonb_array_elements(a.snapshot->'lines') with ordinality as x(l, n)
       where s.order_id = ? order by n`,
      [orderId],
    )

  /** Asks for a link and sends the file there, as a browser does */
  async function upload(
    where: string,
    headers: Headers,
    { bytes = photo(), type = "image/jpeg", size = bytes.length, ...body }: Upload = {},
  ): Promise<{ id: string; status: number; sent: number; message?: string }> {
    const { status, data } = await send(`POST ${where}`, headers, { type, size, ...body })
    if (status !== 201) return { id: "", status, sent: 0, message: data.message }
    const path = new URL(data.upload.url).pathname
    const put = await send(`PUT ${path}`, { "content-type": type }, bytes)
    return { id: data.id, status, sent: put.status }
  }
  const customerPhoto = async (orderId: string, headers: Headers) =>
    (await upload(`/store/orders/${orderId}/return-files`, headers)).id
  const staffPhoto = async (orderId: string, purpose: "packing" | "qc", more: Upload = {}) =>
    (await upload(`/admin/order-ops/${orderId}/files`, staff(), { purpose, ...more })).id

  return {
    packedLines,
    upload,
    customerPhoto,
    staffPhoto,
    /** The minute job for photos */
    cleaned: () => prepareFiles(getContainer()),

    /** A paid order. Without a login: a guest */
    async paid(
      person: Partial<Person> = {},
      items: [string, number][] = [[shop().variantId, 1]],
    ): Promise<string> {
      const who = {
        email: person.email ?? newEmail(),
        ...(person.id ? { customer_id: person.id } : {}),
      }
      const cart = await payableCart(getContainer(), shop(), items, address(), who)
      return (await payFor(getContainer(), cart)).orderId
    },
    delivered: (orderId: string) =>
      moveTo(getContainer(), orderId, ["packed", "shipped", "out_for_delivery", "delivered"]),

    ask: (orderId: string, headers: Headers, body: object) =>
      send(`POST /store/orders/${orderId}/returns`, headers, body),
    /** Approved, and the parcel is here */
    async arrived(returnId: string): Promise<void> {
      for (const step of ["approve", "received"]) {
        const { status, data } = await send(
          `POST /admin/return-requests/${returnId}/${step}`,
          staff(),
          {},
        )
        if (status !== 200) throw new Error(`${step}: ${data.message}`)
      }
    },
    /** Every piece as it was sent, or changed by `change` */
    async check(orderId: string, returnId: string, change: (piece: Look, at: number) => Look) {
      const pieces = await sql<{ id: string; line: string }>(
        "select id, order_line_id as line from return_piece where return_id = ? order by order_line_id, id",
        [returnId],
      )
      const lines = await packedLines(orderId)
      const used = new Map<string, number>()
      const looks = pieces.map(({ id, line }, at) => {
        const nth = used.get(line) ?? 0
        used.set(line, nth + 1)
        const packed = lines.find((one) => one.id === line)?.tags[nth]
        return change(
          {
            id,
            tag_number: packed?.tag ?? null,
            weight_dg: packed?.weight ?? null,
            photos_match: true,
          },
          at,
        )
      })
      const files = [await staffPhoto(orderId, "qc")]
      return send(`POST /admin/return-requests/${returnId}/check`, staff(), {
        pieces: looks,
        files,
      })
    },
  }
}
type Upload = { bytes?: Buffer; type?: string; size?: number; purpose?: string }
export type Look = {
  id: string
  tag_number: string | null
  weight_dg: number | null
  photos_match: boolean
  note?: string
  restock?: boolean
}

/** A return whose only piece has passed the check, written by hand: for tests about the money after it. Gives the key for its refunds. */
export async function passedReturn(container: MedusaContainer, orderId: string): Promise<string> {
  await notePacking(container, orderId)
  const id = letterId("ret")
  await inTransaction(container, async (sql) => {
    const [piece] = await sql<{ id: string; line: string; tag: string }>(
      "select id, order_line_id as line, tag_number as tag from packed_piece where order_id = ? limit 1",
      [orderId],
    )
    if (!piece) throw new Error("Nothing was packed")
    await sql(
      "insert into return_request (id, order_id, number, at_fault, fee_paise) values (?, ?, 1, true, 0)",
      [id, orderId],
    )
    await sql(
      "insert into return_piece (id, return_id, order_id, order_line_id, reason, at_fault, outcome, value_paise) values (?, ?, ?, ?, 'damaged', true, 'refund', 100)",
      [letterId("rpiece"), id, orderId, piece.line],
    )
    const to = (status: string, more: string) =>
      sql(`update return_request set status = '${status}', ${more} where id = ?`, [id])
    await to("approved", "decided_by = 'test', decided_at = now()")
    await to("received", "received_by = 'test', received_at = now()")
    await sql(
      "update return_piece set result = 'passed', packed_piece_id = ?, tag_seen = ?, weight_dg = 500, photos_match = true where return_id = ?",
      [piece.id, piece.tag, id],
    )
    await to("checked", "checked_by = 'test', checked_at = now()")
  })
  return `return-${id}-1`
}
export const statusOf = async (container: MedusaContainer, orderId: string) =>
  (
    await sqlFrom(container)<{ status: string }>(
      "select status from order_ops where order_id = ?",
      [orderId],
    )
  )[0]?.status
