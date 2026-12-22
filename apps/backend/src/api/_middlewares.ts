/** Checks and notes around Medusa's own admin routes, and limits on public ones (Phase 3). */
import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import multer from "multer"

import { importRoot } from "../catalogue/import/job"
import {
  describeAboveMrp,
  findWantedAboveMrp,
  pricesOfList,
  type WantedPrice,
} from "../catalogue/mrp-check"
import { recordPriceChange, variantsOfPriceLists } from "../catalogue/price-history"
import { sqlFrom } from "../lib/db"
import { RateLimiter } from "../lib/rate-limit"
import { adminId, clientIp } from "./_lib"

const refuse = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

type PriceBody = { id?: string; variant_id?: string; amount?: number; currency_code?: string }

/**
 * Refuses sale prices above the MRP. Medusa has no hook for price lists, so the request is checked before it
 * arrives there (docs/adr/0007).
 */
export async function checkPriceListPrices(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const body = (req.body ?? {}) as {
    prices?: PriceBody[]
    create?: PriceBody[]
    update?: PriceBody[]
  }
  const prices = [body.prices, body.create, body.update].flatMap((p) => (Array.isArray(p) ? p : []))
  const sql = sqlFrom(req.scope)
  // An update may name only the price's own id
  const ids = prices.flatMap((p) => (p?.id && (!p.variant_id || !p.currency_code) ? [p.id] : []))
  const known = await sql<{ id: string; variant_id: string; currency_code: string }>(
    `select p.id, l.variant_id, p.currency_code from price p
     join product_variant_price_set l on l.price_set_id = p.price_set_id where p.id = any(?)`,
    [ids],
  )
  const wanted = prices.flatMap((price): WantedPrice[] => {
    const row = known.find((k) => k.id === price?.id)
    const variant_id = price?.variant_id ?? row?.variant_id
    const currency_code = price?.currency_code ?? row?.currency_code
    // Anything incomplete is left for Medusa's own validation to refuse
    if (typeof price?.amount !== "number" || !variant_id || !currency_code) return []
    return [{ variant_id, amount: price.amount, currency_code }]
  })
  for (const price of wanted) {
    if (!/^\d+(\.\d{1,2})?$/.test(String(price.amount))) {
      throw refuse(`₹${price.amount} is not a price: use at most 2 decimals.`)
    }
  }
  const above = await findWantedAboveMrp(sql, wanted)
  if (above.length) throw refuse(describeAboveMrp(above))
  next()
}

/** An ended sale isn't compared when an MRP goes down, so it is compared when it is opened again. */
export async function checkReopenedPriceList(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const sql = sqlFrom(req.scope)
  const above = await findWantedAboveMrp(sql, await pricesOfList(sql, String(req.params.id)))
  if (above.length) throw refuse(describeAboveMrp(above))
  next()
}

const IDS = /\b(prod|variant|plist)_[0-9A-Za-z]{10,40}\b/g

/** Writes the admin user's id next to every price change they make (PRD §20 audit, Task 3.4). */
export function noteWhoChangedPrices(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  const since = new Date()
  let answer: unknown
  const json = res.json.bind(res)
  res.json = (body: unknown) => {
    answer = body
    return json(body)
  }
  res.on("finish", () => {
    if (res.statusCode >= 400) return
    const text = `${req.originalUrl} ${JSON.stringify(req.body ?? {})} ${JSON.stringify(answer ?? {})}`
    const ids = [...new Set(text.match(IDS) ?? [])]
    const starting = (prefix: string) => ids.filter((id) => id.startsWith(prefix))
    const work = async () => {
      const sql = sqlFrom(req.scope)
      const listed = await variantsOfPriceLists(sql, starting("plist_"))
      const own = await sql<{ id: string }>(
        "select id from product_variant where product_id = any(?) or id = any(?)",
        [starting("prod_"), starting("variant_")],
      )
      const variants = [...new Set([...listed, ...own.map((v) => v.id)])]
      await recordPriceChange(
        req.scope,
        variants,
        { source: "admin", changed_by: adminId(req) },
        since,
      )
    }
    // The change itself is saved, and the event queue records it too; only the name would be missing
    work().catch((error) =>
      req.scope
        .resolve(ContainerRegistrationKeys.LOGGER)
        .error("Could not note who changed a price", error as Error),
    )
  })
  next()
}

/** A phone number gets into an account only after a code proved it (Task 4.2): /store/customers/me/contacts. */
export function refuseUnprovenContact(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  if (req.body && typeof req.body === "object" && "phone" in req.body) {
    throw refuse("Please confirm the new mobile number with a code first.")
  }
  next()
}

export function limitPerMinute(perMinute: number) {
  const limiter = new RateLimiter(perMinute)
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void => {
    const wait = limiter.hit(clientIp(req))
    if (wait === 0) return next()
    res.setHeader("Retry-After", String(wait))
    res.setHeader("Cache-Control", "no-store")
    res
      .status(429)
      .json({ type: "too_many_requests", message: "Please wait a moment and try again." })
  }
}

/** 1 GB of photos. Cloudflare's free plan stops uploads at 100 MB: use several ZIPs or the incoming/ folder. */
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, done) => {
      const folder = path.join(importRoot(), "uploads")
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      done(null, folder)
    },
    // Never the name the browser sent
    filename: (_req, _file, done) => done(null, randomUUID()),
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 2, fields: 5, fieldSize: 100 },
}).fields([
  { name: "sheet", maxCount: 1 },
  { name: "photos", maxCount: 1 },
])

/** Saves the uploaded sheet and ZIP straight to disk, so a big ZIP never fills the memory. */
export function receiveImportFiles(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  upload(req as never, res as never, (error: unknown) => {
    if (!error) return next()
    const tooLarge = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
    next(
      refuse(
        tooLarge
          ? "The ZIP is larger than 1 GB."
          : `The upload could not be read: ${(error as Error).message}`,
      ),
    )
  })
}
