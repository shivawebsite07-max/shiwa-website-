import { describe, expect, it } from "vitest"

import { bankSchema, maskAccount, upiSchema } from "../payout-account"

const bank = {
  way: "bank",
  name: "Asha Kumari",
  account_number: "0012-3456 7890",
  ifsc: " hdfc 0001234 ",
}
const upi = { way: "upi", name: "R. D'Souza", upi_id: " Asha.K@OkAxis " }

describe("where the money of a cash order goes", () => {
  it("tidies up what people type", () => {
    expect(bankSchema.parse(bank)).toEqual({
      way: "bank",
      name: "Asha Kumari",
      account_number: "001234567890",
      ifsc: "HDFC0001234",
    })
    expect(upiSchema.parse(upi)).toMatchObject({ name: "R. D'Souza", upi_id: "asha.k@okaxis" })
    expect(upiSchema.parse({ ...upi, name: "आशा कुमारी" }).name).toBe("आशा कुमारी")
  })

  it.each([
    { ...bank, account_number: "12345678" },
    { ...bank, account_number: "1234567890123456789" },
    { ...bank, ifsc: "HDFC1001234" },
    { ...bank, ifsc: "HDFC000123" },
    { ...bank, name: "12" },
    { ...bank, cvv: "123" },
  ])("refuses a wrong bank account %#", (typed) => {
    expect(bankSchema.safeParse(typed).success).toBe(false)
  })
  it.each(["asha", "asha@", "@okaxis", "asha@gmail.com", "a b@okaxis", "asha@@okaxis"])(
    "refuses the UPI ID %s",
    (upi_id) => {
      expect(upiSchema.safeParse({ ...upi, upi_id }).success).toBe(false)
    },
  )

  it("shows only a part", () => {
    expect(maskAccount(bankSchema.parse(bank))).toBe("HDFC ••••7890")
    expect(maskAccount(upiSchema.parse(upi))).toBe("as*****@okaxis")
    expect(maskAccount({ way: "upi", name: "Jo", upi_id: "jo@ybl" })).toBe("j*****@ybl")
  })
})
