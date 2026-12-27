/**
 * Only after a backup has been brought back, while the shop is closed: the next invoice gets a number after the last one that a customer has.
 * Run (with `pnpm dev:up` running):   pnpm invoices:continue SJ/26-27/000123 CN/26-27/000004
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { continueNumbersAfter } from "../invoicing/continue-numbers"
import { inTransaction } from "../lib/db"

export default async function continueInvoiceNumbers({ container, args }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!args?.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Give the last numbers that customers have, for example SJ/26-27/000123 CN/26-27/000004",
    )
  }
  await inTransaction(container, async (sql) => {
    for (const last of args) {
      const skipped = await continueNumbersAfter(sql, last)
      logger.info(
        skipped > 0
          ? `The next number comes after ${last}. ${skipped} numbers are missing in the books: tell the accountant.`
          : `The shop is at ${last} or further already. Nothing was changed.`,
      )
    }
  })
}
