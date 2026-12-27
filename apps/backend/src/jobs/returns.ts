import type { MedusaContainer } from "@medusajs/framework/types"

import { restockLate } from "../returns/check"
import { prepareFiles } from "../returns/files"
import { workOnReturns } from "../returns/settle"

/** Every minute (Task 7.4; ADR 0037): cleans photos that came in, puts good pieces back into the stock, and goes on with returns that were checked. */
export default async function returns(container: MedusaContainer): Promise<void> {
  await prepareFiles(container, { stopAt: Date.now() + 25_000 })
  await restockLate(container)
  await workOnReturns(container, { stopAt: Date.now() + 25_000 })
}

export const config = { name: "returns", schedule: "* * * * *" }
