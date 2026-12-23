import { describe, expect, it } from "vitest"

import { ADDRESS_LIMITS, addressProblems, addressSchema, pincodeSchema } from "../address"

const good = {
  first_name: "Asha",
  phone: "98123 45610",
  postal_code: "110043",
  address_1: "12-B",
  address_2: "Test Colony",
}
const problems = (changes: object) => {
  const result = addressSchema.safeParse({ ...good, ...changes })
  return result.success ? {} : addressProblems(result.error)
}

describe("addressSchema", () => {
  it("reads an address the way people type it", () => {
    const typed = {
      ...good,
      first_name: "  आशा \n देवी ",
      postal_code: "110 043",
      address_2: "Test\tColony\u2028Gali  4",
      metadata: { landmark: " near the   temple " },
    }
    expect(addressSchema.parse(typed)).toEqual({
      first_name: "आशा देवी",
      last_name: "",
      phone: "+919812345610",
      postal_code: "110043",
      address_1: "12-B",
      address_2: "Test Colony Gali 4",
      city: "",
      metadata: { landmark: "near the temple" },
    })
  })

  it("takes a saved address back as it came", () => {
    const saved = {
      last_name: null,
      city: null,
      metadata: { landmark: "", state_gst_code: "07" },
      province: "Delhi",
      country_code: "IN",
    }
    expect(problems(saved)).toEqual({})
    expect(problems({ metadata: null, country_code: null })).toEqual({})
  })

  it("says in plain words what is missing, one sentence per field", () => {
    const result = addressSchema.safeParse({})
    expect(addressProblems(result.error!)).toEqual({
      first_name: "Please enter your name.",
      phone: "Please enter a 10-digit Indian mobile number, for example 98123 45610.",
      postal_code: "Please enter a 6-digit pincode, for example 110043.",
      address_1: "Please enter your house or flat number.",
      address_2: "Please enter your area or street.",
    })
  })

  it.each([
    ["first_name", "   ", "Please enter your name."],
    ["first_name", "123", "Please enter your name."],
    ["phone", "12345", /10-digit Indian mobile/],
    ["phone", "+1 981 234 5610", /10-digit Indian mobile/],
    ["address_1", " ", /house or flat/],
    ["address_2", "", /area or street/],
    ["country_code", "us", "We deliver only within India."],
    ["address_2", 5, /area or street/],
  ])("refuses %s %j", (field, value, message) => {
    expect(problems({ [field]: value })).toEqual({
      [field]: typeof message === "string" ? message : expect.stringMatching(message),
    })
  })

  it("keeps to the longest lengths", () => {
    for (const [field, max] of Object.entries(ADDRESS_LIMITS)) {
      const of = (length: number) => {
        const text = "a".repeat(length)
        return field === "landmark" ? { metadata: { landmark: text } } : { [field]: text }
      }
      expect(problems(of(max))).toEqual({})
      expect(problems(of(max + 1))).toEqual({ [field]: expect.stringContaining(`${max} letters`) })
    }
  })

  it("refuses fields it doesn't know (rule 8)", () => {
    expect(problems({ customer_id: "cus_1" })).toEqual({ address: expect.any(String) })
    expect(problems({ metadata: { note: "x" } })).toEqual({ metadata: expect.any(String) })
  })
})

it.each(["012345", "11004", "1100431", "11004a", "", null, "११००४३"])(
  "%j is not a pincode",
  (typed) => expect(pincodeSchema.safeParse(typed).success).toBe(false),
)
