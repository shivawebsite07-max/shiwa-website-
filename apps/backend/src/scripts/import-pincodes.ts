/**
 * Loads India Post's pincode list (Task 4.4). Where to get the file: docs/pincode-list.md.
 *
 *   pnpm pincodes:import <pincode.csv>
 *
 * Checks the whole file first, then replaces the old list in one step. Running it again changes nothing.
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { importPincodes } from "../pincodes/import"
import { PincodeListError } from "../pincodes/read-list"

export default async function run({ container, args }: ExecArgs): Promise<void> {
  const [file, ...rest] = args
  if (!file || rest.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Usage: pnpm pincodes:import <pincode.csv>",
    )
  }
  try {
    const { offices, pincodes, skipped, states } = await importPincodes(container, file)
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .info(
        `Pincode list loaded: ${pincodes} pincodes, ${offices} post offices, ${states} states and territories. ` +
          `${skipped} rows without a pincode, district or state were left out.`,
      )
  } catch (error) {
    if (!(error instanceof PincodeListError)) throw error
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `${error.message} Nothing was changed.`)
  }
}
