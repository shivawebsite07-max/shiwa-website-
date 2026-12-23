/**
 * Reads India Post's "All India Pincode Directory" (CSV from data.gov.in; docs/pincode-list.md). Its columns are:
 * circlename, regionname, divisionname, officename, pincode, officetype, delivery, district, statename, latitude,
 * longitude. We keep five of them.
 */
import { parse } from "csv-parse/sync"

import { PINCODE_PATTERN } from "../lib/address"
import { findState } from "../lib/gst-states"

export class PincodeListError extends Error {}

export type Office = {
  pincode: string
  office: string
  delivers: boolean
  district: string
  state: string
  state_gst_code: string
}

const COLUMNS = ["officename", "pincode", "delivery", "district", "statename"] as const
type Column = (typeof COLUMNS)[number]
const NOTHING = new Set(["", "na", "n/a", "null", "-"])

/** "SOUTH WEST" → "South West", "NORTH 24 PARGANAS" → "North 24 Parganas" */
export const titleCase = (text: string): string =>
  text
    .toLowerCase()
    .replace(/(^|[\s.(/-])(\p{L})/gu, (_, before: string, letter: string) => {
      return before + letter.toUpperCase()
    })
    .replace(/ And /g, " and ")

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1252").decode(bytes)
  }
}

/**
 * Rows without a usable pincode, district or state are left out and counted (army post offices have none). A state
 * name we don't know stops everything: it needs its GST code first.
 */
export function readPincodeList(bytes: Uint8Array): { offices: Office[]; skipped: number } {
  let rows: string[][]
  try {
    rows = parse(decode(bytes), { bom: true, trim: true, relax_column_count: true })
  } catch (error) {
    throw new PincodeListError(`The file is not a readable CSV: ${(error as Error).message}`)
  }
  const header = (rows[0] ?? []).map((name) => name.toLowerCase().replace(/[^a-z]/g, ""))
  const missing = COLUMNS.filter((column) => !header.includes(column))
  if (missing.length) {
    throw new PincodeListError(
      `This is not India Post's pincode list. Columns missing: ${missing.join(", ")}.`,
    )
  }
  const at = Object.fromEntries(COLUMNS.map((c) => [c, header.indexOf(c)])) as Record<
    Column,
    number
  >
  const offices: Office[] = []
  const unknown = new Set<string>()
  let skipped = 0
  for (const row of rows.slice(1)) {
    const cell = (column: Column) => (row[at[column]] ?? "").replace(/\s+/g, " ").trim()
    const [pincode, district, stateName] = [cell("pincode"), cell("district"), cell("statename")]
    if (
      !PINCODE_PATTERN.test(pincode) ||
      NOTHING.has(district.toLowerCase()) ||
      NOTHING.has(stateName.toLowerCase())
    ) {
      skipped++
      continue
    }
    const state = findState(stateName)
    if (!state) {
      unknown.add(stateName)
      continue
    }
    offices.push({
      pincode,
      office: cell("officename"),
      delivers: /^delivery$/i.test(cell("delivery")),
      district: titleCase(district),
      state: state.name,
      state_gst_code: state.code,
    })
  }
  if (unknown.size) {
    throw new PincodeListError(
      `States without a GST code: ${[...unknown].slice(0, 10).join(", ")}. Add them to src/lib/gst-states.ts.`,
    )
  }
  return { offices, skipped }
}
