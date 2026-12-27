/**
 * Checks whose other side doesn't exist yet (Task 6.7; PRD §10, §11). Each already runs at its time and writes its row, so that later only the
 * work itself has to be filled in.
 */
import type { MedusaContainer } from "@medusajs/framework/types"

import { recordRun, type Found, type RunKind } from "./runs"

const NOTHING_YET = async (): Promise<Found> => ({ checked: 0, fixed: 0, mismatches: 0 })
const notYet = (kind: RunKind) => (container: MedusaContainer) =>
  recordRun(container, kind, NOTHING_YET)

/** TODO(Task 9.3): ask Shiprocket for the status of parcels whose last news is old */
export const syncShipments = notYet("shipments")
/** TODO(Task 7.5): compare the ledger with what Razorpay has paid into the bank */
export const checkSettlements = notYet("settlements")
