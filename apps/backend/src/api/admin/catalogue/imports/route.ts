/**
 * GET /admin/catalogue/imports: the last imports. POST: a new one (Task 3.3, AD-01), as a form with "sheet" (CSV)
 * and "photos" (ZIP), or image_source=incoming for photos already in the storage. The answer comes at once; the
 * check runs in the background.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { rm } from "node:fs/promises"

import { emitEvent } from "../../../../catalogue/events"
import { IMPORT_EVENT, createImport } from "../../../../catalogue/import/job"
import { MAX_SHEET_BYTES } from "../../../../catalogue/import/sheet"
import { CATALOGUE_MODULE } from "../../../../modules/catalogue"
import type CatalogueModuleService from "../../../../modules/catalogue/service"
import { adminId, parse } from "../../../_lib"

const bodySchema = z
  .object({
    image_source: z.enum(["zip", "incoming"]),
    publish: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
  })
  .strict()

type Upload = { path: string; originalname: string; size: number }

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const imports = await req.scope
    .resolve<CatalogueModuleService>(CATALOGUE_MODULE)
    .listImportJobs({}, { take: 20, order: { created_at: "DESC" } })
  res.json({ imports })
}

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const files = (req as unknown as { files?: Record<string, Upload[]> }).files ?? {}
  const sheet = files.sheet?.[0]
  const photos = files.photos?.[0]
  try {
    const { image_source, publish } = parse(bodySchema, req.body)
    if (!sheet)
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose the product sheet (CSV).")
    if (sheet.size > MAX_SHEET_BYTES) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "The sheet is larger than 5 MB.")
    }
    if (image_source === "zip" && !photos) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose the ZIP with the photos.")
    }
    const jobId = await createImport(req.scope, {
      fileName: sheet.originalname,
      sheetFile: sheet.path,
      photos:
        image_source === "zip" && photos
          ? { kind: "zip", file: photos.path }
          : { kind: "incoming" },
      publish,
      by: adminId(req),
    })
    await emitEvent(req.scope, IMPORT_EVENT, { job_id: jobId, phase: "check" })
    res.status(202).json({ id: jobId })
  } finally {
    // createImport has made its own copies by now
    for (const file of [sheet, photos]) if (file) await rm(file.path, { force: true })
  }
}
