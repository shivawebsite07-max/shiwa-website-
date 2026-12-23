import type { CodeUse } from "../../../../../auth/codes"
import type { Receiver } from "../../../../../auth/receiver"

/** The code that shows it is really the customer who wants to change how they log in, not somebody with their phone */
export const changeCode = (customerId: string, receiver: Receiver): CodeUse => ({
  purpose: "confirm_change",
  receiver,
  about: customerId,
})
