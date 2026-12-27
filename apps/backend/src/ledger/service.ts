/**
 * The one way into the ledger (Task 7.1; PRD §10, §11, §18; rule 5; T36; ADR 0034). Rows are only ever added. What a payment still holds
 * (`payment_balance`) changes in the same step as the row, so every function takes the caller's transaction.
 */
import { MedusaError } from "@medusajs/framework/utils"

import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertPaise, type Paise } from "../lib/money"
import {
  cashPayment,
  creditPayment,
  DIRECTIONS,
  REVERSIBLE,
  type Direction,
  type LedgerType,
} from "./types"

/** Who caused the row. A webhook, a job and a customer count as the system */
export type By = { user: string } | "system"

export type Entry = {
  type: LedgerType
  /** Only for an adjustment; every other type has its own */
  direction?: Direction
  amountPaise: Paise
  orderId?: string | null
  paymentId?: string | null
  refundId?: string | null
  customerId?: string | null
  /** Counts once per type */
  reference: string
  by?: By
  reason?: string | null
  correlationId?: string | null
  occurredAt: Date
  /** Only for issued store credit */
  expiresAt?: Date | null
}

/** More would go back than came in. Nothing was changed. */
export class TooMuchBack extends Error {
  override name = "TooMuchBack"
  constructor(readonly paymentId: string) {
    super(`More than was paid can't go back (payment ${paymentId})`)
  }
}

/** The customer hasn't got so much store credit. Nothing was changed. */
export class TooMuchCredit extends Error {
  override name = "TooMuchCredit"
  constructor() {
    super("More store credit than there is can't be used")
  }
}

type Move = { paymentId: string; amountPaise: Paise }

/** Adds the row. False: this movement was there already, and nothing was changed. */
async function add(
  sql: Sql,
  entry: Entry & { reverses?: string; opposite?: boolean },
): Promise<boolean> {
  const { by = "system" } = entry
  const usual = DIRECTIONS[entry.type] ?? entry.direction
  if (!usual) throw new Error("An adjustment needs a direction")
  const direction = entry.opposite ? (usual === "+" ? "-" : "+") : usual
  const rows = await sql(
    `insert into money_ledger (id, type, direction, amount_paise, order_id, payment_id, refund_id, customer_id, reference, created_by,
       created_by_id, reason, correlation_id, reverses, occurred_at, expires_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict (type, reference) do nothing returning id`,
    [
      letterId("mled"),
      entry.type,
      direction,
      assertPaise(entry.amountPaise),
      entry.orderId ?? null,
      entry.paymentId ?? null,
      entry.refundId ?? null,
      entry.customerId ?? null,
      entry.reference,
      by === "system" ? "system" : "user",
      by === "system" ? null : by.user,
      entry.reason ?? null,
      entry.correlationId ?? null,
      entry.reverses ?? null,
      entry.occurredAt,
      entry.expiresAt ?? null,
    ],
  )
  return rows.length > 0
}

/** Changes the balance of a payment. The database refuses too much, whoever asks at the same moment. */
async function change(sql: Sql, { paymentId, amountPaise }: Move, set: string): Promise<void> {
  const amount = assertPaise(amountPaise)
  if (amount <= 0) throw new Error("An amount must be more than zero")
  try {
    const rows = await sql(
      `update payment_balance set ${set}, updated_at = now() where payment_id = ? returning payment_id`,
      [...set.matchAll(/\?/g)].map(() => amount as string | number).concat(paymentId),
    )
    if (rows.length === 0) throw new Error(`Payment ${paymentId} isn't in the ledger`)
  } catch (error) {
    if ((error as { constraint?: string }).constraint === "payment_balance_not_more") {
      throw new TooMuchBack(paymentId)
    }
    throw error
  }
}

async function open(
  sql: Sql,
  { paymentId, amountPaise }: Move,
  orderId: string | null,
): Promise<void> {
  await sql(
    `insert into payment_balance (payment_id, order_id, captured_paise) values (?, ?, ?) on conflict (payment_id) do nothing`,
    [paymentId, orderId, assertPaise(amountPaise)],
  )
}

type Plain = Exclude<
  LedgerType,
  "payment_captured" | "cod_receivable" | "refund" | "store_credit_issued" | "store_credit_used"
>

/** Changes what a customer has as credit. The database refuses to use more than there is, whoever asks at the same moment. */
async function changeCredit(
  sql: Sql,
  customerId: string,
  amountPaise: Paise,
  what: "issued" | "used",
): Promise<void> {
  const amount = assertPaise(amountPaise)
  try {
    if (what === "issued") {
      await sql(
        `insert into store_credit_account (customer_id, issued_paise) values (?, ?)
         on conflict (customer_id) do update set issued_paise = store_credit_account.issued_paise + excluded.issued_paise, updated_at = now()`,
        [customerId, amount],
      )
      return
    }
    const rows = await sql(
      "update store_credit_account set used_paise = used_paise + ?, updated_at = now() where customer_id = ? returning customer_id",
      [amount, customerId],
    )
    if (rows.length === 0) throw new TooMuchCredit()
  } catch (error) {
    if ((error as { constraint?: string }).constraint === "store_credit_account_not_more") {
      throw new TooMuchCredit()
    }
    throw error
  }
}

export const LedgerService = {
  /** Fees, charges, remittances, disputes, adjustments: everything that doesn't touch the balance of a payment */
  post: (sql: Sql, entry: Entry & { type: Plain }): Promise<boolean> => add(sql, entry),

  /** Money has arrived at the gateway, for an order or not. */
  async capture(
    sql: Sql,
    entry: Move & {
      orderId: string | null
      occurredAt: Date
      by?: By
      correlationId?: string | null
    },
  ): Promise<boolean> {
    const added = await add(sql, {
      ...entry,
      type: "payment_captured",
      reference: entry.paymentId,
    })
    await open(sql, entry, entry.orderId)
    return added
  },

  /** A cash order was delivered: the courier has this money for us. */
  async cashCollected(
    sql: Sql,
    entry: { orderId: string; amountPaise: Paise; occurredAt: Date },
  ): Promise<boolean> {
    const paymentId = cashPayment(entry.orderId)
    const added = await add(sql, {
      ...entry,
      type: "cod_receivable",
      paymentId,
      reference: entry.orderId,
    })
    await open(sql, { ...entry, paymentId }, entry.orderId)
    return added
  },

  /** A refund starts: from now on nobody else can give back this part of the payment. Throws `TooMuchBack`. */
  holdRefund: (sql: Sql, move: Move): Promise<void> =>
    change(sql, move, "refund_pending_paise = refund_pending_paise + ?"),

  /** It failed for good, or was given up */
  releaseRefund: (sql: Sql, move: Move): Promise<void> =>
    change(sql, move, "refund_pending_paise = refund_pending_paise - ?"),

  /** A bank disputes this part of the payment: until that is decided, and when it is lost, it can't go back another way. */
  holdDispute: (sql: Sql, move: Move): Promise<void> =>
    change(sql, move, "disputed_paise = disputed_paise + ?"),
  releaseDispute: (sql: Sql, move: Move): Promise<void> =>
    change(sql, move, "disputed_paise = disputed_paise - ?"),

  /** The money has gone back. `held`: it was set aside with `holdRefund` before. */
  async refunded(
    sql: Sql,
    { held, ...entry }: Omit<Entry, "type" | "direction"> & { paymentId: string; held: boolean },
  ): Promise<boolean> {
    if (!(await add(sql, { ...entry, type: "refund" }))) return false
    const set = "refunded_paise = refunded_paise + ?"
    await change(sql, entry, held ? `${set}, refund_pending_paise = refund_pending_paise - ?` : set)
    return true
  },

  /** Store credit for the customer. With a payment, it counts as given back from it. */
  async issueCredit(
    sql: Sql,
    entry: Omit<Entry, "type" | "direction"> & { customerId: string },
  ): Promise<boolean> {
    if (!(await add(sql, { ...entry, type: "store_credit_issued" }))) return false
    const { paymentId, amountPaise } = entry
    if (paymentId) {
      await change(sql, { paymentId, amountPaise }, "credited_paise = credited_paise + ?")
    }
    await changeCredit(sql, entry.customerId, amountPaise, "issued")
    return true
  },

  /** An order is paid with store credit. From then on it is a payment like any other: what goes back is limited to it. */
  async useCredit(
    sql: Sql,
    entry: { customerId: string; orderId: string; amountPaise: Paise; occurredAt: Date },
  ): Promise<boolean> {
    const paymentId = creditPayment(entry.orderId)
    const added = await add(sql, {
      ...entry,
      type: "store_credit_used",
      paymentId,
      reference: entry.orderId,
    })
    if (!added) return false
    await changeCredit(sql, entry.customerId, entry.amountPaise, "used")
    await open(sql, { ...entry, paymentId }, entry.orderId)
    return true
  },

  /** Credit that nobody can use any more: it has expired, or the account was deleted */
  async endCredit(
    sql: Sql,
    entry: { customerId: string; amountPaise: Paise; reference: string; reason: string },
  ): Promise<boolean> {
    const added = await add(sql, { ...entry, type: "store_credit_used", occurredAt: new Date() })
    if (added) await changeCredit(sql, entry.customerId, entry.amountPaise, "used")
    return added
  },

  /** Takes back a wrong row with one the other way. Null for an unknown row, false when it was done before. */
  async reverse(
    sql: Sql,
    id: string,
    { by, reason }: { by: By; reason: string },
  ): Promise<boolean | null> {
    type Row = Required<Pick<Entry, "orderId" | "paymentId" | "refundId" | "customerId">> & {
      type: LedgerType
      direction: Direction
      amountPaise: Paise
      reverses: string | null
    }
    const [row] = await sql<Row>(
      `select type, direction, amount_paise::float8 as "amountPaise", order_id as "orderId", payment_id as "paymentId",
         refund_id as "refundId", customer_id as "customerId", reverses from money_ledger where id = ?`,
      [id],
    )
    if (!row) return null
    if (row.reverses || !(REVERSIBLE as readonly string[]).includes(row.type)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This row can't be taken back. Please write an adjustment with the reason.",
      )
    }
    return add(sql, {
      ...row,
      opposite: true,
      reverses: id,
      reference: `reverses:${id}`,
      by,
      reason,
      occurredAt: new Date(),
    })
  },
}

export type PaymentBalance = {
  paymentId: string
  orderId: string | null
  captured: Paise
  pending: Paise
  refunded: Paise
  credited: Paise
  /** Set aside for a dispute, or lost in one */
  disputed: Paise
}
/** `lock`: nobody else can change it until the end of the transaction */
export async function balanceOf(
  sql: Sql,
  paymentId: string,
  { lock = false } = {},
): Promise<PaymentBalance | undefined> {
  const [row] = await sql<PaymentBalance>(
    `select payment_id as "paymentId", order_id as "orderId", captured_paise::float8 as captured, refund_pending_paise::float8 as pending,
       refunded_paise::float8 as refunded, credited_paise::float8 as credited, disputed_paise::float8 as disputed from payment_balance where payment_id = ?${lock ? " for update" : ""}`,
    [paymentId],
  )
  return row
}
/** What can still go back */
export const leftOf = (balance: PaymentBalance): Paise =>
  balance.captured - balance.pending - balance.refunded - balance.credited - balance.disputed
