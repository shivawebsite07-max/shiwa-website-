import { describe, expect, it } from "vitest"

import { LEGAL_CASH_LIMIT_PAISE, PAN_ABOVE_PAISE, SETTINGS, type SettingName } from ".."
import { coversPincode } from "../pincode-list"

const accepts = (name: SettingName, change: object): boolean =>
  SETTINGS[name].safeParse(change).success

describe("settings (Task 5.1, AD-13, AD-22)", () => {
  it("has the defaults of docs/decisions.md Part 3", () => {
    expect(SETTINGS.shipping.parse({})).toEqual({
      free_shipping_threshold_paise: 99_900,
      standard_shipping_fee_paise: 7_900,
      same_day_fee_paise: 14_900,
      same_day_cutoff_ist: "13:00",
      same_day_pincodes: [],
      // 24–48 hours to dispatch, 3–7 days in all (PRD §21, CO-05)
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      transit_days_min: 2,
      transit_days_max: 5,
      undeliverable_pincodes: [],
      holidays: ["01-26", "08-15", "10-02"],
    })
    expect(SETTINGS.cod.parse({})).toEqual({
      cod_max_order_paise: 500_000,
      cod_fee_paise: 4_900,
      cod_blocked_pincodes: [],
      cod_max_refusals: 2,
      cod_confirm_call_after_hours: 12,
      cod_auto_cancel_hours: 24,
      cod_remittance_days: 10,
    })
    expect(SETTINGS.payment.parse({})).toEqual({
      prepaid_saving: { type: "flat", value_paise: 5_000 },
      reservation_minutes: 15,
      pay_now_reminder_minutes: 15,
      unpaid_order_close_minutes: 60,
      apology_coupon_paise: 10_000,
    })
    expect(SETTINGS.returns.parse({})).toEqual({
      return_window_days: 7,
      damage_report_hours: 48,
      reverse_pickup_fee_paise: 9_900,
      store_credit_valid_days: 0,
      refund_single_approver_limit_paise: 250_000,
      packing_video_above_paise: 200_000,
    })
    expect(SETTINGS.order_checks.parse({})).toEqual({
      high_value_review_paise: 1_000_000,
      first_cod_review_paise: 300_000,
      velocity_orders_24h: 3,
      shipment_protection_from_paise: 250_000,
      eway_bill_threshold_paise: 5_000_000,
      qc_weight_tolerance_dg: 5,
    })
    expect(SETTINGS.switches.parse({})).toMatchObject({
      checkout_paused: false,
      online_payment_enabled: true,
      cod_enabled: true,
      payment_methods_hidden: [],
      active_gateway: "razorpay",
    })
    expect(SETTINGS.catalogue.parse({})).toMatchObject({
      bestseller_buffer_default: 1,
      low_stock_threshold: 2,
    })
    // Q4: the same as the jewellery until the CA answers
    expect(SETTINGS.tax.parse({})).toEqual({
      shipping_gst_rate_bp: 300,
      shipping_hsn_sac: "7117",
      cod_fee_gst_rate_bp: 300,
      cod_fee_hsn_sac: "7117",
      gift_wrap_gst_rate_bp: 300,
      gift_wrap_hsn_sac: "7117",
    })
    expect(PAN_ABOVE_PAISE).toBe(20_000_000)
  })

  it("never lets COD reach ₹2 lakh", () => {
    expect(accepts("cod", { cod_max_order_paise: LEGAL_CASH_LIMIT_PAISE - 1 })).toBe(true)
    expect(accepts("cod", { cod_max_order_paise: LEGAL_CASH_LIMIT_PAISE })).toBe(false)
  })

  it("lets the e-way bill reminder come earlier than the law asks, never later", () => {
    expect(accepts("order_checks", { eway_bill_threshold_paise: 4_000_000 })).toBe(true)
    expect(accepts("order_checks", { eway_bill_threshold_paise: 5_000_001 })).toBe(false)
  })

  it.each<[SettingName, object]>([
    ["shipping", { standard_shipping_fee_paise: 79.5 }],
    ["shipping", { standard_shipping_fee_paise: -1 }],
    ["shipping", { standard_shipping_fee_paise: "7900" }],
    ["shipping", { unknown: 1 }],
    ["shipping", { holidays: ["2027-02-29"] }],
    ["shipping", { holidays: ["13-01"] }],
    ["shipping", { holidays: ["26 Jan"] }],
    ["shipping", { same_day_cutoff_ist: "24:00" }],
    ["shipping", { same_day_cutoff_ist: "1 pm" }],
    ["shipping", { same_day_pincodes: ["11001"] }],
    ["shipping", { same_day_pincodes: ["010001"] }],
    ["shipping", { same_day_pincodes: ["122018-122001"] }],
    ["switches", { active_gateway: "cashfree" }],
    ["switches", { payment_methods_hidden: ["cash"] }],
    ["switches", { checkout_paused_message: "  " }],
    ["payment", { prepaid_saving: { type: "percent", value_bp: 500 } }],
    ["payment", { prepaid_saving: { type: "percent", value_bp: 5001, cap_paise: 100 } }],
    ["payment", { prepaid_saving: { type: "flat", value_paise: 5000, cap_paise: 1 } }],
    ["payment", { apology_coupon_paise: 99 }],
    ["payment", { apology_coupon_paise: -1 }],
    ["tax", { shipping_gst_rate_bp: 3.5 }],
    ["tax", { shipping_gst_rate_bp: 4001 }],
    ["tax", { shipping_hsn_sac: "71178" }],
    ["storefront", { announcement_bar: "x".repeat(121) }],
  ])("refuses a wrong value in %s: %j", (name, change) => {
    expect(accepts(name, change)).toBe(false)
  })

  it("accepts no apology coupon at all", () => {
    expect(accepts("payment", { apology_coupon_paise: 0 })).toBe(true)
  })

  it("accepts holidays for one day and for every year", () => {
    expect(accepts("shipping", { holidays: ["2027-10-29", "02-29"] })).toBe(true)
  })

  it("accepts a saving in percent with its highest amount", () => {
    const prepaid_saving = { type: "percent" as const, value_bp: 500, cap_paise: 10_000 }
    expect(SETTINGS.payment.parse({ prepaid_saving }).prepaid_saving).toEqual(prepaid_saving)
  })
})

describe("pincode lists", () => {
  const list = ["110043", "122001-122018"]
  it.each([
    ["110043", true],
    ["110044", false],
    ["122000", false],
    ["122001", true],
    ["122010", true],
    ["122018", true],
    ["122019", false],
    ["12201", false],
    ["", false],
  ])("%s is covered: %s", (pincode, covered) => {
    expect(coversPincode(list, pincode)).toBe(covered)
  })
})
