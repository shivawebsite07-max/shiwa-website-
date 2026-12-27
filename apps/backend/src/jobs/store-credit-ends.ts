import type { MedusaContainer } from "@medusajs/framework/types"

import { endOldCredit } from "../checkout/store-credit"
import { inTransaction, sqlFrom } from "../lib/db"

/** Store credit that has run out (Task 7.3). Today it never does (Q3), so there is nothing to do unless the setting is changed. */
export default async function storeCreditEnds(container: MedusaContainer): Promise<void> {
  await endOldCredit((work) => inTransaction(container, work), sqlFrom(container))
}

/** 03:50 in India */
export const config = { name: "store-credit-ends", schedule: "20 22 * * *" }
