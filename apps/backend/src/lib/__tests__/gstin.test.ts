import { expect, it } from "vitest"

import { gstinCheckDigit, isGstin } from "../gstin"

it("AD-05: a GSTIN with a wrong letter, digit or state is noticed", () => {
  // The shop's own number, public on every invoice, and the example of the GST portal's own help pages
  expect(isGstin("07AHFPM2872A1ZM")).toBe(true)
  expect(isGstin("27AAPFU0939F1ZV")).toBe(true)
  for (const wrong of [
    "07AHFPM2872A1ZN",
    "07AHFPM2827A1ZM",
    "08AHFPM2872A1ZM",
    "07ahfpm2872a1zm",
    "07AHFPM2872A1Z",
    "",
  ]) {
    expect(isGstin(wrong), wrong).toBe(false)
  }
  // Right check digit, but there is no state 99
  expect(isGstin(`99AHFPM2872A1Z${gstinCheckDigit("99AHFPM2872A1Z")}`)).toBe(false)
})
