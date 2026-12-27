import type { MedusaContainer } from "@medusajs/framework/types"

import { LedgerService } from "../../src/ledger/service"
import { inTransaction } from "../../src/lib/db"

let gifts = 0
/** Store credit from nowhere, for tests about using it */
export const giveCredit = (
  container: MedusaContainer,
  customerId: string,
  amountPaise: number,
  expiresAt: Date | null = null,
) => {
  gifts += 1
  const entry = { customerId, amountPaise, expiresAt, reason: "goodwill", occurredAt: new Date() }
  return inTransaction(container, (sql) =>
    LedgerService.issueCredit(sql, { ...entry, reference: `gift_${gifts}` }),
  )
}
