/**
 * The catalogue import (Task 3.3, AD-01, docs/adr/0009): upload → check (dry run) → confirm → run.
 *
 * Nothing in the shop changes before the confirmation. The run works in small batches; every product is its own
 * workflow, compared again with the shop just before it is written, so running anything twice changes nothing.
 */
import { copyFile, mkdir, readFile, readdir, rename, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import type { ProductInput } from "../../lib/catalogue"
import { inTransaction, sqlFrom, type Sql } from "../../lib/db"
import { alertOwner } from "../../lib/owner-alerts"
import { CATALOGUE_MODULE } from "../../modules/catalogue"
import type CatalogueModuleService from "../../modules/catalogue/service"
import type { ChangedBy } from "../../modules/jewellery/service"
import {
  prepareSave,
  saveCatalogueProductWorkflow,
} from "../../workflows/catalogue/save-catalogue-product"
import { refreshProducts } from "../indexer"
import { recordPriceChange } from "../price-history"
import {
  compareProduct,
  keepLiveStock,
  stockBySize,
  type SeenStock,
  type StagedImage,
} from "./compare"
import { readCurrentProducts, shopContext, type ShopContext } from "./current"
import { stagePhotos, type PhotoSource } from "./photos"
import { SheetError, readSheet } from "./sheet"

export const IMPORT_EVENT = "catalogue.import"
export type ImportPhase = "check" | "run"

const BATCH = 5
const MAX_ATTEMPTS = 3
const LOCK_WAIT_SECONDS = 120
/** Uploaded files are private business data; they are removed after the import, or after this many days. */
const KEEP_FILES_DAYS = 7

export type ImportSummary = {
  create: number
  update: number
  unchanged: number
  error: number
  warnings: number
  unused_photos: string[]
  results?: Record<string, number>
}

type RowData = {
  wanted: ProductInput
  staged: StagedImage[]
  /** The shop's stock when the owner saw the report */
  seenStock: SeenStock
}
type ActionOf = "create" | "update" | "unchanged" | "error"
type ResultOf = "pending" | "created" | "updated" | "unchanged" | "failed" | "skipped"

const service = (container: MedusaContainer) =>
  container.resolve<CatalogueModuleService>(CATALOGUE_MODULE)
const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

export const importRoot = (): string =>
  process.env.CATALOGUE_IMPORT_DIR || path.join(tmpdir(), "shiva-catalogue-imports")
const jobFolder = (jobId: string) => path.join(importRoot(), jobId)

export type NewImport = {
  fileName: string
  sheetFile: string
  photos: { kind: "zip"; file: string } | { kind: "incoming" } | { kind: "folder"; folder: string }
  publish: boolean
  by: string | null
  /** The command line gets the owner's own ZIP, which must stay where it is; an upload can simply be moved */
  keepPhotos?: boolean
}

export async function createImport(container: MedusaContainer, input: NewImport): Promise<string> {
  const job = await service(container).createImportJobs({
    file_name: input.fileName.slice(0, 200),
    image_source: input.photos.kind,
    publish: input.publish,
    created_by: input.by,
  })
  const folder = jobFolder(job.id)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await copyFile(input.sheetFile, path.join(folder, "sheet.csv"))
  if (input.photos.kind === "zip") {
    const move = input.keepPhotos ? copyFile : rename
    await move(input.photos.file, path.join(folder, "photos.zip"))
  }
  return job.id
}

/** Moves a job on only if it is still in one of the expected states, so two workers can't both take it. */
async function moveJob(sql: Sql, jobId: string, from: string[], to: string): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `update catalogue_import_job set status = ?, updated_at = now(),
       started_at = case when ? = 'queued' then now() else started_at end,
       finished_at = case when ? in ('done', 'failed', 'cancelled') then now() else finished_at end
     where id = ? and status = any(?) and deleted_at is null returning id`,
    [to, to, to, jobId, from],
  )
  return rows.length > 0
}

/**
 * One worker at a time per import. A queue can deliver the same work twice; without this, the second worker would
 * call a piece "failed" that the first one just saved. It waits longer than the lock of a crashed worker lives
 * (60 seconds, @medusajs/locking-redis 2.25.1), so an interrupted import always goes on.
 */
const oneWorker = <T>(container: MedusaContainer, jobId: string, work: () => Promise<T>) =>
  container
    .resolve(Modules.LOCKING)
    .execute(`catalogue-import:${jobId}`, work, { timeout: LOCK_WAIT_SECONDS })

/** The dry run: checks every row and photo, compares with the shop, and writes the report. Changes no product. */
export const checkImport = (
  container: MedusaContainer,
  jobId: string,
  cliFolder?: string,
): Promise<void> => oneWorker(container, jobId, () => check(container, jobId, cliFolder))

async function check(container: MedusaContainer, jobId: string, cliFolder?: string): Promise<void> {
  if (!(await moveJob(sqlFrom(container), jobId, ["uploaded", "checking"], "checking"))) return
  const catalogue = service(container)
  const job = await catalogue.retrieveImportJob(jobId)
  const folder = jobFolder(jobId)
  try {
    const checked = readSheet(await readFile(path.join(folder, "sheet.csv")))
    const names = new Set(checked.flatMap((row) => row.product?.images ?? []))
    const source: PhotoSource =
      job.image_source === "zip"
        ? { kind: "zip", file: path.join(folder, "photos.zip") }
        : job.image_source === "folder"
          ? { kind: "folder", folder: cliFolder ?? "" }
          : { kind: "incoming", files: container.resolve(Modules.FILE) }
    const photos = await stagePhotos(source, names, folder)
    const shop = await shopContext(container)
    const sql = sqlFrom(container)
    const products = checked.flatMap((row) => (row.product ? [row.product] : []))
    const current = await readCurrentProducts(
      sql,
      shop.locationId,
      products.map((p) => p.code),
    )
    const owners = await handleOwners(
      container,
      products.map((p) => p.handle),
    )

    const summary: ImportSummary = {
      create: 0,
      update: 0,
      unchanged: 0,
      error: 0,
      warnings: 0,
      unused_photos: photos.unused.slice(0, 100),
    }
    const rows = checked.map((row) => {
      const errors = [...row.errors]
      const warnings = [...row.warnings]
      let action: ActionOf = "error"
      let changes: string[] = []
      let data: RowData | null = null
      if (row.product) {
        const staged = row.product.images.flatMap((name) => photos.staged.get(name) ?? [])
        const badPhotos = row.product.images.filter((name) => photos.errors.has(name))
        errors.push(...badPhotos.map((n) => `image_files: ${n} ${photos.errors.get(n)}`))
        const result = compareProduct(row.product, current.get(row.product.code), staged, {
          publish: job.publish,
          handleOwner: owners.get(row.product.handle),
        })
        // "not found" would be the wrong message for a photo that is there but unusable
        errors.push(
          ...result.errors.filter(
            (e) => !badPhotos.some((n) => e === `image_files: ${n} was not found`),
          ),
        )
        warnings.push(...result.warnings)
        changes = result.changes
        action = errors.length ? "error" : result.action
        const seenStock = stockBySize(current.get(row.product.code)?.product)
        data = { wanted: row.product, staged, seenStock }
      }
      summary[action]++
      summary.warnings += warnings.length
      const result: ResultOf =
        action === "error" ? "skipped" : action === "unchanged" ? "unchanged" : "pending"
      return {
        job_id: jobId,
        row_number: row.row,
        product_code: row.code,
        name: row.name,
        action,
        result,
        errors,
        warnings,
        changes,
        data: data as unknown as Record<string, unknown>,
      }
    })
    // A second try starts again from nothing
    await sql("delete from catalogue_import_row where job_id = ?", [jobId])
    await catalogue.createImportRows(rows)
    await catalogue.updateImportJobs({
      id: jobId,
      status: "ready",
      total: rows.length,
      attempts: 0,
      summary,
    })
  } catch (error) {
    if (!(error instanceof SheetError)) throw error
    // The file itself is wrong: trying again can't help, so say what to fix
    await catalogue.updateImportJobs({ id: jobId, error: error.message })
    await moveJob(sqlFrom(container), jobId, ["checking"], "failed")
    await removeFiles(jobId)
  }
}

async function handleOwners(
  container: MedusaContainer,
  handles: string[],
): Promise<Map<string, string>> {
  const rows = await sqlFrom(container)<{ id: string; handle: string }>(
    "select id, handle from product where handle = any(?) and deleted_at is null",
    [handles],
  )
  return new Map(rows.map((row) => [row.handle, row.id]))
}

/** The owner has read the report and says go. Rows with errors are left out. */
export async function confirmImport(container: MedusaContainer, jobId: string): Promise<void> {
  await inTransaction(container, async (sql) => {
    // Two imports confirmed at the same moment must not both see "nothing is running"
    await sql("select pg_advisory_xact_lock(hashtextextended('catalogue_import', 0))")
    const [busy] = await sql<{ file_name: string }>(
      "select file_name from catalogue_import_job where status in ('queued', 'running') and id <> ? and deleted_at is null",
      [jobId],
    )
    if (busy) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Another import (${busy.file_name}) is still running. Please wait until it is done.`,
      )
    }
    if (!(await moveJob(sql, jobId, ["ready"], "queued"))) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This import can't be started any more.")
    }
  })
}

export async function cancelImport(container: MedusaContainer, jobId: string): Promise<void> {
  if (
    !(await moveJob(
      sqlFrom(container),
      jobId,
      ["uploaded", "ready", "queued", "running"],
      "cancelled",
    ))
  ) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This import is already finished.")
  }
  await sqlFrom(container)(
    "update catalogue_import_row set result = 'skipped', updated_at = now() where job_id = ? and result = 'pending'",
    [jobId],
  )
  await finish(container, jobId, "cancelled")
}

/** Saves the next few products. Returns true while there are more. */
export const runImportBatch = (container: MedusaContainer, jobId: string): Promise<boolean> =>
  oneWorker(container, jobId, () => runBatch(container, jobId))

async function runBatch(container: MedusaContainer, jobId: string): Promise<boolean> {
  if (!(await moveJob(sqlFrom(container), jobId, ["queued", "running"], "running"))) return false
  const catalogue = service(container)
  const job = await catalogue.retrieveImportJob(jobId)
  const rows = await catalogue.listImportRows(
    { job_id: jobId, result: "pending" },
    { take: BATCH, order: { row_number: "ASC" } },
  )
  if (rows.length > 0) {
    const shop = await shopContext(container)
    for (const row of rows) {
      const data = row.data as unknown as RowData
      const outcome = await saveRow(container, shop, data, {
        approved: row.changes,
        publish: job.publish,
        by: { source: "import", changed_by: job.created_by },
      })
      await catalogue.updateImportRows({ id: row.id, ...outcome })
    }
  }
  const [count] = await sqlFrom(container)<{ pending: number; done: number }>(
    `select count(*) filter (where result = 'pending')::int as pending,
            count(*) filter (where result <> 'pending')::int as done
     from catalogue_import_row where job_id = ?`,
    [jobId],
  )
  await catalogue.updateImportJobs({ id: jobId, processed: count?.done ?? 0, attempts: 0 })
  if (count?.pending) return true
  if (await moveJob(sqlFrom(container), jobId, ["running"], "done"))
    await finish(container, jobId, "done")
  return false
}

async function saveRow(
  container: MedusaContainer,
  shop: ShopContext,
  { wanted: sheet, staged, seenStock }: RowData,
  { approved, publish, by }: { approved: string[]; publish: boolean; by: ChangedBy },
): Promise<{ result: ResultOf; errors?: string[] }> {
  const since = new Date()
  try {
    const prepared = await prepareSave(container, shop, sheet)
    // The owner agreed to the report, not to undoing what happened in the shop since then
    const live = keepLiveStock(sheet, seenStock, prepared.current?.product)
    if (live.errors.length) return { result: "failed", errors: live.errors }
    const { wanted } = live
    const owners = await handleOwners(container, [wanted.handle])
    const compared = compareProduct(wanted, prepared.current, staged, {
      publish,
      handleOwner: owners.get(wanted.handle),
    })
    if (compared.action === "error") return { result: "failed", errors: compared.errors }
    if (compared.action === "unchanged") return { result: "unchanged" }
    const surprises = prepared.current
      ? compared.changes.filter((c) => !c.startsWith("stock_qty:") && !approved.includes(c))
      : []
    if (surprises.length) {
      return {
        result: "failed",
        errors: [
          `changed in the shop since the check (${surprises.join("; ")}). Export a fresh sheet and check again.`,
        ],
      }
    }
    const { result } = await saveCatalogueProductWorkflow(container).run({
      input: {
        wanted,
        staged,
        publish,
        by,
        shop: prepared.shop,
        current: prepared.current ?? null,
      },
    })
    const variants = await sqlFrom(container)<{ id: string }>(
      "select id from product_variant where product_id = ? and deleted_at is null",
      [result.product_id],
    )
    await recordPriceChange(
      container,
      variants.map((v) => v.id),
      by,
      since,
    )
    // Events do this too; doing it here means the product is listed as soon as the import says so
    await refreshProducts(container, [result.product_id])
    return { result: prepared.current ? "updated" : "created" }
  } catch (error) {
    loggerOf(container).error(`Catalogue import: ${sheet.code} was not saved`, error as Error)
    // Our own messages are written for people; anything else is only in the log
    const message = MedusaError.isMedusaError(error)
      ? (error as Error).message
      : "could not be saved (technical problem, see the log)"
    return { result: "failed", errors: [message] }
  }
}

async function finish(container: MedusaContainer, jobId: string, status: string): Promise<void> {
  const catalogue = service(container)
  const job = await catalogue.retrieveImportJob(jobId)
  const counts = await sqlFrom(container)<{ result: string; count: number }>(
    "select result, count(*)::int as count from catalogue_import_row where job_id = ? group by result",
    [jobId],
  )
  const results = Object.fromEntries(counts.map((c) => [c.result, c.count]))
  await catalogue.updateImportJobs({ id: jobId, summary: { ...job.summary, results } })
  await removeFiles(jobId)
  if (status === "done" && results.failed) {
    await alertOwner(loggerOf(container), {
      severity: "warning",
      key: `catalogue-import:${jobId}`,
      title: `Catalogue import finished, but ${results.failed} products were not saved`,
      details: `File: ${job.file_name}. Open Import catalogue in admin to see why.`,
    })
  }
}

const removeFiles = (jobId: string) => rm(jobFolder(jobId), { recursive: true, force: true })

/** Files of imports that were checked but never confirmed (nightly job). */
export async function removeOldImportFiles(now = Date.now()): Promise<void> {
  const folders = await readdir(importRoot()).catch(() => [])
  for (const name of folders) {
    const folder = path.join(importRoot(), name)
    const age = now - (await stat(folder)).mtimeMs
    if (age > KEEP_FILES_DAYS * 86_400_000) await rm(folder, { recursive: true, force: true })
  }
}

/**
 * One step of a job, called from the event queue. A technical problem is thrown, so the queue tries again later;
 * after the third time the job fails for good and the owner is told (CLAUDE.md rule 9).
 */
export async function workOnImport(
  container: MedusaContainer,
  jobId: string,
  phase: ImportPhase,
): Promise<{ more: boolean }> {
  const [job] = await sqlFrom(container)<{ attempts: number; file_name: string }>(
    "update catalogue_import_job set attempts = attempts + 1, updated_at = now() where id = ? returning attempts, file_name",
    [jobId],
  )
  if (!job) return { more: false }
  try {
    if (phase === "check") {
      await checkImport(container, jobId)
      return { more: false }
    }
    return { more: await runImportBatch(container, jobId) }
  } catch (error) {
    if (job.attempts < MAX_ATTEMPTS) throw error
    await service(container).updateImportJobs({
      id: jobId,
      error:
        "A technical problem stopped this import. Products already saved stay saved; upload the sheet again.",
    })
    await moveJob(
      sqlFrom(container),
      jobId,
      ["uploaded", "checking", "queued", "running"],
      "failed",
    )
    await alertOwner(loggerOf(container), {
      severity: "critical",
      key: `catalogue-import:${jobId}`,
      title: "Catalogue import stopped",
      details: `File: ${job.file_name}. ${(error as Error).message}`,
    })
    return { more: false }
  }
}
