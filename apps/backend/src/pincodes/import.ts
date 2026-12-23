/** Replaces the whole pincode list from a file, in one step: the shop sees the old list or the new one. */
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { MedusaContainer } from "@medusajs/framework/types"
import { generateEntityId } from "@medusajs/framework/utils"

import { inTransaction, sqlFrom } from "../lib/db"
import { appEnv } from "../lib/live-key-guard"
import { PincodeListError, readPincodeList } from "./read-list"

/** India has about 19,000 pincodes in use; fewer than this means a cut-off or wrong file. */
export const LEAST_PINCODES = 15_000
/** At most this share of rows may be unusable */
const MOST_SKIPPED = 0.02
const ROWS_AT_ONCE = 10_000

export const SAMPLE_FILE = path.join("data", "pincodes-sample.csv")

export type PincodeImportResult = {
  offices: number
  pincodes: number
  skipped: number
  states: number
}

export async function importPincodes(
  container: MedusaContainer,
  file: string,
  { sample = false } = {},
): Promise<PincodeImportResult> {
  if (sample && appEnv(process.env) !== "development") {
    throw new PincodeListError("The sample list is only for development. Import the full list.")
  }
  const bytes = await readFile(file)
  const { offices, skipped } = readPincodeList(bytes)
  const pincodes = new Set(offices.map((office) => office.pincode)).size
  const states = new Set(offices.map((office) => office.state_gst_code)).size
  if (!sample && pincodes < LEAST_PINCODES) {
    throw new PincodeListError(
      `The file has only ${pincodes} pincodes; the full list has about 19,000. Download it again.`,
    )
  }
  if (skipped > (offices.length + skipped) * MOST_SKIPPED) {
    throw new PincodeListError(
      `${skipped} rows have no usable pincode, district or state. That is too many; nothing was changed.`,
    )
  }
  await inTransaction(container, async (sql) => {
    // One import at a time
    await sql("select pg_advisory_xact_lock(hashtext('pincode-import'))")
    await sql("delete from pincode_office")
    for (let start = 0; start < offices.length; start += ROWS_AT_ONCE) {
      const rows = offices
        .slice(start, start + ROWS_AT_ONCE)
        .map((office) => ({ id: generateEntityId(undefined, "pin"), ...office }))
      await sql(
        `insert into pincode_office (id, pincode, office, delivers, district, state, state_gst_code)
         select id, pincode, office, delivers, district, state, state_gst_code
         from jsonb_to_recordset(?::jsonb) as r(id text, pincode text, office text, delivers boolean,
           district text, state text, state_gst_code text)`,
        [JSON.stringify(rows)],
      )
    }
    await sql(
      `insert into pincode_import (id, file_name, file_sha256, offices, pincodes, skipped, is_sample)
       values (?, ?, ?, ?, ?, ?, ?)`,
      [
        generateEntityId(undefined, "pinimp"),
        path.basename(file),
        createHash("sha256").update(bytes).digest("hex"),
        offices.length,
        pincodes,
        skipped,
        sample,
      ],
    )
  })
  return { offices: offices.length, pincodes, skipped, states }
}

/** For development and tests: the small list, unless there is one already. Staging and the real shop load the full one. */
export async function loadSampleIfEmpty(container: MedusaContainer): Promise<boolean> {
  if (appEnv(process.env) !== "development") return false
  const [any] = await sqlFrom(container)("select 1 from pincode_office limit 1")
  if (any) return false
  await importPincodes(container, SAMPLE_FILE, { sample: true })
  return true
}
