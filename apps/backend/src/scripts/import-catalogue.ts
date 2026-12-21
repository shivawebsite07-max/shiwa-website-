/**
 * The catalogue import from the command line (Task 3.3). The same code as the admin page.
 *
 *   pnpm catalogue:import <sheet.csv> <photos.zip | photo folder | incoming> [confirm] [publish]
 *
 * Without "confirm" it only checks and prints the report (dry run). "publish" makes the products visible in the
 * shop; without it new products are drafts. Words, not --flags: `medusa exec` keeps flags for itself.
 */
import { stat } from "node:fs/promises"
import path from "node:path"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import {
  checkImport,
  confirmImport,
  createImport,
  runImportBatch,
  type NewImport,
} from "../catalogue/import/job"
import { reportText, type ReportRow } from "../catalogue/import/report"
import { CATALOGUE_MODULE } from "../modules/catalogue"
import type CatalogueModuleService from "../modules/catalogue/service"

export default async function importCatalogue({ container, args }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const [sheet, photos, ...words] = args
  const unknown = words.filter((word) => word !== "confirm" && word !== "publish")
  if (!sheet || !photos || unknown.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Usage: pnpm catalogue:import <sheet.csv> <photos.zip | photo folder | incoming> [confirm] [publish]",
    )
  }
  let source: NewImport["photos"] = { kind: "incoming" }
  if (photos !== "incoming") {
    const isFolder = (await stat(photos)).isDirectory()
    source = isFolder ? { kind: "folder", folder: photos } : { kind: "zip", file: photos }
  }
  const catalogue = container.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
  const jobId = await createImport(container, {
    fileName: path.basename(sheet),
    sheetFile: sheet,
    photos: source,
    publish: words.includes("publish"),
    by: "command line",
    keepPhotos: true,
  })
  const report = async () => {
    const job = await catalogue.retrieveImportJob(jobId)
    const rows = await catalogue.listImportRows({ job_id: jobId }, { take: null })
    logger.info(`\n${reportText(job, rows as unknown as ReportRow[])}\n`)
    return job
  }
  await checkImport(container, jobId, source.kind === "folder" ? source.folder : undefined)
  const checked = await report()
  if (checked.status !== "ready" || !words.includes("confirm")) {
    if (checked.status === "ready")
      logger.info('Nothing was changed. Add the word "confirm" to import.')
    return
  }
  await confirmImport(container, jobId)
  while (await runImportBatch(container, jobId)) {
    const { processed, total } = await catalogue.retrieveImportJob(jobId)
    logger.info(`${processed} of ${total} rows done`)
  }
  await report()
}
