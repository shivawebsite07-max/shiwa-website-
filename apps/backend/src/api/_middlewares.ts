/** Checks and notes around Medusa's own admin routes, and limits on public ones (Phase 3). */
import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import multer from "multer"

import { networkOf } from "../auth/codes"
import { importRoot } from "../catalogue/import/job"
import {
  describeAboveMrp,
  describeTooLow,
  findWantedAboveMrp,
  isTooLow,
  pricesOfList,
  type WantedPrice,
} from "../catalogue/mrp-check"
import { acceptPrices, computeCheckoutTotals, showTotals } from "../checkout/totals"
import { noteBlockedPincode, noteOrderSignals } from "../checkout/signals"
import { recordPriceChange, variantsOfPriceLists } from "../catalogue/price-history"
import { sqlFrom } from "../lib/db"
import { holdCoupon, isHeld, removeCoupon } from "../offers/cart-coupon"
import { RateLimiter } from "../lib/rate-limit"
import { reportTampering } from "../lib/security-log"
import { checkAddress } from "../pincodes/check-address"
import { getSetting } from "../settings"
import { findAccess } from "./_guards/access"
import { adminId, clientIp } from "./_lib"

const refuse = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

type PriceBody = { id?: string; variant_id?: string; amount?: number; currency_code?: string }

/**
 * Refuses sale prices above the MRP and below ₹1. Medusa has no hook for price lists, so the request is checked before it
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
    if (isTooLow(price.amount)) throw refuse(describeTooLow("Sale price", price.amount))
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
  const prices = await pricesOfList(sql, String(req.params.id))
  const low = prices.find((price) => isTooLow(price.amount))
  if (low) throw refuse(describeTooLow("Sale price", low.amount))
  const above = await findWantedAboveMrp(sql, prices)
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

/** For notes that help the checks of an order: a problem with them must never stop a customer. */
async function withoutStopping(
  req: MedusaRequest,
  problem: string,
  work: () => Promise<void>,
): Promise<void> {
  try {
    await work()
  } catch (error) {
    req.scope.resolve(ContainerRegistrationKeys.LOGGER).error(problem, error as Error)
  }
}

/** From which phone number, address and connection an order comes (AD-17). TODO(Task 6.8): also for cash orders. */
export async function noteOrderAttempt(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  await withoutStopping(req, "Could not note where an order comes from", () =>
    noteOrderSignals(sqlFrom(req.scope), String(req.params.id), clientIp(req)),
  )
  next()
}

const ADDRESS_FLAGS = ["address_name", "is_default_shipping", "is_default_billing"]

const refuseAddress = (res: MedusaResponse, problems: Record<string, string>): void => {
  // `fields` lets the form show each sentence next to its field (CO-04)
  const message = [...new Set(Object.values(problems))].join(" ")
  res.status(400).json({ type: "invalid_data", message, fields: problems })
}

/** Medusa's own check of the body has already run and kept a copy: its route reads that one. */
function replaceBody(req: MedusaRequest, body: Record<string, unknown>): void {
  req.body = body
  if (req.validatedBody) req.validatedBody = { ...req.validatedBody, ...body }
}

/**
 * Saved addresses (Task 4.4). A change needs the whole address, so the parts always fit together; only the name of
 * the address and the default marks can be changed on their own.
 */
export async function checkSavedAddress(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const entries = Object.entries((req.body ?? {}) as Record<string, unknown>)
  const flags = entries.filter(([name]) => ADDRESS_FLAGS.includes(name))
  const parts = entries.filter(([name]) => !ADDRESS_FLAGS.includes(name))
  if (parts.length || !flags.length || !req.params.address_id) {
    const checked = await checkAddress(sqlFrom(req.scope), Object.fromEntries(parts))
    if ("problems" in checked) return refuseAddress(res, checked.problems)
    replaceBody(req, { ...checked.address, ...Object.fromEntries(flags) })
  }
  next()
}

/**
 * Delivery and billing address of a cart. The cart's own address may also be named by its id alone (checked by
 * guardOwnership): that one was checked when it was saved.
 */
export async function checkCartAddresses(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const body = { ...(req.body as Record<string, unknown> | undefined) }
  for (const name of ["shipping_address", "billing_address"]) {
    const sent = body[name]
    if (!sent || typeof sent !== "object") continue
    const { id, ...parts } = sent as Record<string, unknown>
    if (id !== undefined && !Object.keys(parts).length) continue
    const checked = await checkAddress(sqlFrom(req.scope), parts)
    if ("problems" in checked) return refuseAddress(res, checked.problems)
    body[name] = { ...(id === undefined ? {} : { id }), ...checked.address }
    if (name === "shipping_address") {
      const { postal_code, phone } = checked.address
      await withoutStopping(req, "Could not note a blocked pincode", () =>
        noteBlockedPincode(sqlFrom(req.scope), String(postal_code), String(phone)),
      )
    }
  }
  replaceBody(req, body)
  next()
}

export function limitPerMinute(perMinute: number) {
  const limiter = new RateLimiter(perMinute)
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void => {
    const wait = limiter.hit(networkOf(clientIp(req)))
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

/**
 * The emergency switches, enforced on the server (rule 13, AD-22). Read from the database, never from the cache.
 * Only starting a payment is refused: a payment already made must still become an order (Phase 6).
 */
export async function refuseWhilePaymentIsOff(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const switches = await getSetting(req.scope, "switches")
  if (switches.checkout_paused) {
    res.status(503).json({ type: "checkout_paused", message: switches.checkout_paused_message })
    return
  }
  // TODO(Task 6.8): cash on delivery starts here too, and must then stay possible (T41)
  if (!switches.online_payment_enabled) {
    res.status(503).json({
      type: "online_payment_off",
      message: "Online payment isn't available right now. Please try again later.",
    })
    return
  }
  next()
}

/** The cart that this payment collection belongs to */
async function cartOfPayment(req: MedusaRequest): Promise<string | undefined> {
  const [link] = await sqlFrom(req.scope)<{ cart_id: string }>(
    "select cart_id from cart_payment_collection where payment_collection_id = ? and deleted_at is null",
    [String(req.params.id)],
  )
  return link?.cart_id
}

/**
 * Holds the coupon for this payment (T35). If it can't be used any more, the customer is told once and sees the new
 * total before trying again; nobody ever pays more than what was shown.
 */
async function couponIsFine(
  req: MedusaRequest,
  res: MedusaResponse,
  cartId: string,
): Promise<boolean> {
  const problem = await holdCoupon(req.scope, cartId, "online")
  if (!problem) return true
  const { text, ...rest } = problem
  const keep = problem.code === "phone_needed"
  if (!keep) await removeCoupon(req.scope, cartId)
  res.status(409).json({
    type: "coupon_problem",
    message: keep ? text : `${text} We removed the coupon, so please check the new total.`,
    ...rest,
  })
  return false
}

export async function holdCouponForPayment(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const cartId = await cartOfPayment(req)
  if (!cartId || (await couponIsFine(req, res, cartId))) next()
}

/** The `version` of the totals that the customer has in front of them */
export const TOTAL_VERSION_HEADER = "x-total-version"

/**
 * The last look before a payment (Task 5.6; CO-15, CT-05, CO-16, T13, T33): the PAN is there, every piece can still be
 * bought, and the total is the one the customer has seen. The answer has the new totals, for the page to show.
 * Razorpay is asked only for an attempt with `grand_total_paise` of these totals, never for Medusa's total (ADR 0025).
 * TODO(Task 6.4): `startPayment` makes that attempt and takes over these checks.
 */
export async function checkTotalBeforePayment(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const cartId = await cartOfPayment(req)
  const totals =
    cartId &&
    (await computeCheckoutTotals(req.scope, cartId, {
      paymentMethod: "online",
      ip: clientIp(req),
    }))
  if (!totals) return next()
  if (totals.decision.panRequired && !totals.tax_identity) {
    res.status(400).json({
      type: "pan_required",
      message: "Orders above ₹2,00,000 need your PAN. It is required by law.",
    })
    return
  }
  const seen = String(req.headers[TOTAL_VERSION_HEADER] ?? "")
  const refuseWith = (type: string, message: string) =>
    res.status(409).json({ type, message, totals: showTotals(totals, seen) })
  if (!totals.can_pay) {
    const problem = totals.warnings.find(({ blocking }) => blocking)
    refuseWith("cannot_pay", problem?.text ?? "Your cart is empty. Add a piece first.")
    return
  }
  if (seen !== totals.version) {
    const text = "The total of your order has changed. Please check it before you pay."
    refuseWith("total_changed", text)
    return
  }
  await acceptPrices(sqlFrom(req.scope), totals)
  next()
}

const BUYING = /^\/store\/(carts|payment-collections|shipping-options|orders)(\/|$)/i
const MONEY_WORDS = /(^|_)(price|total|subtotal|amount|discount|fee|tax|saving|paise|mrp)s?(_|$)/

/** Names of fields that say what something costs, also deep inside "data" or "metadata" */
export function moneyFields(value: unknown, depth = 0): string[] {
  if (!value || typeof value !== "object" || depth > 5) return []
  return Object.entries(value).flatMap(([name, inner]) => {
    const words = name.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase()
    return [
      ...(!Array.isArray(value) && MONEY_WORDS.test(words) ? [name.slice(0, 40)] : []),
      ...moneyFields(inner, depth + 1),
    ]
  })
}

/** Only the shop decides what something costs. A browser that sends an amount is refused, and noted (T33, rule 2). */
export function refusePrices(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  const path = req.originalUrl.split("?")[0] ?? ""
  const fields = BUYING.test(path) ? moneyFields(req.body) : []
  if (fields.length === 0) return next()
  const route = findAccess(req.method, path)?.route ?? "unknown"
  reportTampering(req, { ip: clientIp(req), route, fields })
  throw refuse("Prices and totals are worked out by the shop and can't be sent.")
}

/** TODO(Task 6.5): an order that is already paid must never be refused here. Until then nothing can be paid. */
export async function holdCouponForOrder(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const cartId = String(req.params.id)
  const sql = sqlFrom(req.scope)
  const [open] = await sql("select 1 from cart where id = ? and completed_at is null", [cartId])
  if (!open || (await isHeld(sql, cartId)) || (await couponIsFine(req, res, cartId))) next()
}

/** Medusa's own way to add coupons to a cart knows nothing of our conditions. */
export function refusePromoCodes(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  if (req.body && typeof req.body === "object" && "promo_codes" in req.body) {
    throw refuse("Please add a coupon with /store/carts/:id/coupon.")
  }
  next()
}

/** For Medusa's routes that would go around our own (ADR 0024). They answer as if they weren't there. */
export function closedRoute(_req: MedusaRequest, res: MedusaResponse): void {
  res.status(404).json({ type: "not_found", message: "Not found" })
}

/** A promotion made on Medusa's own page would apply without our limits, or to every cart. */
export function useCouponsPage(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  if (req.method === "GET" || req.method === "HEAD") return next()
  throw refuse("Please use Promotions → Coupons to add or change a coupon.")
}
