import type { MedusaContainer } from "@medusajs/framework/types"

import { loginsOf } from "../auth/codes"

/** Deletes old codes and ended logins once a day (Task 4.2, PRD §20: keep no more than needed). */
export default async function forgetOldLogins(container: MedusaContainer): Promise<void> {
  await loginsOf(container).forgetOld()
}

export const config = { name: "forget-old-logins", schedule: "40 21 * * *" }
