import type { MedusaContainer } from "@medusajs/framework/types"

import { sendMonthlyFiles } from "../invoicing/monthly-mail"

/** Every hour (Task 8.2): last month's GST files for the accountant, once, when the owner has switched it on */
export default async function gstMonth(container: MedusaContainer): Promise<void> {
  await sendMonthlyFiles(container)
}

export const config = { name: "gst-month", schedule: "23 * * * *" }
