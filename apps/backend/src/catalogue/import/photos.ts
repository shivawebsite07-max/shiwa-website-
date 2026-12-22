/** Finds, checks and cleans the photos a sheet names, and parks them in the job folder (Task 3.3). */
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import type { IFileModuleService } from "@medusajs/framework/types"
import { open, type Entry, type ZipFile } from "yauzl"

import { ImageError, MAX_IMAGE_BYTES, cleanImage } from "../../lib/image-clean"
import type { StagedImage } from "./compare"
import { SheetError } from "./sheet"

export type PhotoSource =
  | { kind: "zip"; file: string }
  /** Photos put in the "incoming/" folder of the file storage (R2) by hand */
  | { kind: "incoming"; files: IFileModuleService }
  | { kind: "folder"; folder: string }

export type StagedPhotos = {
  staged: Map<string, StagedImage>
  /** Why a photo can't be used, by file name */
  errors: Map<string, string>
  /** Photos in the ZIP that no row names (often a typo in the sheet) */
  unused: string[]
}

const MAX_ENTRIES = 20_000
const MAX_TOTAL_BYTES = 3 * 1024 * 1024 * 1024

export async function stagePhotos(
  source: PhotoSource,
  names: Set<string>,
  jobFolder: string,
): Promise<StagedPhotos> {
  const result: StagedPhotos = { staged: new Map(), errors: new Map(), unused: [] }
  const folder = path.join(jobFolder, "photos")
  await mkdir(folder, { recursive: true })
  const take = async (name: string, bytes: Buffer) => {
    try {
      const clean = cleanImage(bytes)
      // `name` was checked against the code pattern, so it can't point outside this folder
      const file = path.join(folder, name)
      await writeFile(file, clean.bytes)
      result.staged.set(name, {
        name,
        file,
        type: clean.type,
        sha256: createHash("sha256").update(clean.bytes).digest("hex"),
      })
    } catch (error) {
      if (!(error instanceof ImageError)) throw error
      result.errors.set(name, error.message)
    }
  }
  if (source.kind === "zip") {
    await readZip(source.file, names, take, result)
  } else {
    for (const name of names) {
      const bytes =
        source.kind === "folder"
          ? await readOrNull(() => readFile(path.join(source.folder, name)))
          : await readOrNull(() => source.files.getAsBuffer(`incoming/${name}`))
      if (bytes) await take(name, bytes)
    }
  }
  return result
}

/** Null when the file isn't there. Any other problem (no network, wrong keys) stops the check and is retried. */
async function readOrNull(read: () => Promise<Buffer>): Promise<Buffer | null> {
  try {
    return await read()
  } catch (error) {
    const { code, name } = error as { code?: string; name?: string }
    if (code === "ENOENT" || name === "NoSuchKey" || name === "NotFound") return null
    throw error
  }
}

const openZip = (file: string) =>
  new Promise<ZipFile>((resolve, reject) => {
    const done = (error: Error | null, zip?: ZipFile) =>
      zip
        ? resolve(zip)
        : reject(new SheetError(`The photo ZIP can't be opened: ${error?.message}`))
    // yauzl refuses unsafe paths and stops an entry at its declared size, so a "zip bomb" can't fill the disk
    const options = { lazyEntries: true, autoClose: true, validateEntrySizes: true }
    open(file, options, done)
  })

const readEntry = (zip: ZipFile, entry: Entry) =>
  new Promise<Buffer>((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) return reject(error)
      const parts: Buffer[] = []
      stream.on("data", (part: Buffer) => parts.push(part))
      stream.on("end", () => resolve(Buffer.concat(parts)))
      stream.on("error", reject)
    })
  })

async function readZip(
  file: string,
  names: Set<string>,
  take: (name: string, bytes: Buffer) => Promise<void>,
  result: StagedPhotos,
): Promise<void> {
  const zip = await openZip(file)
  const seen = new Set<string>()
  let entries = 0
  let total = 0
  await new Promise<void>((resolve, reject) => {
    const fail = (error: unknown) => {
      zip.close()
      reject(
        error instanceof SheetError
          ? error
          : new SheetError(`The photo ZIP is damaged: ${(error as Error).message}`),
      )
    }
    const visit = async (entry: Entry) => {
      if (++entries > MAX_ENTRIES) throw new SheetError("The photo ZIP holds too many files.")
      // Folders inside the ZIP don't matter; only the file name counts
      const name = entry.fileName.split("/").at(-1) ?? ""
      const hidden = !name || name.startsWith(".") || entry.fileName.startsWith("__MACOSX/")
      if (hidden) return
      if (!names.has(name)) {
        result.unused.push(name)
        return
      }
      if (seen.has(name)) {
        result.staged.delete(name)
        result.errors.set(name, "is in the ZIP twice")
        return
      }
      seen.add(name)
      if (entry.uncompressedSize > MAX_IMAGE_BYTES) {
        result.errors.set(name, "is larger than 10 MB")
        return
      }
      total += entry.uncompressedSize
      if (total > MAX_TOTAL_BYTES) throw new SheetError("The photos are more than 3 GB together.")
      await take(name, await readEntry(zip, entry))
    }
    zip.on("entry", (entry: Entry) => {
      visit(entry).then(() => zip.readEntry(), fail)
    })
    zip.on("end", resolve)
    zip.on("error", fail)
    zip.readEntry()
  })
}
