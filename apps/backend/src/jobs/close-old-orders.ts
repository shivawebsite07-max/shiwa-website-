import type { MedusaContainer } from "@medusajs/framework/types"

import { closeOldOrders } from "../orders/close-old"

/** Every night (Task 7.4): delivered orders whose days for a return are over. */
export default async function closeOrders(container: MedusaContainer): Promise<void> {
  await closeOldOrders(container)
}

/** 02:10 in India, before the clean-up of old data */
export const config = { name: "close-old-orders", schedule: "40 20 * * *" }
