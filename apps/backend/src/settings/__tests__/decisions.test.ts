/**
 * The owner's list of what admin must be able to change (docs/decisions.md Part 3) against the settings. A new line
 * there fails here until it has a setting, or a reason why it can't have one.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"

import { SETTINGS, type SettingName } from ".."

const NOT_A_SETTING: Record<string, string> = {
  "PAN / Form 97 required above": "fixed by law (CO-16)",
  "Soft-launch thank-you coupon":
    "an ordinary coupon, made on the Coupons page once the amount is decided",
  "Plating promise": "none until decision 22",
}

const WHERE: Record<string, string[]> = {
  "Free-shipping threshold": ["shipping.free_shipping_threshold_paise"],
  "Standard shipping fee (below threshold)": ["shipping.standard_shipping_fee_paise"],
  "Same-day NCR fee": ["shipping.same_day_fee_paise"],
  "Same-day cut-off (IST)": ["shipping.same_day_cutoff_ist"],
  "Same-day pincode list": ["shipping.same_day_pincodes"],
  "Dispatch time, ready stock": ["shipping.dispatch_days_min", "shipping.dispatch_days_max"],
  "Holiday list for delivery estimates": ["shipping.holidays"],
  "COD enabled": ["switches.cod_enabled"],
  "COD maximum order value": ["cod.cod_max_order_paise"],
  "COD fee": ["cod.cod_fee_paise"],
  "COD blocked pincodes": ["cod.cod_blocked_pincodes"],
  "COD blocked after N refused deliveries": ["cod.cod_max_refusals"],
  "COD confirmation call after": ["cod.cod_confirm_call_after_hours"],
  "COD auto-cancel after": ["cod.cod_auto_cancel_hours"],
  "Alert when a courier hasn't paid out COD cash after": ["cod.cod_remittance_days"],
  "Prepaid saving": ["payment.prepaid_saving"],
  "E-way bill flag above": ["order_checks.eway_bill_threshold_paise"],
  "Stock hold at payment": ["payment.reservation_minutes"],
  "Unpaid order closes after": ["payment.unpaid_order_close_minutes"],
  "Pay-now reminder after": ["payment.pay_now_reminder_minutes"],
  "Bestseller stock buffer": ["catalogue.bestseller_buffer_default"],
  "Low-stock alert threshold": ["catalogue.low_stock_threshold"],
  "“New” badge and New arrivals": ["catalogue.new_for_days"],
  "“Bestselling” order counts": ["catalogue.bestselling_days"],
  "Popular searches": ["catalogue.popular_search_days", "catalogue.popular_search_min_visitors"],
  "Return window": ["returns.return_window_days"],
  "Damage / wrong-item report window": ["returns.damage_report_hours"],
  "Change-of-mind reverse-pickup fee": ["returns.reverse_pickup_fee_paise"],
  "Store credit ends after": ["returns.store_credit_valid_days"],
  "QC weight tolerance": ["order_checks.qc_weight_tolerance_dg"],
  "Single-approver refund limit": ["returns.refund_single_approver_limit_paise"],
  "Packing video required above": ["returns.packing_video_above_paise"],
  "Shipment protection for parcels from": ["order_checks.shipment_protection_from_paise"],
  "High-value order review (hold) above": ["order_checks.high_value_review_paise"],
  "First-time COD review above": ["order_checks.first_cod_review_paise"],
  "Velocity hold: orders from same phone/address/IP in 24 h": ["order_checks.velocity_orders_24h"],
  "OTP: requests per phone number or email": [
    "login_codes.per_receiver_10_min",
    "login_codes.per_receiver_day",
  ],
  "OTP: requests per internet address": ["login_codes.per_ip_hour"],
  "OTP: validity / attempts": ["login_codes.code_valid_minutes", "login_codes.code_max_attempts"],
  "OTP: daily send cap, WhatsApp (all numbers)": ["login_codes.whatsapp_per_day"],
  "OTP: daily send cap, email (all addresses)": ["login_codes.email_per_day"],
  "Customer stays logged in": ["login_codes.stay_logged_in_days"],
  "Order details open after a tracking code": ["login_codes.order_details_minutes"],
  "Gift wrap + message card price": ["gift_wrap.gift_wrap_price_paise"],
  "Apology coupon for a late payment on a sold piece": ["payment.apology_coupon_paise"],
  "Seller on invoices": ["invoice.legal_name", "invoice.address", "invoice.gstin"],
  "Goodwill money lowers the GST": ["invoice.goodwill_reduces_gst"],
  "Monthly GST files to the accountant": ["invoice.send_monthly_files", "invoice.accountant_email"],
  "Announcement bar": ["storefront.announcement_bar"],
  "Switches (emergency)": [
    "switches.checkout_paused",
    "switches.online_payment_enabled",
    "switches.payment_methods_hidden",
    "switches.active_gateway",
  ],
}

const decisions = readFileSync(join(__dirname, "../../../../../docs/decisions.md"), "utf8")
const part3 = decisions.split("## Part 3")[1]?.split("## Part 4")[0] ?? ""
const listed = [...part3.matchAll(/^\| (?!Setting \||---)([^|]+?) \|/gm)].map((row) => row[1])

it("every value of docs/decisions.md Part 3 can be changed in admin, or has a reason why not", () => {
  expect(listed.length).toBeGreaterThan(40)
  expect([...listed].sort()).toEqual([...Object.keys(WHERE), ...Object.keys(NOT_A_SETTING)].sort())
  for (const path of Object.values(WHERE).flat()) {
    const [group, name] = path.split(".") as [SettingName, string]
    expect(Object.keys(SETTINGS[group].parse({})), path).toContain(name)
  }
})
