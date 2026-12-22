import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { readPincodeList, titleCase } from "../read-list"

const HEADER = "circlename,officename,pincode,officetype,delivery,district,statename"
const read = (...lines: string[]) => readPincodeList(Buffer.from(lines.join("\r\n")))

describe("readPincodeList", () => {
  it("reads the columns by name, in any order and spelling", () => {
    const { offices } = read(
      "State Name,District,Delivery,Pincode,Office Name",
      "HARYANA,GURUGRAM,Non Delivery,122001,Test S.O",
    )
    expect(offices).toEqual([
      {
        pincode: "122001",
        office: "Test S.O",
        delivers: false,
        district: "Gurugram",
        state: "Haryana",
        state_gst_code: "06",
      },
    ])
  })

  it("leaves out rows without a pincode, district or state, and counts them", () => {
    const { offices, skipped } = read(
      HEADER,
      "X,Good,110001,PO,Delivery,NEW DELHI,DELHI",
      "X,Army,900001,PO,Delivery,NA,NA",
      "X,Short,11001,PO,Delivery,NEW DELHI,DELHI",
      "X,Cut off",
    )
    expect(offices.map((office) => office.office)).toEqual(["Good"])
    expect(skipped).toBe(3)
  })

  it("stops at a state without a GST code", () => {
    expect(() => read(HEADER, "X,A,110001,PO,Delivery,D,Atlantis")).toThrow(/Atlantis/)
  })

  it("stops at another file", () => {
    expect(() => read("name,price", "ring,100")).toThrow(/Columns missing: officename, pincode/)
    expect(() => read("")).toThrow(/Columns missing/)
    expect(() => read('a,"b')).toThrow(/not a readable CSV/)
  })

  it("reads files saved in Windows' own letters", () => {
    const bytes = Buffer.from(`${HEADER}\nX,Caf\xe9,110001,PO,Delivery,NEW DELHI,DELHI`, "latin1")
    expect(readPincodeList(bytes).offices[0]?.office).toBe("Café")
  })

  it("reads the sample", () => {
    const { offices, skipped } = readPincodeList(readFileSync("data/pincodes-sample.csv"))
    expect([offices.length, skipped]).toEqual([10, 0])
  })
})

it.each([
  ["SOUTH WEST", "South West"],
  ["NORTH 24 PARGANAS", "North 24 Parganas"],
  ["Y.S.R.", "Y.S.R."],
  ["LAHAUL AND SPITI", "Lahaul and Spiti"],
])("titleCase %s", (from, to) => expect(titleCase(from)).toBe(to))
