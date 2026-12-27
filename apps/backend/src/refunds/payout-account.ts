/**
 * Where the money of a cash order goes back (Task 7.3; PRD §11, §19; decision 10; ADR 0036): a UPI ID or a bank account that the customer types into
 * our own form, never into a chat. Encrypted with DATA_ENCRYPTION_KEY and tied to its refund, shown only in part, and deleted as soon as the
 * money is sent.
 */
import { z } from "@medusajs/framework/zod"

import type { Sql } from "../lib/db"
import { requireEnv } from "../lib/env"
import { letterId } from "../lib/letter-id"
import { seal, unseal } from "../lib/seal"

const PURPOSE = "payout-account"
const key = (): string => requireEnv(process.env, "DATA_ENCRYPTION_KEY")

const plain = (typed: string) => typed.replace(/[\s-]/g, "")
/** As the bank knows it. The owner compares it with the buyer's name */
const name = z
  .string()
  .trim()
  .min(3, "must be the full name of the account's owner")
  .max(100)
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’&-]*$/u, "may only have letters")

export const upiSchema = z.strictObject({
  way: z.literal("upi"),
  name,
  /** NPCI: name@handle. Whether it exists shows only when the money is sent, or with a paid service */
  upi_id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/, "must look like name@bank"),
})
export const bankSchema = z.strictObject({
  way: z.literal("bank"),
  name,
  account_number: z
    .string()
    .transform(plain)
    .pipe(z.string().regex(/^\d{9,18}$/, "must have 9 to 18 digits")),
  /** Reserve Bank: four letters, a zero, six letters or digits */
  ifsc: z
    .string()
    .transform((typed) => plain(typed).toUpperCase())
    .pipe(
      z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "must look like HDFC0001234, as on the cheque"),
    ),
})
const accountSchema = z.discriminatedUnion("way", [upiSchema, bankSchema])
export type Account = z.output<typeof accountSchema>

/** "asha.k@okaxis" → "as*****@okaxis"; an account keeps its last four digits */
export const maskAccount = (account: Account): string => {
  if (account.way === "bank") {
    return `${account.ifsc.slice(0, 4)} ••••${account.account_number.slice(-4)}`
  }
  const [user = "", handle = ""] = account.upi_id.split("@")
  return `${user.slice(0, user.length > 4 ? 2 : 1)}*****@${handle}`
}

export type AccountState = { kind: "upi" | "bank"; masked: string; checked: boolean }

/** One per refund: a new one takes the place of the old one, and has to be checked again */
export async function saveAccount(sql: Sql, refundId: string, account: Account): Promise<void> {
  await sql(
    `insert into payout_account (id, refund_request_id, kind, sealed, masked) values (?, ?, ?, ?, ?)
     on conflict (refund_request_id) do update set kind = excluded.kind, sealed = excluded.sealed, masked = excluded.masked,
       checked_by = null, checked_at = null, shown_by = null, shown_at = null, updated_at = now()`,
    [
      letterId("payacc"),
      refundId,
      account.way,
      seal(account, refundId, key(), PURPOSE),
      maskAccount(account),
    ],
  )
}

export async function accountState(sql: Sql, refundId: string): Promise<AccountState | null> {
  const [row] = await sql<AccountState>(
    "select kind, masked, checked_at is not null as checked from payout_account where refund_request_id = ?",
    [refundId],
  )
  return row ?? null
}

/** The whole account, for whoever sends the money. Notes who has looked. The caller must have checked that it is the owner. */
export async function openAccount(sql: Sql, refundId: string, by: string): Promise<Account | null> {
  const [row] = await sql<{ sealed: string }>(
    "update payout_account set shown_by = ?, shown_at = now(), updated_at = now() where refund_request_id = ? returning sealed",
    [by, refundId],
  )
  return row ? accountSchema.parse(unseal(row.sealed, refundId, key(), PURPOSE)) : null
}

export const deleteAccount = (sql: Sql, refundId: string) =>
  sql("delete from payout_account where refund_request_id = ?", [refundId])

/** The retention rule: normally the payment itself has deleted it already */
export async function forgetPaidAccounts(sql: Sql): Promise<number> {
  const gone = await sql(
    `delete from payout_account p using refund_request r where r.id = p.refund_request_id
       and (r.status in ('completed', 'rejected') or r.way is null or r.way not in ('upi', 'bank')) returning p.id`,
  )
  return gone.length
}

/**
 * Asks the bank whose account it is ("penny drop"). Today a person compares the names (decision 10), so there is no service behind it. One that is
 * added later fills in `nameAtBank`; the owner still decides.
 */
export type AccountCheck = {
  /** Null: the service couldn't tell */
  nameAtBank: (account: Account) => Promise<string | null>
}
export const accountCheck = (): AccountCheck | null => null
