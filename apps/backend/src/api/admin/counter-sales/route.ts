/**
 * POST /admin/counter-sales { product_code, qty, key }: a piece was sold in the shop (Task 6.8; AD-21, T24, T42). `key` is new for every sale,
 * so a double tap sells once. GET: the last sales, for the audit log. The page for the phone comes in Task 11.3.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { findByCode, listCounterSales, sellAtCounter } from "../../../checkout/counter-sale"
import { LockBusy } from "../../../checkout/stock"
import { sqlFrom } from "../../../lib/db"
import { adminId, notFound, pageOf, parse } from "../../_lib"

const bodySchema = z.strictObject({
  product_code: z.string().trim().min(1).max(60).toUpperCase(),
  qty: z.number().int().min(1).max(100),
  key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "has 8 to 64 letters, digits, - or _"),
})

const TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { product_code, qty, key } = parse(bodySchema, req.body)
  const refuse = (type: string, message: string, more: object = {}) =>
    void res.status(409).json({ type, message, ...more })
  const found = await findByCode(sqlFrom(req.scope), product_code)
  const [piece, ...others] = found
  if (!piece) throw notFound("Product code")
  if (others.length > 0 && piece.sku.toUpperCase() !== product_code) {
    const choices = found.map(({ sku, title }) => ({ product_code: sku, title }))
    return refuse("choose_one", "This product has several sizes. Please choose one.", { choices })
  }
  try {
    const sale = { piece, quantity: qty, key, by: adminId(req) ?? "staff" }
    const result = await sellAtCounter(req.scope, sale)
    const about = { product_code: piece.sku, title: piece.title, remaining: result.left }
    if (result.sold) return void res.json({ counter_sale: { ...about, qty } })
    const until = result.paying_until
    refuse(
      "not_enough",
      until
        ? `Only ${result.left} can be sold now: this piece is being paid for online until ${TIME.format(until)}.`
        : `Only ${result.left} left.`,
      { ...about, paying_until: until },
    )
  } catch (error) {
    if (!(error instanceof LockBusy)) throw error
    refuse("busy", "This piece is being sold online right now. Please try again.")
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const page = parse(z.strictObject(pageOf), req.query)
  res.json({ counter_sales: await listCounterSales(sqlFrom(req.scope), page) })
}
