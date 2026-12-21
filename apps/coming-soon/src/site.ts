/**
 * Shop details from content/site.json (Task 2A.2). Values starting with "[DUMMY]" are placeholders: they show in
 * preview builds, marked as samples, and stop a live build, so a fake GSTIN never reaches a KYC reviewer.
 */

export const DUMMY_PREFIX = "[DUMMY]"

/** A text value with its dummy flag already worked out. */
export type Field = { text: string; dummy: boolean }

export type Site = {
  tradingName: Field
  tagline: Field
  siteUrl: Field
  legalName: Field
  entityType: Field
  gstin: Field
  address: Field
  phone: Field
  whatsapp: Field
  emailSupport: Field
  hours: Field
  storeHours: Field
  mapLink: Field
  instagram: Field
  youtube: Field
  consumerCareName: Field
  grievanceName: Field
  grievanceDesignation: Field
  grievanceEmail: Field
  grievancePhone: Field
  /** ISO date (YYYY-MM-DD) used for "Last updated" when a page has no date of its own */
  policiesLastUpdated: string
}

export class SiteConfigError extends Error {
  override name = "SiteConfigError"
}

function field(raw: unknown, path: string): Field {
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new SiteConfigError(`content/site.json: "${path}" must be a non-empty text value.`)
  }
  const value = raw.trim()
  if (value.startsWith(DUMMY_PREFIX)) {
    const text = value.slice(DUMMY_PREFIX.length).trim()
    if (!text)
      throw new SiteConfigError(`content/site.json: "${path}" has [DUMMY] but no sample value.`)
    return { text, dummy: true }
  }
  return { text: value, dummy: false }
}

function record(raw: unknown, path: string): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new SiteConfigError(`content/site.json: "${path}" must be an object.`)
  }
  return raw as Record<string, unknown>
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Checks content/site.json and turns it into a Site. Throws SiteConfigError with the field name on bad input. */
export function parseSite(raw: unknown): Site {
  const root = record(raw, "(file)")
  const officer = record(root.grievanceOfficer, "grievanceOfficer")
  const date = root.policiesLastUpdated
  if (typeof date !== "string" || !ISO_DATE.test(date) || Number.isNaN(Date.parse(date))) {
    throw new SiteConfigError(
      `content/site.json: "policiesLastUpdated" must be a date like 2026-12-21.`,
    )
  }
  const site: Site = {
    tradingName: field(root.tradingName, "tradingName"),
    tagline: field(root.tagline, "tagline"),
    siteUrl: field(root.siteUrl, "siteUrl"),
    legalName: field(root.legalName, "legalName"),
    entityType: field(root.entityType, "entityType"),
    gstin: field(root.gstin, "gstin"),
    address: field(root.address, "address"),
    phone: field(root.phone, "phone"),
    whatsapp: field(root.whatsapp, "whatsapp"),
    emailSupport: field(root.emailSupport, "emailSupport"),
    hours: field(root.hours, "hours"),
    storeHours: field(root.storeHours, "storeHours"),
    mapLink: field(root.mapLink, "mapLink"),
    instagram: field(root.instagram, "instagram"),
    youtube: field(root.youtube, "youtube"),
    consumerCareName: field(root.consumerCareName, "consumerCareName"),
    grievanceName: field(officer.name, "grievanceOfficer.name"),
    grievanceDesignation: field(officer.designation, "grievanceOfficer.designation"),
    grievanceEmail: field(officer.email, "grievanceOfficer.email"),
    grievancePhone: field(officer.phone, "grievanceOfficer.phone"),
    policiesLastUpdated: date,
  }
  for (const key of ["siteUrl", "mapLink", "instagram", "youtube"] as const) {
    if (!/^https:\/\/[^\s]+$/.test(site[key].text)) {
      throw new SiteConfigError(`content/site.json: "${key}" must be a full https:// address.`)
    }
  }
  if (!site.gstin.dummy && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(site.gstin.text)) {
    throw new SiteConfigError(`content/site.json: "gstin" must be a 15-character GSTIN.`)
  }
  return site
}

/** Names of the fields that still hold [DUMMY] values. */
export function dummyFields(site: Site): string[] {
  return Object.entries(site)
    .filter(([, value]) => typeof value === "object" && (value as Field).dummy)
    .map(([key]) => key)
}

/** The site address without a trailing slash, e.g. https://shivajewel.pages.dev */
export function baseUrl(site: Site): string {
  return site.siteUrl.text.replace(/\/+$/, "")
}

/** Digits only, for tel: and wa.me links (Indian numbers keep their 91 country code). */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "")
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "2026-12-21" → "21 Dec 2026" (CLAUDE.md rule 12). A calendar date, so no time zone is involved. */
export function formatDate(iso: string): string {
  const match = ISO_DATE.exec(iso) ? iso.split("-").map(Number) : null
  const [year, month, day] = match ?? []
  if (!year || !month || !day || month > 12 || day > 31) {
    throw new SiteConfigError(`Not a date: "${iso}"`)
  }
  return `${day} ${MONTHS[month - 1]} ${year}`
}
