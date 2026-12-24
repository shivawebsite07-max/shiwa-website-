import type { MedusaContainer } from "@medusajs/framework/types"

import { reconcilePayments } from "../reconciliation/payments"
import { reconcileStock } from "../reconciliation/stock"

/**
 * Every 15 minutes: the payments of the last 2 hours, once an hour those of the last 24 hours, and the stock (Task 6.7; ADR 0029). Not at
 * :00, :15 …, when other jobs start.
 */
export default async function reconcilePaymentsJob(container: MedusaContainer): Promise<void> {
  await reconcilePayments(container, { hours: new Date().getUTCMinutes() < 15 ? 24 : 2 })
  await reconcileStock(container)
}

export const config = { name: "reconcile-payments", schedule: "7,22,37,52 * * * *" }
