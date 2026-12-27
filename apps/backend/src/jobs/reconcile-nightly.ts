import type { MedusaContainer } from "@medusajs/framework/types"

import { checkDisputes } from "../disputes/disputes"
import { checkCodRemittance } from "../reconciliation/cod-remittance"
import { reconcilePayments } from "../reconciliation/payments"
import { checkSettlements } from "../reconciliation/settlements"

/** Every night (Task 6.7): the payments of 7 days, because Razorpay asks the banks for up to 5 days; then cash, disputes and payouts (Phase 7). */
export default async function reconcileNightly(container: MedusaContainer): Promise<void> {
  await reconcilePayments(container, { hours: 7 * 24 })
  await checkCodRemittance(container)
  await checkDisputes(container)
  // Last: it compares with everything that the others have just written
  await checkSettlements(container)
}

/** 04:10 in India */
export const config = { name: "reconcile-nightly", schedule: "40 22 * * *" }
