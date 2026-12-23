import { expect, it } from "vitest"

import { GST_STATES, findState } from "../gst-states"

it("has 36 states and territories, each with its own two-digit code", () => {
  expect(GST_STATES).toHaveLength(36)
  expect(new Set(GST_STATES.map((state) => state.code)).size).toBe(36)
  for (const { code } of GST_STATES) expect(code).toMatch(/^\d{2}$/)
})

it.each([
  ["DELHI", "07", "Delhi"],
  ["Jammu & Kashmir", "01", "Jammu and Kashmir"],
  [
    "THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "26",
    "Dadra and Nagar Haveli and Daman and Diu",
  ],
  ["Daman & Diu", "26", "Dadra and Nagar Haveli and Daman and Diu"],
  ["PONDICHERRY", "34", "Puducherry"],
  ["Orissa", "21", "Odisha"],
])("%s has code %s", (typed, code, name) => expect(findState(typed)).toEqual({ code, name }))

it("doesn't guess", () => {
  expect(findState("Punjabi")).toBeNull()
  expect(findState("")).toBeNull()
})
