import type { MedusaContainer } from "@medusajs/framework/types"

import { checkCodRemittance } from "../reconciliation/cod-remittance"
import { checkSettlements } from "../reconciliation/later"
import { reconcilePayments } from "../reconciliation/payments"

/** Every night (Task 6.7): the payments of 7 days, because Razorpay asks the banks for up to 5 days; then cash and settlements (Phase 7). */
export default async function reconcileNightly(container: MedusaContainer): Promise<void> {
  await reconcilePayments(container, { hours: 7 * 24 })
  await checkCodRemittance(container)
  await checkSettlements(container)
}

/** 04:10 in India */
export const config = { name: "reconcile-nightly", schedule: "40 22 * * *" }
