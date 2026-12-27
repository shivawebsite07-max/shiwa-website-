/**
 * Shop settings the owner can change without a new release (rule 13), with their limits and defaults
 * (docs/decisions.md Part 3). Design: docs/adr/0018.
 *
 * - `getSetting` / `readSetting` ask the database: always use these to decide something (price, COD, switches).
 * - `cachedSettings` comes from Redis: only to show something.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { emitEvent } from "../catalogue/events"
import { sqlFrom, type Sql } from "../lib/db"
import { isGstin } from "../lib/gstin"
import { SHOP_SETTINGS_MODULE } from "../modules/shop-settings"
import type ShopSettingsModuleService from "../modules/shop-settings/service"
import { SELLER_STATE_CODE } from "../tax/gst"
import { holidayList } from "./holiday-list"
import { pincodeList } from "./pincode-list"

const count = (max: number, standard: number) => z.number().int().min(1).max(max).default(standard)
/** Whole paise, written in rupees here because that is how the owner decided them */
const rupees = (standard: number, max = 1_00_000) =>
  z
    .number()
    .int()
    .min(0)
    .max(max * 100)
    .default(standard * 100)

/** GST rate in hundredths of a percent: 300 = 3%. Until the CA answers Q4 and Q13: the same as the jewellery */
const gstRate = z.number().int().min(0).max(4000).default(300)
const gstCode = z
  .string()
  .regex(/^\d{4}(\d{2}){0,2}$/, "must be an HSN or SAC code of 4, 6 or 8 digits")
  .default("7117")

/** Section 186, Income-tax Act 2025: no cash of ₹2 lakh or more, so COD always stays below it (CO-16). */
export const LEGAL_CASH_LIMIT_PAISE = 2_00_000_00
/** Rule 159, Income-tax Rules 2026: PAN or Form 97 above ₹2 lakh. Fixed by law, so it can't be changed. */
export const PAN_ABOVE_PAISE = 2_00_000_00

export const HIDEABLE_PAYMENT_METHODS = [
  "upi",
  "card",
  "netbanking",
  "wallet",
  "emi",
  "paylater",
] as const

export const SETTINGS = {
  /** Defaults agreed by the owner: docs/decisions.md Part 3. A daily number of 0 stops that channel. */
  login_codes: z
    .object({
      per_receiver_10_min: count(10, 3),
      per_receiver_day: count(50, 10),
      per_ip_hour: count(1000, 20),
      email_per_day: z.number().int().min(0).max(10_000).default(300),
      whatsapp_per_day: z.number().int().min(0).max(10_000).default(500),
      /** Narrow on purpose: a long life or many tries would make a 6-digit code easy to guess */
      code_valid_minutes: z.number().int().min(2).max(15).default(5),
      code_max_attempts: z.number().int().min(3).max(10).default(5),
      /** For new logins; the ones that are open keep the end they were given */
      stay_logged_in_days: count(90, 30),
      /** How long a guest sees an order after a tracking code, or after buying */
      order_details_minutes: z.number().int().min(5).max(120).default(30),
      /** Off until the shop's WhatsApp is connected (Phase 10) */
      whatsapp_login: z.boolean().default(false),
    })
    .strict(),

  /** Emergency switches (AD-22). COD's own switch is only here, so two settings can never disagree. */
  switches: z
    .object({
      checkout_paused: z.boolean().default(false),
      checkout_paused_message: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .default(
          "Checkout is closed for a short while. Your cart is saved, please try again soon.",
        ),
      online_payment_enabled: z.boolean().default(true),
      cod_enabled: z.boolean().default(true),
      payment_methods_hidden: z.array(z.enum(HIDEABLE_PAYMENT_METHODS)).max(6).default([]),
      /** Cashfree joins this list when it is built (Phase 16.4). Until then nobody can switch to it by mistake. */
      active_gateway: z.enum(["razorpay"]).default("razorpay"),
    })
    .strict(),

  shipping: z
    .object({
      /** Free from this amount on, after coupons (Q1) */
      free_shipping_threshold_paise: rupees(999),
      standard_shipping_fee_paise: rupees(79, 10_000),
      same_day_fee_paise: rupees(149, 10_000),
      same_day_cutoff_ist: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be a time such as 13:00")
        .default("13:00"),
      /** Empty = same-day delivery isn't offered */
      same_day_pincodes: pincodeList,
      /** Working days until the parcel leaves the shop (24–48 hours, PRD §21) */
      dispatch_days_min: z.number().int().min(0).max(30).default(1),
      dispatch_days_max: z.number().int().min(0).max(30).default(2),
      /** Working days on the road. Together with the dispatch: 3–7 days (CO-05) */
      transit_days_min: z.number().int().min(0).max(30).default(2),
      transit_days_max: z.number().int().min(0).max(30).default(5),
      /** Places no courier goes to. Phase 9 asks Shiprocket instead */
      undeliverable_pincodes: pincodeList,
      holidays: holidayList,
    })
    .strict(),

  cod: z
    .object({
      cod_max_order_paise: z
        .number()
        .int()
        .min(0)
        .max(LEGAL_CASH_LIMIT_PAISE - 1, "must stay below ₹2,00,000 (cash limit by law)")
        .default(5_000_00),
      cod_fee_paise: rupees(49, 10_000),
      cod_blocked_pincodes: pincodeList,
      cod_max_refusals: count(20, 2),
      cod_confirm_call_after_hours: count(168, 12),
      cod_auto_cancel_hours: count(168, 24),
      /** The owner hears of it when a courier hasn't paid out the cash of an order after this time (Task 7.1) */
      cod_remittance_days: count(60, 10),
    })
    .strict(),

  payment: z
    .object({
      prepaid_saving: z
        .discriminatedUnion("type", [
          z.object({ type: z.literal("flat"), value_paise: rupees(50, 10_000) }).strict(),
          z
            .object({
              type: z.literal("percent"),
              /** Hundredths of a percent: 500 = 5% */
              value_bp: z.number().int().min(1).max(5000),
              cap_paise: z.number().int().min(1).max(10_000_00),
            })
            .strict(),
        ])
        .default({ type: "flat", value_paise: 50_00 }),
      reservation_minutes: count(60, 15),
      pay_now_reminder_minutes: count(1440, 15),
      unpaid_order_close_minutes: count(1440, 60),
      /** PRD §10, T32: for a customer whose late payment is sent back because the piece is sold. 0 = no coupon */
      apology_coupon_paise: z
        .number()
        .int()
        .min(0)
        .max(10_000_00)
        .refine((value) => value === 0 || value >= 100, "must be 0 or at least ₹1")
        .default(100_00),
    })
    .strict(),

  /** CT-08. One wrap with a message card per order. 0 = not offered, until the owner names a price */
  gift_wrap: z.object({ gift_wrap_price_paise: rupees(0, 10_000) }).strict(),

  returns: z
    .object({
      return_window_days: count(90, 7),
      damage_report_hours: count(720, 48),
      reverse_pickup_fee_paise: rupees(99, 10_000),
      /** 0: never ends. Only for credit that is given from then on (Q3) */
      store_credit_valid_days: z.number().int().min(0).max(3650).default(0),
      refund_single_approver_limit_paise: rupees(2_500),
      /** C10: never above the refund limit, so every refund that needs two people also has a video */
      packing_video_above_paise: rupees(2_000),
    })
    .strict(),

  order_checks: z
    .object({
      high_value_review_paise: rupees(10_000, 10_00_000),
      first_cod_review_paise: rupees(3_000, 10_00_000),
      velocity_orders_24h: count(100, 3),
      shipment_protection_from_paise: rupees(2_500, 10_00_000),
      /** The law asks for it above ₹50,000; earlier is allowed, later isn't */
      eway_bill_threshold_paise: rupees(50_000, 50_000),
      /** Tenths of a gram: 5 = 0.5 g */
      qc_weight_tolerance_dg: z.number().int().min(0).max(100).default(5),
    })
    .strict(),

  catalogue: z
    .object({
      /** Units of a bestseller kept back from online (decision 18, C4) */
      bestseller_buffer_default: z.number().int().min(0).max(100).default(1),
      /** "Only N left" shows when this many or fewer really are left */
      low_stock_threshold: z.number().int().min(0).max(100).default(2),
      new_for_days: count(365, 30),
      bestselling_days: count(365, 90),
      popular_search_days: count(365, 30),
      popular_search_min_visitors: count(1000, 3),
    })
    .strict(),

  /** Only for what isn't a product: every product has its own rate and HSN code (Task 5.2, ADR 0019) */
  tax: z
    .object({
      shipping_gst_rate_bp: gstRate,
      shipping_hsn_sac: gstCode,
      cod_fee_gst_rate_bp: gstRate,
      cod_fee_hsn_sac: gstCode,
      gift_wrap_gst_rate_bp: gstRate,
      gift_wrap_hsn_sac: gstCode,
    })
    .strict(),

  /** Who sells, as printed on every new invoice (Task 8.1; Q5, Q6). An invoice that exists never changes */
  invoice: z
    .object({
      legal_name: z.string().trim().min(1).max(100).default("Shiva Jewel's"),
      address: z
        .string()
        .trim()
        .min(10)
        .max(200)
        .default("324, Ground Floor, Nawada Bazar, Najafgarh, New Delhi 110043"),
      gstin: z
        .string()
        .trim()
        .toUpperCase()
        .refine(isGstin, "isn't a GSTIN: please compare every letter and digit")
        .refine(
          (gstin) => gstin.startsWith(SELLER_STATE_CODE),
          "must start with 07: the shop's GST is worked out for Delhi",
        )
        .default("07AHFPM2872A1ZM"),
      /** Money without a piece coming back. The careful way until a CA has answered: the GST of the invoice stays (Task 14.4) */
      goodwill_reduces_gst: z.boolean().default(false),
      /** Off until the shop has an accountant: on the 2nd of each month they get the GST files of the month before (AD-05, AD-10) */
      send_monthly_files: z.boolean().default(false),
      accountant_email: z.union([z.literal(""), z.email().max(254)]).default(""),
    })
    .strict(),

  storefront: z
    .object({
      /** GL-02. Empty = no bar */
      announcement_bar: z
        .string()
        .trim()
        .max(120)
        .default("Free shipping above ₹999 · COD available"),
    })
    .strict(),
}

export type SettingName = keyof typeof SETTINGS
export type Setting<Name extends SettingName> = z.output<(typeof SETTINGS)[Name]>
export type AllSettings = { [Name in SettingName]: Setting<Name> }

/** Can anybody pay online now? Not if it is switched off, and not if every way to pay is hidden (AD-22). */
export const onlinePaymentPossible = (
  switches: Pick<Setting<"switches">, "online_payment_enabled" | "payment_methods_hidden">,
): boolean =>
  switches.online_payment_enabled &&
  HIDEABLE_PAYMENT_METHODS.some((method) => !switches.payment_methods_hidden.includes(method))

/** Rules between two values of one group. The answer is what is wrong, in plain words. */
const RULES: { [Name in SettingName]?: (value: Setting<Name>) => string | null } = {
  cod: (v) =>
    v.cod_confirm_call_after_hours < v.cod_auto_cancel_hours
      ? null
      : "The confirmation call must come before the automatic cancellation.",
  shipping: (v) =>
    v.dispatch_days_min <= v.dispatch_days_max && v.transit_days_min <= v.transit_days_max
      ? null
      : "The shortest time can't be longer than the longest time.",
  payment: (v) =>
    v.reservation_minutes <= v.unpaid_order_close_minutes
      ? null
      : "Unpaid orders can't close before the stock hold ends.",
  invoice: (v) =>
    v.send_monthly_files && v.accountant_email === ""
      ? "The monthly files need the accountant's email address."
      : null,
  returns: (v) =>
    v.packing_video_above_paise <= v.refund_single_approver_limit_paise
      ? null
      : "Packing videos must start at or below the refund limit for one approver.",
}

export const SETTING_CHANGED_EVENT = "shop-settings.changed"
const CACHE_KEY = "shop-settings"
/** Only a safety net for a Redis problem while saving; normally the entry is dropped at once */
const CACHE_SECONDS = 60

const moduleOf = (container: MedusaContainer): ShopSettingsModuleService =>
  container.resolve(SHOP_SETTINGS_MODULE)

const read = <Name extends SettingName>(name: Name, saved: unknown): Setting<Name> =>
  SETTINGS[name].parse(saved ?? {}) as Setting<Name>

/** The value now, straight from the database. Missing parts take their default. */
export async function getSetting<Name extends SettingName>(
  container: MedusaContainer,
  name: Name,
): Promise<Setting<Name>> {
  return readSetting(sqlFrom(container), name)
}

/** The same for code that only has a database connection. */
export async function readSetting<Name extends SettingName>(
  sql: Sql,
  name: Name,
): Promise<Setting<Name>> {
  const [row] = await sql<{ value: unknown }>(
    "select value from shop_setting_change where key = ? order by position desc limit 1",
    [name],
  )
  return read(name, row?.value)
}

type Versioned = { [Name in SettingName]: { value: Setting<Name>; version: number } }

/** Every setting with its version (0 = never changed), straight from the database. */
export async function allSettings(container: MedusaContainer): Promise<Versioned> {
  const rows = await sqlFrom(container)<{ key: string; value: unknown; position: number }>(
    "select distinct on (key) key, value, position from shop_setting_change order by key, position desc",
  )
  const saved = new Map(rows.map((row) => [row.key, row]))
  return Object.fromEntries(
    (Object.keys(SETTINGS) as SettingName[]).map((name) => [
      name,
      { value: read(name, saved.get(name)?.value), version: saved.get(name)?.position ?? 0 },
    ]),
  ) as Versioned
}

const newest = (settings: Versioned): number =>
  Math.max(...Object.values(settings).map(({ version }) => version))
const valuesOf = (settings: Versioned): AllSettings =>
  Object.fromEntries(
    Object.entries(settings).map(([name, { value }]) => [name, value]),
  ) as AllSettings

const warn = (container: MedusaContainer, what: string, error: unknown): void =>
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .warn(`shop settings: ${what} (${error instanceof Error ? error.name : "unknown error"})`)

/** Every setting, from Redis when possible. Works without Redis too, only slower. */
export async function cachedSettings(container: MedusaContainer): Promise<AllSettings> {
  const cache = container.resolve(Modules.CACHING)
  try {
    const known = (await cache.get({ key: CACHE_KEY })) as AllSettings | null
    if (known) return known
  } catch (error) {
    warn(container, "the cache can't be read", error)
  }
  const fresh = await allSettings(container)
  try {
    await cache.set({ key: CACHE_KEY, data: valuesOf(fresh), ttl: CACHE_SECONDS })
    // Changed between reading and storing? Then the entry is already old, and its clearing came too early.
    if (newest(await allSettings(container)) !== newest(fresh)) {
      await cache.clear({ key: CACHE_KEY })
      return valuesOf(await allSettings(container))
    }
  } catch (error) {
    warn(container, "the cache can't be written", error)
  }
  return valuesOf(fresh)
}

/**
 * Saves a whole group and records who changed it, with the old and the new value. `version` is the one the person
 * was looking at: if somebody else saved in between, nothing is overwritten.
 */
export async function saveSetting<Name extends SettingName>(
  container: MedusaContainer,
  name: Name,
  value: Setting<Name>,
  changedBy: string,
  version?: number,
): Promise<void> {
  const wanted = read(name, value)
  const problem = RULES[name]?.(wanted)
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
  const result = await moduleOf(container).change(name, wanted, changedBy, {
    standard: read(name, {}),
    ...(version === undefined ? {} : { version }),
  })
  if (result === "outdated") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Somebody else changed these settings in the meantime. Reload the page and try again.",
    )
  }
  if (result === "unchanged") return
  try {
    await container.resolve(Modules.CACHING).clear({ key: CACHE_KEY })
  } catch (error) {
    warn(container, `the cache could not be cleared, up to ${CACHE_SECONDS} s old values`, error)
  }
  await emitEvent(container, SETTING_CHANGED_EVENT, { name })
}
