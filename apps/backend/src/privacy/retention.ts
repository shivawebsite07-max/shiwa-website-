/** Deletes data that has been kept long enough (PRD §19; Tasks 4.5 and 8.3; ADRs 0017 and 0042). For the owner: docs/privacy/retention.md. */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { loginsOf } from "../auth/codes"
import { SEARCH_LOG_KEEP_DAYS } from "../catalogue/settings"
import { forgetOldCartExtras } from "../checkout/gift-wrap"
import { forgetOldHolds } from "../checkout/holds"
import { forgetOldEvents } from "../checkout/payment-events"
import { forgetOldChecks } from "../checkout/signals"
import { forgetOldCartCredit } from "../checkout/store-credit"
import { flagOldDocuments } from "../invoicing/keep"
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
import { anonymiseGuests, removeLostReplacements } from "./old-carts"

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
  | {
      /** Only counts what is old enough. Whether it goes, a person decides */ flag: (
        container: MedusaContainer,
      ) => Promise<number>
    }
  | {
      /** Something else than the shop's program does it */ elsewhere: string
    }
)

/** Every kind of data that has an end. A test compares this list with docs/privacy/retention.md. */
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
    name: "logins",
    about: "Login codes: after 2 days. Logins that have ended: after 30 days",
    run: (container) => loginsOf(container).forgetOld(),
  },
  {
    name: "search_log",
    about: "What was searched for (without names): after 1 year",
    run: async (container) =>
      (
        await sqlFrom(container)(
          "delete from search_log where created_at < now() - make_interval(days => ?) returning id",
          [SEARCH_LOG_KEEP_DAYS],
        )
      ).length,
  },
  {
    name: "guest_carts",
    about: "Carts of visitors without an account: name, address, phone and email after 90 days",
    run: anonymiseGuests,
  },
  {
    name: "lost_replacements",
    about: "Carts that the shop made for a replacement and that no return knows: after 1 day",
    run: removeLostReplacements,
  },
  {
    name: "visitor_choices",
    about: "Cookie choices of visitors without a login: after 12 months",
    run: (container) => privacyOf(container).forgetOldVisitors(),
  },
  {
    name: "invoices",
    about:
      "Invoices, credit notes, their PDFs, and the orders and PANs behind them: 72 months from the due date of the year's GST return. Then the owner decides",
    flag: (container) => flagOldDocuments(container),
  },
  {
    name: "application_logs",
    about: "Logs of the server: after 1 year",
    elsewhere: "journald on the server: infra/server/journald-shiva-jewel.conf",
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
    if ("elsewhere" in rule) continue
    try {
      const counts: Record<string, number> =
        "run" in rule
          ? { deleted: await rule.run(container) }
          : { to_review: await rule.flag(container) }
      await privacyOf(container).addEvent("retention_run", "system", null, {
        rule: rule.name,
        ...counts,
      })
      logger.info(`Retention ${rule.name}: ${JSON.stringify(counts)}`)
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
