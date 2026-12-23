import { describe, expect, it } from "vitest"

import { gstFromInclusive } from "../../lib/money"
import { gstBreakdown, writtenState, type GstLineInput } from "../gst"

const line = (gross_paise: number, change: Partial<GstLineInput> = {}): GstLineInput => ({
  id: `line_${gross_paise}`,
  kind: "product",
  hsn_sac: "7117",
  gst_rate_bp: 300,
  gross_paise,
  discount_paise: 0,
  ...change,
})

describe("GST of an order (Task 5.2)", () => {
  it("T15: CGST and SGST inside Delhi, IGST to Maharashtra, with the same tax and price", () => {
    const delhi = gstBreakdown([line(100_000)], "07")
    expect(delhi).toMatchObject({
      seller_state_code: "07",
      place_of_supply: "07",
      supply: "intra_state",
    })
    // ₹1,000 with 3% inside: 2,912.62 paise, so ₹29.13. The odd paisa goes to CGST.
    expect(delhi.lines[0]).toEqual({
      ...line(100_000),
      total_paise: 100_000,
      taxable_paise: 97_087,
      tax_paise: 2_913,
      cgst_paise: 1_457,
      sgst_paise: 1_456,
      igst_paise: 0,
    })
    const maharashtra = gstBreakdown([line(100_000)], "27")
    expect(maharashtra.supply).toBe("inter_state")
    expect(maharashtra.lines[0]).toMatchObject({
      taxable_paise: 97_087,
      tax_paise: 2_913,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 2_913,
    })
  })

  it("knows the tax but not its kind while there is no address", () => {
    const { supply, place_of_supply, totals } = gstBreakdown([line(100_000)], null)
    expect([supply, place_of_supply]).toEqual([null, null])
    expect(totals).toMatchObject({
      tax_paise: 2_913,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 0,
    })
  })

  it("taxes what is really paid: the discount comes off first", () => {
    const { lines } = gstBreakdown([line(100_000, { discount_paise: 10_000 })], "27")
    expect(lines[0]).toMatchObject({
      gross_paise: 100_000,
      discount_paise: 10_000,
      total_paise: 90_000,
      taxable_paise: 87_379,
      tax_paise: 2_621,
    })
    // Nothing paid, nothing taxed
    expect(gstBreakdown([line(500, { discount_paise: 500 })], "07").totals).toMatchObject({
      total_paise: 0,
      tax_paise: 0,
    })
  })

  it("handles a mixed cart: other rates, shipping, COD fee and gift wrap", () => {
    const { lines, totals } = gstBreakdown(
      [
        line(150_000),
        line(100_000, { id: "other", hsn_sac: "4202", gst_rate_bp: 1800 }),
        line(7_900, { id: "shipping", kind: "shipping" }),
        line(4_900, { id: "cod", kind: "cod_fee" }),
        line(5_000, { id: "wrap", kind: "gift_wrap", gst_rate_bp: 0 }),
      ],
      "07",
    )
    expect(lines.map((l) => [l.tax_paise, l.cgst_paise, l.sgst_paise])).toEqual([
      [4_369, 2_185, 2_184],
      [15_254, 7_627, 7_627],
      [230, 115, 115],
      [143, 72, 71],
      [0, 0, 0],
    ])
    expect(totals).toEqual({
      gross_paise: 267_800,
      discount_paise: 0,
      total_paise: 267_800,
      taxable_paise: 247_804,
      tax_paise: 19_996,
      cgst_paise: 9_999,
      sgst_paise: 9_997,
      igst_paise: 0,
    })
  })

  it("always adds up to the paisa, over thousands of lines and in every state", () => {
    const rates = [0, 25, 150, 300, 500, 1200, 1800, 2800]
    const many = Array.from({ length: 4_000 }, (_, i) =>
      line((i * 7_919) % 300_007, {
        id: String(i),
        gst_rate_bp: rates[i % rates.length] as number,
        discount_paise: Math.min((i * 7_919) % 300_007, (i * 31) % 9_973),
      }),
    )
    for (const state of ["07", "27", null]) {
      const { lines, totals } = gstBreakdown(many, state)
      let tax = 0
      for (const l of lines) {
        tax += l.tax_paise
        expect(l.tax_paise).toBe(gstFromInclusive(l.total_paise, l.gst_rate_bp / 100))
        expect(l.taxable_paise + l.tax_paise).toBe(l.gross_paise - l.discount_paise)
        if (state) expect(l.cgst_paise + l.sgst_paise + l.igst_paise).toBe(l.tax_paise)
        expect([0, 1]).toContain(l.cgst_paise - l.sgst_paise)
      }
      expect(totals.tax_paise).toBe(tax)
      expect(totals.taxable_paise + totals.tax_paise).toBe(totals.total_paise)
    }
  })

  it.each([
    ["more discount than price", line(100, { discount_paise: 101 })],
    ["a negative discount", line(100, { discount_paise: -1 })],
    ["a negative price", line(-100)],
    ["a part of a paisa", line(10.5)],
    ["a rate above 100%", line(100, { gst_rate_bp: 10_001 })],
  ])("refuses %s", (_, wrong) => {
    expect(() => gstBreakdown([wrong], "07")).toThrow()
  })

  it.each(["7", "00", "25", "Delhi", ""])("refuses the unknown state code %j", (code) => {
    expect(() => gstBreakdown([], code)).toThrow(/Unknown GST state code/)
  })
})

describe("the state written in an address", () => {
  it("prefers the code our server saved, then the state's name", () => {
    expect(writtenState({ metadata: { state_gst_code: "27" }, province: "Delhi" })).toBe("27")
    expect(writtenState({ metadata: { state_gst_code: "99" }, province: "Delhi" })).toBe("07")
    expect(writtenState({ metadata: null, province: "maharashtra" })).toBe("27")
    expect(writtenState({ province: "Atlantis" })).toBeNull()
    expect(writtenState({})).toBeNull()
  })
})
