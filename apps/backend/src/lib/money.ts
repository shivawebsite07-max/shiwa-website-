/**
 * Money helpers (CLAUDE.md rule 1, ADR 0003). The only place where amounts change form.
 *
 * - Our own tables and code use whole **paise** as plain integers (`number`, always a safe integer;
 *   BIGINT in Postgres). ₹1,249.99 is 124999.
 * - Medusa 2.25 keeps amounts in **rupees as decimals** (BigNumber, exact string in `raw.value`).
 *   Convert with `fromMedusaAmount` / `toMedusaAmount` only.
 * - No floating-point arithmetic on money: parsing works on the decimal text, maths uses BigInt.
 *   Anything that is not a whole number of paise throws `MoneyError` instead of being rounded silently.
 */

/** Amount in whole paise (1 rupee = 100 paise). Always a safe integer. */
export type Paise = number

/** Largest amount we accept: Number.MAX_SAFE_INTEGER paise (about ₹90 lakh crore). */
export const MAX_PAISE: Paise = Number.MAX_SAFE_INTEGER

export class MoneyError extends Error {
  override name = "MoneyError"
}

const DECIMAL = /^([+-])?(\d*)(?:\.(\d+))?$/

/** Checks that a value is a whole number of paise within the safe range, and returns it (-0 becomes 0). */
export function assertPaise(value: number): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`Not a whole number of paise in the safe range: ${value}`)
  }
  return value === 0 ? 0 : value
}

/** Parses decimal rupees text ("1249.99", "-5", ".5") into paise. Extra zeros after 2 decimals are fine. */
function decimalTextToPaise(text: string): Paise {
  const match = DECIMAL.exec(text.trim())
  const whole = match?.[2] ?? ""
  const fraction = match?.[3] ?? ""
  if (!match || (whole === "" && fraction === "")) {
    throw new MoneyError(`Not a rupee amount: ${JSON.stringify(text)}`)
  }
  if (/[1-9]/.test(fraction.slice(2))) {
    throw new MoneyError(`More than 2 decimals (part of a paisa): ${JSON.stringify(text)}`)
  }
  const magnitude = BigInt(whole || "0") * 100n + BigInt(fraction.slice(0, 2).padEnd(2, "0"))
  if (magnitude > BigInt(MAX_PAISE)) {
    throw new MoneyError(`Amount too large: ${JSON.stringify(text)}`)
  }
  const paise = Number(magnitude)
  return match[1] === "-" && paise !== 0 ? -paise : paise
}

/**
 * Rupees → paise. Takes text ("1249.99") or a number (1249.99). A number is read through its shortest
 * decimal text, so 0.1 + 0.2 (0.30000000000000004) is refused rather than rounded.
 */
export function toPaise(rupees: string | number): Paise {
  if (typeof rupees === "number") {
    if (!Number.isFinite(rupees)) throw new MoneyError(`Not a finite amount: ${rupees}`)
    return decimalTextToPaise(String(rupees))
  }
  return decimalTextToPaise(rupees)
}

/** Paise → exact rupees text with 2 decimals: 124999 → "1249.99", -5 → "-0.05". */
export function fromPaise(paise: Paise): string {
  const value = BigInt(assertPaise(paise))
  const magnitude = value < 0n ? -value : value
  const whole = (magnitude / 100n).toString()
  const fraction = (magnitude % 100n).toString().padStart(2, "0")
  return `${value < 0n ? "-" : ""}${whole}.${fraction}`
}

/** Indian digit grouping: 12345678 → "1,23,45,678". */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits
  const last3 = digits.slice(-3)
  const rest = digits.slice(0, -3)
  return `${rest.replace(/\B(?=(\d{2})+$)/g, ",")},${last3}`
}

/**
 * Display format (CLAUDE.md rule 12): ₹1,24,999 for whole rupees, ₹1,24,999.50 otherwise, -₹500 for negatives.
 * Pass `alwaysShowPaise` for invoices and tables where every row shows 2 decimals.
 */
export function formatINR(paise: Paise, options: { alwaysShowPaise?: boolean } = {}): string {
  const text = fromPaise(paise)
  const negative = text.startsWith("-")
  const unsigned = negative ? text.slice(1) : text
  const dot = unsigned.indexOf(".") // fromPaise always writes exactly one "."
  const whole = unsigned.slice(0, dot)
  const fraction = unsigned.slice(dot + 1)
  const showPaise = options.alwaysShowPaise === true || fraction !== "00"
  return `${negative ? "-" : ""}₹${groupIndian(whole)}${showPaise ? `.${fraction}` : ""}`
}

/** GST rate in percent (0–100, at most 2 decimals, e.g. 3 or 0.25) → basis points (3% → 300). */
function rateToBasisPoints(ratePercent: number): bigint {
  if (!Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) {
    throw new MoneyError(`GST rate must be between 0 and 100: ${ratePercent}`)
  }
  try {
    // Same rule as paise: at most 2 decimals, so "hundredths of a percent" (3 → 300)
    return BigInt(decimalTextToPaise(String(ratePercent)))
  } catch {
    throw new MoneyError(`GST rate may have at most 2 decimals: ${ratePercent}`)
  }
}

/**
 * GST contained in a tax-inclusive line amount (CLAUDE.md rule 1, ADR 0003):
 *   tax = round(price × rate ÷ (100 + rate)), rounded to the nearest paisa, exact halves away from zero.
 * Worked out with whole numbers only. Negative amounts (credit notes) mirror positive ones.
 */
export function gstFromInclusive(amountPaise: Paise, ratePercent: number): Paise {
  const price = BigInt(assertPaise(amountPaise))
  const basisPoints = rateToBasisPoints(ratePercent)
  const magnitude = price < 0n ? -price : price
  const numerator = magnitude * basisPoints
  const denominator = 10_000n + basisPoints
  let tax = numerator / denominator
  if ((numerator % denominator) * 2n >= denominator) tax += 1n
  return assertPaise(Number(price < 0n ? -tax : tax))
}

/** Splits a tax-inclusive line into taxable value and GST. taxable + tax is always exactly the total. */
export function splitInclusive(
  amountPaise: Paise,
  ratePercent: number,
): { taxable: Paise; tax: Paise; total: Paise } {
  const total = assertPaise(amountPaise)
  const tax = gstFromInclusive(total, ratePercent)
  return { taxable: total - tax, tax, total }
}

/** Two halves that always add up to the amount. An odd paisa goes to the first one (CGST, ADR 0019). */
export function halves(amountPaise: Paise): [Paise, Paise] {
  const second = assertPaise(Math.trunc(assertPaise(amountPaise) / 2))
  return [assertPaise(amountPaise - second), second]
}

/**
 * What Medusa 2.25 gives us for an amount: a number or decimal text in rupees, a raw value object
 * (`{ value: "1249.9900000000000000", precision: 20 }`), or a BigNumber (read through its exact `raw.value`).
 */
export type MedusaAmount =
  | number
  | string
  | { value: string | number; precision?: number }
  | { raw?: { value: string | number } | undefined; numeric?: number }

/** Medusa amount (rupees) → paise. Throws if it is not a whole number of paise. */
export function fromMedusaAmount(amount: MedusaAmount): Paise {
  if (typeof amount === "number" || typeof amount === "string") return toPaise(amount)
  if (amount !== null && typeof amount === "object") {
    if ("raw" in amount && amount.raw !== undefined) return toPaise(String(amount.raw.value))
    if ("numeric" in amount && typeof amount.numeric === "number") return toPaise(amount.numeric)
    if ("value" in amount) return toPaise(String(amount.value))
  }
  throw new MoneyError(`Not a Medusa amount: ${JSON.stringify(amount)}`)
}

/**
 * The same for amounts that Medusa works out with a percentage, which can end in a part of a paisa: rounded to the
 * nearest paisa, exact halves away from zero, like GST.
 */
export function roundMedusaAmount(rupees: string): Paise {
  const text = rupees.trim()
  const [, fraction = ""] = /\.(\d+)$/.exec(text) ?? []
  // Everything after the second decimal is cut off; whatever isn't an amount is still refused
  const paise = decimalTextToPaise(text.slice(0, text.length - fraction.slice(2).length))
  if (!/^\d{2}[5-9]/.test(fraction)) return paise
  return assertPaise(text.startsWith("-") ? paise - 1 : paise + 1)
}

/** Paise → the exact rupee text Medusa accepts as an amount (124999 → "1249.99"). */
export function toMedusaAmount(paise: Paise): string {
  return fromPaise(paise)
}

/**
 * Whole parts of a whole: every exact value (counted in `unit`ths of a paisa) is cut off, and the paise that are
 * missing go to the largest cut-off parts, the first one when they are equal.
 */
function wholeParts(exact: readonly bigint[], unit: bigint, whole: bigint): Paise[] {
  const parts = exact.map((value) => value / unit)
  let missing = whole - parts.reduce((sum, value) => sum + value, 0n)
  const largestFirst = exact
    .map((value, index) => ({ index, rest: value % unit }))
    .sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1))
  for (const { index } of largestFirst) {
    if (missing <= 0n) break
    parts[index] = (parts[index] as bigint) + 1n
    missing -= 1n
  }
  return parts.map((value) => assertPaise(Number(value)))
}

const HAS_DECIMALS = /^(\d+)(?:\.(\d+))?$/

/**
 * Rounds parts of one discount, as Medusa works them out per line ("33.3333…" three times for ₹100), so that together
 * they are exactly the rounded whole: ₹33.34 + ₹33.33 + ₹33.33. A missing paisa goes to the largest cut-off part.
 */
export function roundTogether(rupees: readonly string[]): Paise[] {
  const DIGITS = 30
  const exact = rupees.map((text) => {
    const [, whole = "", fraction = ""] = HAS_DECIMALS.exec(text.trim()) ?? []
    if (whole === "") throw new MoneyError(`Not a rupee amount: ${JSON.stringify(text)}`)
    return BigInt(whole + fraction.slice(0, DIGITS).padEnd(DIGITS, "0"))
  })
  const paisa = 10n ** BigInt(DIGITS - 2)
  const total = exact.reduce((sum, value) => sum + value, 0n)
  return wholeParts(exact, paisa, (total + paisa / 2n) / paisa)
}

/** Shares an amount among lines in proportion to their prices. Exact in total, and no share is above its price. */
export function shareOut(amountPaise: Paise, prices: readonly Paise[]): Paise[] {
  const sum = prices.reduce((total, price) => total + BigInt(assertPaise(price)), 0n)
  const amount = BigInt(assertPaise(amountPaise))
  if (amount < 0n || amount > sum || prices.some((price) => price < 0)) {
    throw new MoneyError(`Can't share ${amountPaise} among ${JSON.stringify(prices)}`)
  }
  if (sum === 0n) return prices.map(() => 0)
  return wholeParts(
    prices.map((price) => amount * BigInt(price)),
    sum,
    amount,
  )
}

/** A percentage of an amount, in hundredths of a percent (500 = 5%), rounded to the nearest paisa. */
export function percentOf(amountPaise: Paise, basisPoints: number): Paise {
  if (assertPaise(amountPaise) < 0 || !Number.isInteger(basisPoints) || basisPoints < 0) {
    throw new MoneyError(`Not a percentage of an amount: ${basisPoints} of ${amountPaise}`)
  }
  return assertPaise(Number((BigInt(amountPaise) * BigInt(basisPoints) + 5_000n) / 10_000n))
}
