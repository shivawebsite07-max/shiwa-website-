import { describe, expect, it } from "vitest"

import { seal, unseal } from "../../lib/seal"
import { addressHash } from "../signals"
import { maskPan, panSchema, taxIdentitySchema } from "../tax-identity"

describe("PAN", () => {
  it.each([
    ["ABCDE1234F", "ABCDE1234F"],
    [" abcde 1234 f ", "ABCDE1234F"],
    ["ABCDE-1234-F", "ABCDE1234F"],
  ])("reads %j", (typed, pan) => expect(panSchema.parse(typed)).toBe(pan))

  it.each(["", "ABCDE1234", "ABCD12345F", "ABCDE12345", "1BCDE1234F", "ABCDE1234FF", "ÄBCDE1234F"])(
    "refuses %j",
    (typed) => expect(panSchema.safeParse(typed).success).toBe(false),
  )

  it("shows three letters at most", () => expect(maskPan("ABCDE1234F")).toBe("AB*******F"))

  it("needs a clear statement when there is none, and nothing else", () => {
    const ok = (value: object) => taxIdentitySchema.safeParse(value).success
    expect(ok({ kind: "form97", no_pan: true })).toBe(true)
    expect(ok({ kind: "form97", no_pan: false })).toBe(false)
    expect(ok({ kind: "form97", no_pan: true, pan: "ABCDE1234F" })).toBe(false)
    expect(ok({ kind: "pan" })).toBe(false)
  })

  it("is sealed with a key of its own", () => {
    const sealed = seal("ABCDE1234F", "cart_1", "secret", "tax-identity")
    expect(unseal(sealed, "cart_1", "secret", "tax-identity")).toBe("ABCDE1234F")
    expect(() => unseal(sealed, "cart_1", "secret")).toThrow()
    expect(() => unseal(sealed, "cart_2", "secret", "tax-identity")).toThrow()
  })
})

describe("addressHash", () => {
  it("sees the same address however it is typed", () => {
    process.env.COOKIE_SECRET ??= "test-only"
    const one = addressHash("H-12", "Main Road, Najafgarh", "110043")
    expect(addressHash("h 12", "MAIN ROAD Najafgarh ", "110043")).toBe(one)
    expect(addressHash("H-13", "Main Road, Najafgarh", "110043")).not.toBe(one)
    expect(one).toMatch(/^[0-9a-f]{64}$/)
  })
})
