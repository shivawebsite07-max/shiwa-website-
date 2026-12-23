import { describe, expect, it } from "vitest"

import { SETTINGS } from "../../settings"
import { deliveryFee, deliveryOptions, freeShipping, type Parcel } from "../options"
import { StaticProvider } from "../serviceability"

const rules = {
  ...SETTINGS.shipping.parse({}),
  same_day_pincodes: ["110043", "122001-122018"],
  undeliverable_pincodes: ["744101-744999"],
}
const parcel = (change: Partial<Parcel> = {}): Parcel => ({
  subtotal_paise: 50_000,
  ready: true,
  lead_days: 0,
  ...change,
})
/** Indian time */
const at = (day: string, clock = "10:00") => new Date(`${day}T${clock}:00+05:30`)

async function options(
  pincode: string | null,
  change: Partial<Parcel> = {},
  now = at("2026-12-23"),
) {
  const courier = await new StaticProvider(rules).check(pincode ?? "")
  return deliveryOptions(parcel(change), pincode, courier, rules, now)
}

describe("delivery fee and free shipping (CO-05, CT-06)", () => {
  it.each([
    [0, 7_900, 99_900],
    [76_900, 7_900, 23_000], // "Add ₹230 more"
    [99_899, 7_900, 1],
    [99_900, 0, 0], // exactly ₹999 is free
    [500_000, 0, 0],
  ])("%d paise: fee %d, %d missing", (subtotal, fee, remaining) => {
    expect(deliveryFee("standard", subtotal, rules)).toBe(fee)
    expect(freeShipping(subtotal, rules)).toEqual({
      threshold_paise: 99_900,
      remaining_paise: remaining,
      unlocked: remaining === 0,
    })
    expect(deliveryFee("same_day", subtotal, rules)).toBe(14_900)
  })

  it("a free-delivery coupon is for standard delivery only", () => {
    expect(deliveryFee("standard", 50_000, rules, true)).toBe(0)
    expect(deliveryFee("same_day", 50_000, rules, true)).toBe(14_900)
    expect(freeShipping(50_000, rules, true)).toMatchObject({ remaining_paise: 0, unlocked: true })
  })
})

describe("standard delivery", () => {
  it("promises the later end of 3 to 7 working days", async () => {
    expect(await options("400001")).toEqual([
      {
        code: "standard",
        label: "Standard delivery",
        fee_paise: 7_900,
        earliest: "2026-12-26",
        latest: "2026-12-31",
        text: "Delivery by Thu, 31 Dec",
      },
    ])
  })

  it("adds the days a made-to-order piece needs", async () => {
    const [standard] = await options("400001", { ready: false, lead_days: 10 })
    // 10 working days: 4 Jan. Then 7 more.
    expect(standard?.latest).toBe("2027-01-12")
  })

  it("isn't offered where no courier goes, and is shown as an estimate without a pincode", async () => {
    expect(await options("744101")).toEqual([])
    expect((await options(null)).map((o) => o.code)).toEqual(["standard"])
  })
})

describe("same-day delivery (decision 15)", () => {
  const sameDay = async (now: Date, change: Partial<Parcel> = {}, pincode = "110043") =>
    (await options(pincode, change, now)).find((o) => o.code === "same_day")

  it.each([
    ["2026-12-23", "00:00", "Same-day delivery", "Delivery by Wed, 23 Dec"],
    ["2026-12-23", "12:59", "Same-day delivery", "Delivery by Wed, 23 Dec"],
    ["2026-12-23", "13:00", "Next-day delivery", "Delivery by Thu, 24 Dec"],
    ["2026-12-23", "23:59", "Next-day delivery", "Delivery by Thu, 24 Dec"],
    ["2026-12-26", "15:00", "Next working day delivery", "Delivery by Mon, 28 Dec"], // Saturday
    ["2026-12-27", "09:00", "Next-day delivery", "Delivery by Mon, 28 Dec"], // Sunday
    ["2027-01-26", "09:00", "Next-day delivery", "Delivery by Wed, 27 Jan"], // Republic Day
  ])("ordered on %s at %s: %s", async (day, clock, label, text) => {
    expect(await sameDay(at(day, clock))).toMatchObject({ label, text, fee_paise: 14_900 })
  })

  it("is only for listed pincodes and pieces on the shelf", async () => {
    const now = at("2026-12-23")
    expect(await sameDay(now, {}, "122010")).toBeDefined()
    expect(await sameDay(now, {}, "400001")).toBeUndefined()
    expect(await sameDay(now, { ready: false, lead_days: 5 })).toBeUndefined()
    expect(await sameDay(now, { ready: false })).toBeUndefined()
  })
})
