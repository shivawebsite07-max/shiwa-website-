/**
 * Proves that product photos can be saved, opened and deleted with the storage settings in .env.
 *
 * Run (with `pnpm dev:up` running):   pnpm storage:test
 * Setup for Cloudflare R2: infra/cloudflare/README-2A.md, part 2. Never prints the keys.
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { fileStorage } from "../lib/env"
import { checkStorage, StorageCheckError } from "../lib/storage-check"

export default async function testStorage({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const storage = fileStorage(process.env)
  const place =
    storage.kind === "s3"
      ? `the bucket ${storage.options.bucket}, folder /${storage.options.prefix}`
      : "this computer (FILE_STORAGE=local), not R2"
  try {
    const { url } = await checkStorage(container.resolve(Modules.FILE))
    logger.info(
      `Photo storage works: a picture was saved, opened and deleted. Place: ${place}. It was at ${url}`,
    )
  } catch (error) {
    if (!(error instanceof StorageCheckError)) throw error
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `${error.message} Place: ${place}.`)
  }
}
