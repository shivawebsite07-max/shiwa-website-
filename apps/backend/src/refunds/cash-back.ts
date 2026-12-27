/**
 * Money back for a cash order (Task 7.3; PRD §11 "COD money back"; ADR 0036). Once the refund is approved, the customer chooses: store credit,
 * which is there at once, or UPI or bank, which the owner sends by hand. Razorpay can't do it: it never had this money.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { balanceOf, LedgerService, TooMuchBack } from "../ledger/service"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { formatINR } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import {
  accountCheck,
  accountState,
  deleteAccount,
  openAccount,
  saveAccount,
  type Account,
} from "./payout-account"
import { refundById, settleCredit, type RefundRow } from "./requests"

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

/** What the customer sees of the refunds of an order. Refused ones and who approved them aren't their business. */
export async function moneyBackOf(sql: Sql, orderId: string) {
  const rows = await sql<{ id: string }>(
    "select id from refund_request where order_id = ? and status <> 'rejected' order by created_at, part_of nulls first, id",
    [orderId],
  )
  return Promise.all(
    rows.map(async ({ id }) => {
      const row = (await refundById(sql, id)) as RefundRow
      const account = await accountState(sql, id)
      const choose = row.provider === "cash" && row.status === "approved" && !account?.checked
      return {
        id,
        amount_paise: row.amountPaise,
        state:
          row.status === "requested"
            ? ("being_checked" as const)
            : row.status === "completed"
              ? ("done" as const)
              : choose && !row.way
                ? ("choose" as const)
                : ("on_its_way" as const),
        way: row.way,
        /** Store credit first: it is there at once (RX-05) */
        choices: choose ? (["store_credit", "upi", "bank"] as const) : [],
        account: account?.masked ?? null,
      }
    }),
  )
}

export type Choice = { way: "store_credit"; customerId: string } | Account

/** Locks a refund and checks that it is one of a cash order that still waits for its money. Null: there is no such refund. */
async function waiting(sql: Sql, id: string): Promise<RefundRow | null> {
  const seen = await refundById(sql, id)
  if (!seen) return null
  await balanceOf(sql, seen.paymentId, { lock: true })
  const row = (await refundById(sql, id, { lock: true })) as RefundRow
  if (row.provider !== "cash") throw refuse("This refund goes back the way it was paid.")
  return row
}

/** The customer has chosen. The same choice again changes nothing. Null: this order has no such refund. */
export async function chooseMoneyBack(
  container: MedusaContainer,
  { orderId, refundId }: { orderId: string; refundId: string },
  choice: Choice,
): Promise<boolean | null> {
  const tell = await inTransaction(container, async (sql) => {
    // First whether it is theirs: about other refunds they learn nothing
    if ((await refundById(sql, refundId))?.orderId !== orderId) return null
    const row = (await waiting(sql, refundId)) as RefundRow
    if (row.status === "completed") {
      if (row.way === choice.way) return false
      throw refuse("This money has gone back already.")
    }
    if (row.status !== "approved") throw refuse("We are still checking this refund.")
    if ((await accountState(sql, refundId))?.checked) {
      throw refuse("We are sending your money already. Please contact us if something is wrong.")
    }
    const creditTo = choice.way === "store_credit" ? choice.customerId : null
    await sql(
      "update refund_request set way = ?, credit_customer_id = ?, updated_at = now() where id = ?",
      [choice.way, creditTo, refundId],
    )
    if (choice.way === "store_credit") {
      await deleteAccount(sql, refundId)
      await settleCredit(sql, (await refundById(sql, refundId)) as RefundRow)
      return false
    }
    await saveAccount(sql, refundId, choice)
    return row
  })
  if (tell === null) return null
  if (tell) {
    await alertOwner(loggerOf(container), {
      severity: "info",
      // One message, however often the customer corrects it. The owner sees the newest one, and must have seen it before paying
      key: `refund:account:${refundId}`,
      title: `Please send ${formatINR(tell.amountPaise)} back to a customer who paid in cash`,
      details: `Refund ${refundId}. The customer has given an account. Please compare its name with the buyer's, send the money and enter the bank's number (runbook 9).`,
    })
  }
  return true
}

/** The account in full, for the owner alone. Null: unknown refund, or no account (any more). */
export async function showAccount(container: MedusaContainer, refundId: string, by: string) {
  const sql = sqlFrom(container)
  const account = await openAccount(sql, refundId, by)
  if (!account) return null
  loggerOf(container).info(`The account of refund ${refundId} was shown to ${by}`)
  return {
    ...account,
    checked: (await accountState(sql, refundId))?.checked ?? false,
    /** Null: nobody has asked the bank. Compare the names yourself */
    name_at_bank: (await accountCheck()?.nameAtBank(account)) ?? null,
  }
}

/**
 * The owner has compared the names. `matches` false: the account is deleted, and the customer must enter another one. Null: unknown refund.
 */
export const checkAccount = (
  container: MedusaContainer,
  refundId: string,
  { matches, by }: { matches: boolean; by: string },
): Promise<true | null> =>
  inTransaction(container, async (sql) => {
    const row = await waiting(sql, refundId)
    if (!row) return null
    const account = await accountState(sql, refundId)
    if (!account || row.status !== "approved") throw refuse("There is no account to check.")
    if (matches) {
      const [seen] = await sql<{ by: string | null }>(
        "select shown_by as by from payout_account where refund_request_id = ?",
        [refundId],
      )
      // The customer may have entered another account since somebody has looked
      if (seen?.by !== by) throw refuse("Please open the account first and compare the names.")
      await sql(
        `update payout_account set checked_by = coalesce(checked_by, ?), checked_at = coalesce(checked_at, now()), updated_at = now()
         where refund_request_id = ?`,
        [by, refundId],
      )
    } else {
      await deleteAccount(sql, refundId)
      await sql("update refund_request set way = null, updated_at = now() where id = ?", [refundId])
    }
    return true
  })

/**
 * The owner has sent the money by UPI or bank transfer and enters the bank's number (UTR). In one step: the ledger, the end of the refund, and the
 * customer's account is deleted. The same number again changes nothing. Null: unknown refund.
 */
export const recordPayout = (
  container: MedusaContainer,
  refundId: string,
  { utr, by }: { utr: string; by: string },
): Promise<true | null> =>
  inTransaction(container, async (sql) => {
    const row = await waiting(sql, refundId)
    if (!row) return null
    if (row.status === "completed") {
      const [same] = await sql("select 1 from refund_request where id = ? and utr = ?", [
        refundId,
        utr,
      ])
      if (same) return true
      throw refuse("This refund was completed before.")
    }
    const [account] = await sql<{ by: string | null; at: Date | null }>(
      "select checked_by as by, checked_at as at from payout_account where refund_request_id = ?",
      [refundId],
    )
    if (row.status !== "approved" || !account?.by) {
      throw refuse("Please check the name of the account first.")
    }
    let added
    try {
      added = await LedgerService.refunded(sql, {
        paymentId: row.paymentId,
        orderId: row.orderId,
        refundId,
        amountPaise: row.amountPaise,
        reference: utr,
        reason: row.reason,
        by: { user: by },
        occurredAt: new Date(),
        held: false,
      })
    } catch (error) {
      if (error instanceof TooMuchBack) throw refuse("There isn't enough left of this payment.")
      throw error
    }
    if (!added) throw refuse("This number was entered for another refund. Please look again.")
    await sql(
      `update refund_request set status = 'completed', done_at = now(), done_by = ?, utr = ?, payout_checked_by = ?, payout_checked_at = ?,
         updated_at = now() where id = ?`,
      [by, utr, account.by, account.at, refundId],
    )
    await deleteAccount(sql, refundId)
    return true
  })
