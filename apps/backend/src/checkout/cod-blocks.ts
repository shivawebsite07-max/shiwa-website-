/** Customers and phone numbers that staff blocked for cash on delivery (Task 5.4; CO-07). */
import { MedusaError } from "@medusajs/framework/utils"

import type { Sql } from "../lib/db"
import { maskEmail } from "../lib/email"
import { letterId } from "../lib/letter-id"
import { maskPhone, parseIndianMobile } from "../lib/phone"
import { phoneHash } from "./signals"

export type CodBlock = {
  id: string
  /** Masked: "98******10" or "pr***@example.com" */
  label: string
  reason: string
  created_by: string
  created_at: Date
  lifted_by: string | null
  lifted_at: Date | null
}

const refuse = (text: string) => new MedusaError(MedusaError.Types.INVALID_DATA, text)

/** `who`: a mobile number, or the email of a customer's account */
export async function addCodBlock(
  sql: Sql,
  who: string,
  reason: string,
  staffId: string,
): Promise<void> {
  let customerId: string | null = null
  let phone: string | null = null
  let label: string
  if (who.includes("@")) {
    const [customer] = await sql<{ id: string }>(
      "select id from customer where lower(email) = ? and has_account and deleted_at is null",
      [who.trim().toLowerCase()],
    )
    if (!customer) {
      throw refuse("No customer has an account with this email. Block the mobile number instead.")
    }
    customerId = customer.id
    label = maskEmail(who.trim())
  } else {
    phone = parseIndianMobile(who)
    if (!phone)
      throw refuse("Enter a 10-digit mobile number, or the email of a customer's account.")
    label = maskPhone(phone)
  }
  const added = await sql(
    `insert into cod_block (id, customer_id, phone_hash, label, reason, created_by)
     values (?, ?, ?, ?, ?, ?) on conflict do nothing returning id`,
    [letterId("cblk"), customerId, phone && phoneHash(phone), label, reason, staffId],
  )
  if (!added.length) throw refuse("Cash on delivery is already blocked here.")
}

export async function liftCodBlock(sql: Sql, id: string, staffId: string): Promise<void> {
  const lifted = await sql(
    `update cod_block set lifted_at = now(), lifted_by = ?, updated_at = now()
     where id = ? and lifted_at is null returning id`,
    [staffId, id],
  )
  if (!lifted.length) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Block was not found")
}

/** The active ones first, then the newest */
export const listCodBlocks = (sql: Sql): Promise<CodBlock[]> =>
  sql<CodBlock>(
    `select id, label, reason, created_by, created_at, lifted_by, lifted_at from cod_block
     order by lifted_at is not null, created_at desc limit 200`,
  )

/** What is known about a buyer: by the account they are logged in with, and by phone number */
export async function codHistory(
  sql: Sql,
  customerId: string | null,
  phones: string[],
): Promise<{ cod_blocked: boolean; refusals: number }> {
  const hashes = phones.map(phoneHash)
  const [found] = await sql<{ cod_blocked: boolean; refusals: number }>(
    `select exists (select 1 from cod_block
         where lifted_at is null and (customer_id = ? or phone_hash = any(?))) as cod_blocked,
       (select count(*) from cod_refusal where customer_id = ? or phone_hash = any(?))::int as refusals`,
    [customerId, hashes, customerId, hashes],
  )
  return found ?? { cod_blocked: false, refusals: 0 }
}
