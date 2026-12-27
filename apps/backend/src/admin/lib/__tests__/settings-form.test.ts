import { describe, expect, it } from "vitest"

import { SETTINGS, type SettingName } from "../../../settings"
import { LOGIN_NUMBERS } from "../login-numbers"
import {
  GROUPS,
  describeChange,
  toSaving,
  toSavingTexts,
  toTexts,
  toValues,
  withLabels,
  type Group,
} from "../settings-form"

const group = (name: string): Group => GROUPS.find((g) => g.name === name) as Group
const standard = (name: SettingName) => SETTINGS[name].parse({}) as Record<string, unknown>

describe("shop settings page", () => {
  it.each(GROUPS.map((g) => [g.name, g] as const))(
    "sends %s back unchanged when nothing was typed",
    (name, g) => {
      const value = standard(name as SettingName)
      expect(toValues(g, value, toTexts(g, value))).toEqual(value)
    },
  )

  it("shows every value of every group", () => {
    // The switches, the login codes and the prepaid saving have their own controls
    const names = Object.keys(SETTINGS).filter((n) => n !== "switches" && n !== "login_codes")
    expect(GROUPS.map((g) => g.name).sort()).toEqual(names.sort())
    for (const g of GROUPS) {
      const shown = g.fields.map((f) => f.name)
      const all = Object.keys(standard(g.name as SettingName)).filter((n) => n !== "prepaid_saving")
      expect(shown.sort()).toEqual(all.sort())
    }
  })

  it("AD-05: reads Yes and No, and nothing else", () => {
    const g = group("invoice")
    const value = standard("invoice")
    const texts = toTexts(g, value)
    expect(texts.send_monthly_files).toBe("No")
    const typed = (send_monthly_files: string) =>
      toValues(g, value, { ...texts, send_monthly_files })
    expect(typed(" yes ")).toMatchObject({ send_monthly_files: true })
    expect(typed("NO")).toMatchObject({ send_monthly_files: false })
    expect(() => typed("maybe")).toThrow()
  })

  it("shows every number of the login codes on their own page", () => {
    const numbers = Object.keys(standard("login_codes")).filter((n) => n !== "whatsapp_login")
    expect(LOGIN_NUMBERS.map(([name]) => name).sort()).toEqual(numbers.sort())
  })

  it("reads amounts, weights and pincodes the way people type them", () => {
    const shipping = standard("shipping")
    const typed = {
      ...toTexts(group("shipping"), shipping),
      free_shipping_threshold_paise: "₹1,499.50",
      same_day_pincodes: "110043, 110043\n122001 - 122018\n",
    }
    expect(toValues(group("shipping"), shipping, typed)).toMatchObject({
      free_shipping_threshold_paise: 149_950,
      same_day_pincodes: ["110043", "122001-122018"],
    })
    const checks = standard("order_checks")
    const texts = toTexts(group("order_checks"), checks)
    expect(texts.qc_weight_tolerance_dg).toBe("0.5")
    expect(
      toValues(group("order_checks"), checks, { ...texts, qc_weight_tolerance_dg: "1" }),
    ).toMatchObject({ qc_weight_tolerance_dg: 10 })
  })

  it.each([
    ["shipping", "standard_shipping_fee_paise", ""],
    ["shipping", "standard_shipping_fee_paise", "79.555"],
    ["shipping", "standard_shipping_fee_paise", "free"],
    ["cod", "cod_max_refusals", "2.5"],
    ["cod", "cod_max_refusals", ""],
    ["order_checks", "qc_weight_tolerance_dg", "0.55"],
    ["tax", "shipping_gst_rate_bp", "3.123"],
    ["tax", "shipping_gst_rate_bp", ""],
  ] as const)("explains a wrong value in %s, %s: %j", (name, field, text) => {
    const value = standard(name)
    const typed = { ...toTexts(group(name), value), [field]: text }
    expect(() => toValues(group(name), value, typed)).toThrow(/please type/)
  })

  it("reads and shows holidays as days", () => {
    const shipping = standard("shipping")
    const texts = toTexts(group("shipping"), shipping)
    expect(texts.holidays).toBe("26 Jan\n15 Aug\n2 Oct")
    const typed = (holidays: string) => () =>
      toValues(group("shipping"), shipping, { ...texts, holidays }).holidays
    expect(typed("26 January\n29 oct 2027, 1 Nov 2027\n")()).toEqual([
      "01-26",
      "2027-10-29",
      "2027-11-01",
    ])
    expect(typed("")()).toEqual([])
    for (const wrong of ["Diwali", "2027-10-29", "26/01"]) expect(typed(wrong)).toThrow(/26 Jan/)
    expect(
      describeChange({ holidays: ["01-26"] }, { holidays: ["01-26", "2027-10-29"] })[0],
    ).toContain("26 Jan → 26 Jan, 29 Oct 2027")
  })

  it("reads a percentage with or without its sign", () => {
    const tax = standard("tax")
    const texts = toTexts(group("tax"), tax)
    expect(texts.shipping_gst_rate_bp).toBe("3")
    expect(
      toValues(group("tax"), tax, {
        ...texts,
        shipping_gst_rate_bp: "18 %",
        cod_fee_gst_rate_bp: "0.25",
      }),
    ).toMatchObject({ shipping_gst_rate_bp: 1800, cod_fee_gst_rate_bp: 25 })
  })

  it("reads both kinds of saving", () => {
    for (const saving of [
      { type: "flat", value_paise: 5_000 },
      { type: "percent", value_bp: 550, cap_paise: 10_000 },
    ] as const) {
      expect(toSaving(toSavingTexts(saving))).toEqual(saving)
    }
    expect(toSavingTexts({ type: "percent", value_bp: 550, cap_paise: 1 }).percent).toBe("5.50")
  })

  it("describes a change in one line per value", () => {
    const before = { ...standard("cod"), cod_blocked_pincodes: [] }
    const after = { ...before, cod_fee_paise: 5_900, cod_blocked_pincodes: ["110043"] }
    expect(describeChange(before, after)).toEqual([
      "COD fee (₹): ₹49 → ₹59",
      "Pincodes without COD: empty → 110043",
    ])
    expect(describeChange({ cod_enabled: true }, { cod_enabled: false })).toEqual([
      "Cash on delivery: on → off",
    ])
    expect(describeChange(null, { email_per_day: 5 })).toEqual(["email per day: 5"])
    expect(
      describeChange(
        { prepaid_saving: { type: "flat", value_paise: 5000 } },
        { prepaid_saving: { type: "percent", value_bp: 500, cap_paise: 10000 } },
      ),
    ).toEqual(["Saving for paying online: flat ₹50 → percent 5% ₹100"])
  })

  it("names a wrong value by its label", () => {
    expect(withLabels("value.cod_fee_paise: must be more; value.same_day_pincodes.3: wrong")).toBe(
      "COD fee (₹): must be more; Pincodes with same-day delivery: wrong",
    )
    expect(withLabels("Somebody else changed these settings.")).toBe(
      "Somebody else changed these settings.",
    )
  })
})
