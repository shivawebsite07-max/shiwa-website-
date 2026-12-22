import { describe, expect, it } from "vitest"

import { maskPhone } from "../phone"

describe("maskPhone", () => {
  it.each([
    ["+919812345610", "98******10"],
    ["9812345610", "98******10"],
    ["+91 98123 45610", "98******10"],
    ["12345", "***"],
    ["", "***"],
  ])("%s → %s", (phone, masked) => {
    expect(maskPhone(phone)).toBe(masked)
  })
})
