import { describe, expect, it } from "vitest"

import { oddInput } from "../odd-input"

const ask = (query: unknown = {}, body: unknown = undefined, path = "/store/products") =>
  oddInput({ path, query, body })

describe("odd input (rule 8)", () => {
  it("lets normal requests through", () => {
    expect(ask()).toBeNull()
    expect(ask({ limit: "20", offset: "0", q: "झुमका 💍", fields: "*variants,-id" })).toBeNull()
    expect(ask({}, { name: "Asha", list: [1, null, true, { a: "b" }], when: "x" })).toBeNull()
    expect(ask({}, null, "/store/products/%E0%A4%9D")).toBeNull()
    expect(ask({}, Buffer.from([0, 1, 2]))).toBeNull()
  })

  it.each([
    ["the address", {}, undefined, "/store/orders/%00"],
    ["a value", { q: "a\u0000b" }, undefined, undefined],
    ["a name", { "a\u0000": "1" }, undefined, undefined],
    ["the body", {}, { address: { lines: ["x", "a\u0000b"] } }, undefined],
    ["half a character", {}, { name: "a\ud83d" }, undefined],
    ["a name in the body", {}, { metadata: { "a\u0000": 1 } }, undefined],
  ])("refuses what the database can't keep: %s", (_where, query, body, path) => {
    expect(ask(query, body, path)).toBe("This contains a character that is not allowed.")
  })

  it("leaves the words of our own search to the search, and nothing else there", () => {
    // Express gives the address of a middleware with "/" at its end
    for (const path of ["/store/search", "/store/search/", "/store/search/suggest/"]) {
      expect(ask({ q: "\u0000kada" }, undefined, path)).toBeNull()
    }
    const refused = "This contains a character that is not allowed."
    expect(ask({ q: "kada", evil: "\u0000" }, undefined, "/store/search")).toBe(refused)
    expect(ask({}, { q: "\u0000kada" }, "/store/search")).toBe(refused)
  })

  it("refuses broken coding in the address", () => {
    expect(ask({}, undefined, "/store/products/%E0%A4%A")).toBe("This address is not valid.")
  })

  it("isn't stopped by a body that is nested very deeply", () => {
    const deep = JSON.parse("[".repeat(50_000) + "]".repeat(50_000)) as unknown
    expect(ask({}, deep)).toBeNull()
  })

  it("refuses pages below zero, and leaves the rest to the routes", () => {
    expect(ask({ offset: "-1" })).toBe("offset can't be below 0.")
    expect(ask({ limit: ["5", "-3"] })).toBe("limit can't be below 0.")
    expect(ask({ limit: "many" })).toBeNull()
  })

  it.each([
    "2026-12-26",
    "2026-12-26T10:00:00.000Z",
    "2026-12-26T10:00",
    "2026-12-26 10:00:00+05:30",
    "2028-02-29",
  ])("takes the date %s", (date) => {
    expect(ask({ created_at: { $gte: date, $lt: [date] } })).toBeNull()
  })

  it.each([
    "",
    "x",
    "0",
    "-1",
    "1e9",
    "2026-13-45",
    "2026-02-30",
    "0001-01-01",
    "true",
    "2026-12-26T99:00",
  ])("refuses the date %s", (date) => {
    expect(ask({ created_at: { $gt: date } })).toBe("created_at is not a date.")
    expect(ask({ updated_at: date })).toBe("updated_at is not a date.")
  })

  it("knows the filters that have no date", () => {
    expect(ask({ deleted_at: { $exists: "false" }, canceled_at: "null" })).toBeNull()
  })
})
