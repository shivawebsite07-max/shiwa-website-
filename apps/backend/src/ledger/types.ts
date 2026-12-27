/** The kinds of rows in the ledger (PRD §11; Task 7.1; ADR 0034). The database has the same table in a CHECK; a test compares the two. */

/**
 * The direction that each kind has. "+": money that is ours or will be, "-": money that leaves us or costs. Two kinds keep their own count:
 * `cod_remitted` takes away from what the courier still owes, and store credit is "+" when the customer gets some. An adjustment goes either way.
 */
export const DIRECTIONS = {
  payment_captured: "+",
  gateway_fee: "-",
  gateway_fee_gst: "-",
  cod_receivable: "+",
  cod_remitted: "-",
  shipping_charge: "-",
  cod_charge: "-",
  refund: "-",
  store_credit_issued: "+",
  store_credit_used: "-",
  adjustment: null,
  dispute_debit: "-",
  dispute_reversal: "+",
} as const

export type LedgerType = keyof typeof DIRECTIONS
export type Direction = "+" | "-"
export const LEDGER_TYPES = Object.keys(DIRECTIONS) as [LedgerType, ...LedgerType[]]

/** Rows that a person may take back with one the other way. The others belong to a payment's balance, and go through a refund or an adjustment. */
export const REVERSIBLE = [
  "gateway_fee",
  "gateway_fee_gst",
  "cod_remitted",
  "shipping_charge",
  "cod_charge",
  "adjustment",
  "dispute_debit",
  "dispute_reversal",
] as const satisfies readonly LedgerType[]

/** Cash that the courier collects is a "payment" too, so the same rules protect it */
export const cashPayment = (orderId: string): string => `cod:${orderId}`
export const isCash = (paymentId: string): boolean => paymentId.startsWith("cod:")
/** So is store credit that was used for an order (Task 7.3) */
export const creditPayment = (orderId: string): string => `credit:${orderId}`
export const isCredit = (paymentId: string): boolean => paymentId.startsWith("credit:")

/** From when on new credit ends. Fixed when it is given, so a changed setting never shortens what somebody has already. 0 days: never. */
export const creditEnds = (days: number, from: Date): Date | null =>
  days === 0 ? null : new Date(from.getTime() + days * 24 * 60 * 60 * 1000)
