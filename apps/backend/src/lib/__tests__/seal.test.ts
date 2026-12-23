import { describe, expect, it } from "vitest"

import { seal, unseal } from "../seal"

const secret = "test-only-secret"
const content = { to: "+919812345610", params: { code: "482913" } }

describe("seal", () => {
  it("opens again with the same id and secret, and shows nothing in between", () => {
    const sealed = seal(content, "msg_1", secret)
    expect(unseal(sealed, "msg_1", secret)).toEqual(content)
    const raw = Buffer.from(sealed, "base64url").toString("latin1")
    expect(raw).not.toContain("482913")
    expect(raw).not.toContain("9812345610")
  })

  it("looks different every time", () => {
    expect(seal(content, "msg_1", secret)).not.toBe(seal(content, "msg_1", secret))
  })

  it("refuses another message's id, another secret, a changed and a short text", () => {
    const sealed = seal(content, "msg_1", secret)
    expect(() => unseal(sealed, "msg_2", secret)).toThrow()
    expect(() => unseal(sealed, "msg_1", "other")).toThrow()
    const bytes = Buffer.from(sealed, "base64url")
    bytes[bytes.length - 1]! ^= 1
    expect(() => unseal(bytes.toString("base64url"), "msg_1", secret)).toThrow()
    expect(() => unseal("abc", "msg_1", secret)).toThrow(/too short/)
  })
})
