/** Deletes data that has been kept long enough (PRD §19; Task 4.5). Phase 8 fills in the rules that still wait. */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { forgetOldCartExtras } from "../checkout/gift-wrap"
import { forgetOldHolds } from "../checkout/holds"
import { forgetOldEvents } from "../checkout/payment-events"
import { forgetOldChecks } from "../checkout/signals"
import { forgetOldCartCredit } from "../checkout/store-credit"
import { sqlFrom } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { forgetOldCartCoupons } from "../offers/cart-coupon"
import { MESSAGES_MODULE } from "../modules/messages"
import type MessagesModuleService from "../modules/messages/service"
import { forgetOldRuns } from "../reconciliation/runs"
import { forgetPaidAccounts } from "../refunds/payout-account"
import { forgetOldFiles, forgetUnusedFiles } from "../returns/files"
import { privacyOf } from "./consent"
import { eraseClosedGuestOrders } from "./erase"

export type RetentionRule = {
  name: string
  /** For people: what is deleted, and when */
  about: string
} & (
  | {
      /** Deletes what is due and returns how many */ run: (
        container: MedusaContainer,
      ) => Promise<number>
    }
  | { waitsFor: string }
)

/** Login codes, sessions and the search log have their own nightly jobs (src/jobs). */
export const RETENTION_RULES: RetentionRule[] = [
  {
    name: "message_log",
    about: "Log of messages to customers: after 1 year",
    run: (container) =>
      container.resolve<MessagesModuleService>(MESSAGES_MODULE).forgetOldMessages(),
  },
  {
    name: "guest_orders_after_deletion",
    about:
      "Guest orders with the email of a deleted account that were still open: once they are closed",
    run: eraseClosedGuestOrders,
  },
  {
    name: "order_checks",
    about:
      "Hashes that show many orders from one phone, address or network: after 2 days. PANs of carts that were never ordered: after 7 days",
    run: (container) => forgetOldChecks(sqlFrom(container)),
  },
  {
    name: "cart_coupons",
    about: "Coupons chosen in carts that were never ordered: after 30 days",
    run: (container) => forgetOldCartCoupons(sqlFrom(container)),
  },
  {
    name: "cart_extras",
    about: "Gift cards and prices shown in carts that were never ordered: after 30 days",
    run: (container) => forgetOldCartExtras(sqlFrom(container)),
  },
  {
    name: "cart_store_credit",
    about: "The wish to pay a cart with store credit, if it was never ordered: after 30 days",
    run: (container) => forgetOldCartCredit(sqlFrom(container)),
  },
  {
    name: "checkout_holds",
    about: "Address, email and card text of payments that ended without an order: after 7 days",
    run: (container) => forgetOldHolds(sqlFrom(container)),
  },
  {
    name: "payment_events",
    about: "Log of messages from the payment gateway (ids and amounts only): after 1 year",
    run: (container) => forgetOldEvents(sqlFrom(container)),
  },
  {
    name: "reconciliation_runs",
    about: "Log of the regular checks of payments and stock (ids and numbers only): after 1 year",
    run: (container) => forgetOldRuns(sqlFrom(container)),
  },
  {
    name: "tax_identity_of_orders",
    about: "PANs of orders above ₹2 lakh: together with the invoice",
    waitsFor: "Phase 8: the CA has to confirm how long they must be kept (Q16)",
  },
  {
    name: "application_logs",
    about: "Logs of the server: after 1 year",
    waitsFor: "Phase 8 (8.3): where the live server keeps its logs is decided with hosting",
  },
  {
    name: "return_media",
    about:
      "Photos and videos of returns, and of our packing: 6 months after the return or the order is closed",
    run: (container) => forgetOldFiles(sqlFrom(container)),
  },
  {
    name: "unused_uploads",
    about: "Photos and videos that were uploaded but never sent with a return: after 1 day",
    run: (container) => forgetUnusedFiles(sqlFrom(container)),
  },
  {
    name: "cod_bank_details",
    about: "UPI ID or bank account for refunds of cash orders: as soon as the refund is paid",
    run: (container) => forgetPaidAccounts(sqlFrom(container)),
  },
]

/** One broken rule doesn't stop the others. Each run is noted in the audit log, with counts only. */
export async function runRetention(
  container: MedusaContainer,
  rules: RetentionRule[] = RETENTION_RULES,
): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  for (const rule of rules) {
    if (!("run" in rule)) continue
    try {
      const deleted = await rule.run(container)
      await privacyOf(container).addEvent("retention_run", "system", null, {
        rule: rule.name,
        deleted,
      })
      logger.info(`Retention ${rule.name}: ${deleted} deleted`)
    } catch (error) {
      logger.error(`Retention ${rule.name} failed: ${errorNote(error)}`)
      await alertOwner(logger, {
        severity: "warning",
        key: `retention:${rule.name}`,
        title: "Old data could not be deleted",
        details: `${rule.about}. It is tried again tomorrow.`,
      })
    }
  }
}
