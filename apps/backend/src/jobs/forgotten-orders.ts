import type { MedusaContainer } from "@medusajs/framework/types"

import { remindOfOpenOrders } from "../orders/close-old"

/** Every Monday morning (Task 7.4; ADR 0017): orders that nobody has finished. */
export default async function forgottenOrders(container: MedusaContainer): Promise<void> {
  await remindOfOpenOrders(container)
}

/** Monday, 09:30 in India */
export const config = { name: "forgotten-orders", schedule: "0 4 * * 1" }
