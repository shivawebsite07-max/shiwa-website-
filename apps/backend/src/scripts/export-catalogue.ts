/** Writes all products to a sheet in the import's format: pnpm catalogue:export <file.csv> (Task 3.3). */
import { writeFile } from "node:fs/promises"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { exportSheet } from "../catalogue/import/report"

export default async function exportCatalogue({ container, args }: ExecArgs): Promise<void> {
  const [file] = args
  if (!file) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Usage: pnpm catalogue:export <file.csv>")
  }
  await writeFile(file, await exportSheet(container))
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Exported to ${file}`)
}
