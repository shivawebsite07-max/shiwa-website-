import { model } from "@medusajs/framework/utils"

export const IMPORT_STATUSES = [
  "uploaded",
  "checking",
  "ready",
  "queued",
  "running",
  "done",
  "failed",
  "cancelled",
] as const

/** One catalogue import: upload → check (dry run) → confirm → run (AD-01). */
const ImportJob = model.define(
  { name: "importJob", tableName: "catalogue_import_job" },
  {
    id: model.id({ prefix: "impj" }).primaryKey(),
    status: model.enum([...IMPORT_STATUSES]).default("uploaded"),
    file_name: model.text(),
    /** Photos: the uploaded ZIP, the "incoming/" folder of the file storage, or (command line) a folder on disk. */
    image_source: model.enum(["zip", "incoming", "folder"]),
    publish: model.boolean().default(false),
    total: model.number().default(0),
    processed: model.number().default(0),
    /** Tries since the last success; after the 3rd the job fails and the owner is told. */
    attempts: model.number().default(0),
    /** Counts of the dry run and of the result. */
    summary: model.json().nullable(),
    error: model.text().nullable(),
    created_by: model.text().nullable(),
    started_at: model.dateTime().nullable(),
    finished_at: model.dateTime().nullable(),
  },
)

export default ImportJob
