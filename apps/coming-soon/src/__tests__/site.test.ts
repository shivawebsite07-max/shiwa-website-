import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  SiteConfigError,
  baseUrl,
  dummyFields,
  formatDate,
  parseSite,
  phoneDigits,
} from "../site.ts"
import { realSiteJson } from "./fixtures.ts"

const repoSite = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "content", "site.json"), "utf8"),
) as unknown

describe("parseSite", () => {
  it("reads the repository's content/site.json", () => {
    const site = parseSite(repoSite)
    expect(site.address).toEqual({
      text: "324, Ground Floor, Nawada Bazar, Najafgarh, New Delhi 110043",
      dummy: false,
    })
    expect(site.gstin).toEqual({ text: "07AHFPM2872A1ZM", dummy: false })
    // Still waiting on the owner: the domain and the support and grievance email addresses
    expect(site.siteUrl.dummy).toBe(true)
    expect(site.emailSupport.dummy).toBe(true)
    expect(site.grievanceEmail.dummy).toBe(true)
  })

  it("strips [DUMMY] and remembers the flag", () => {
    const site = parseSite({ ...realSiteJson(), phone: "[DUMMY]  +91 00000 00000" })
    expect(site.phone).toEqual({ text: "+91 00000 00000", dummy: true })
  })

  it("lists the fields that are still dummies", () => {
    expect(dummyFields(parseSite(realSiteJson()))).toEqual([])
    const site = parseSite({
      ...realSiteJson(),
      gstin: "[DUMMY] 07AAAAA0000A1Z0",
      grievanceOfficer: { ...realSiteJson().grievanceOfficer, name: "[DUMMY] X" },
    })
    expect(dummyFields(site)).toEqual(["gstin", "grievanceName"])
  })

  it.each([
    [{ phone: "" }, /"phone" must be a non-empty/],
    [{ phone: 42 }, /"phone" must be a non-empty/],
    [{ phone: "[DUMMY]" }, /no sample value/],
    [{ grievanceOfficer: null }, /"grievanceOfficer" must be an object/],
    [{ policiesLastUpdated: "21 Dec 2026" }, /policiesLastUpdated/],
    [{ siteUrl: "http://insecure.example" }, /"siteUrl" must be a full https/],
    [{ mapLink: "[DUMMY] maps" }, /"mapLink" must be a full https/],
    [{ gstin: "123" }, /15-character GSTIN/],
  ])("refuses bad input %j", (change, message) => {
    expect(() => parseSite({ ...realSiteJson(), ...change })).toThrow(message)
  })

  it("refuses a file that is not an object", () => {
    expect(() => parseSite([])).toThrow(SiteConfigError)
  })
})

describe("helpers", () => {
  it("formats dates as 23 Dec 2026", () => {
    expect(formatDate("2026-12-23")).toBe("23 Dec 2026")
    expect(formatDate("2027-01-05")).toBe("5 Jan 2027")
    expect(() => formatDate("2026-13-01")).toThrow(SiteConfigError)
    expect(() => formatDate("yesterday")).toThrow(SiteConfigError)
  })
  it("keeps only digits of a phone number", () => {
    expect(phoneDigits("+91 98765-43210")).toBe("919876543210")
  })
  it("drops trailing slashes from the site address", () => {
    expect(baseUrl(parseSite({ ...realSiteJson(), siteUrl: "https://a.example//" }))).toBe(
      "https://a.example",
    )
  })
})
