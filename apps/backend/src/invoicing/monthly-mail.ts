/**
 * Sends the accountant the GST files of last month (Task 8.2; AD-05). Off until the owner enters an address and switches it on. The sheets hold numbers
 * and amounts only, so they may go by email.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { EmailSender, smtpConfig } from "../lib/email"
import { errorNote } from "../lib/error-note"
import { letterId } from "../lib/letter-id"
import { alertOwner } from "../lib/owner-alerts"
import { getSetting } from "../settings"
import { monthBefore, sheetFileName, SHEET_NAMES, SHEETS } from "./exports"

const TELL_AFTER = 5
/** On the 1st a refund of last night may still get its credit note */
const FIRST_DAY = 2
const dayInIndia = (now: Date): number => new Date(now.getTime() + 330 * 60_000).getUTCDate()

type Sender = Pick<EmailSender, "send">
/**
 * Every hour. Sends each month once, and one that failed until the next month was due is sent before it. Returns the months that were sent. If the server
 * stops between sending and writing that down, that month comes twice: rather twice than never.
 */
export async function sendMonthlyFiles(
  container: MedusaContainer,
  now = new Date(),
  sender: Sender = new EmailSender(smtpConfig(process.env)),
): Promise<string[]> {
  const { send_monthly_files: isOn, accountant_email: to } = await getSetting(container, "invoice")
  if (!isOn || to === "" || dayInIndia(now) < FIRST_DAY) return []
  const month = monthBefore(now)
  const older = await sqlFrom(container)<{ month: string }>(
    "select month from gst_month_mail where sent_at is null and month < ? order by month",
    [month],
  )
  const sent: string[] = []
  for (const one of [...older.map((row) => row.month), month]) {
    if (await sendMonth(container, { month: one, to, now, sender })) sent.push(one)
  }
  return sent
}

async function sendMonth(
  container: MedusaContainer,
  { month, to, now, sender }: { month: string; to: string; now: Date; sender: Sender },
): Promise<boolean> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const [mine] = await sql<{ id: string; tries: number }>(
    `insert into gst_month_mail as m (id, month, tries, next_try_at) values (?, ?, 1, ?::timestamptz + interval '1 hour')
     on conflict (month) where deleted_at is null do update set tries = m.tries + 1, next_try_at = excluded.next_try_at + least(m.tries, 23) * interval '1 hour', updated_at = now()
       where m.sent_at is null and m.next_try_at <= ?::timestamptz returning id, tries`,
    [letterId("gstm"), month, now, now],
  )
  if (!mine) return false
  try {
    const attachments = []
    for (const name of SHEET_NAMES) {
      attachments.push({
        filename: sheetFileName(name, month),
        content: Buffer.from(await SHEETS[name](sql, month)),
        contentType: "text/csv",
      })
    }
    const { accepted } = await sender.send({
      to,
      subject: `Shiva Jewel: GST files for ${month}`,
      text: [
        `Here are the GST files of Shiva Jewel for ${month}: invoices, credit notes, sales by state and rate, sales above 1 lakh to other states, HSN summary, document numbers and refunds.`,
        "The files hold numbers and amounts, but no names or addresses of customers.",
        "This email is sent by the shop by itself, once a month.",
      ].join("\n\n"),
      attachments,
    })
    if (accepted === 0) throw new Error("The mail server took no address")
    await sql("update gst_month_mail set sent_at = now(), updated_at = now() where id = ?", [
      mine.id,
    ])
    logger.info(`GST files of ${month} sent to the accountant`)
    return true
  } catch (error) {
    logger.error(`GST files of ${month} not sent: ${errorNote(error)}`)
    if (mine.tries >= TELL_AFTER) {
      await alertOwner(logger, {
        severity: "warning",
        key: `gst-month:${month}`,
        title: "The accountant hasn't got the GST files",
        details: `The email for ${month} failed ${mine.tries} times. Please check the address in Shop settings, or download the files in admin under GST invoices and send them yourself.`,
      })
    }
    return false
  }
}
