import { describe, expect, it } from "vitest"
import { DEFAULT_BACKEND_URL, resolveBackendUrl } from "../backend-url"

describe("resolveBackendUrl", () => {
  const both = {
    NEXT_PUBLIC_MEDUSA_BACKEND_URL: "http://localhost:9000",
    MEDUSA_BACKEND_INTERNAL_URL: "http://medusa:9000",
  }

  it("server code uses the internal address when it is set (inside Docker)", () => {
    expect(resolveBackendUrl(both, true)).toBe("http://medusa:9000")
  })
  it("the browser always uses the public address", () => {
    expect(resolveBackendUrl(both, false)).toBe("http://localhost:9000")
  })
  it("server code falls back to the public address when there is no internal one", () => {
    expect(
      resolveBackendUrl({ NEXT_PUBLIC_MEDUSA_BACKEND_URL: "https://api.example.com" }, true),
    ).toBe("https://api.example.com")
    expect(
      resolveBackendUrl(
        {
          NEXT_PUBLIC_MEDUSA_BACKEND_URL: "https://api.example.com",
          MEDUSA_BACKEND_INTERNAL_URL: " ",
        },
        true,
      ),
    ).toBe("https://api.example.com")
  })
  it("uses the standard local address when nothing is set", () => {
    expect(resolveBackendUrl({}, true)).toBe(DEFAULT_BACKEND_URL)
    expect(resolveBackendUrl({ NEXT_PUBLIC_MEDUSA_BACKEND_URL: "" }, false)).toBe(
      DEFAULT_BACKEND_URL,
    )
  })
})
