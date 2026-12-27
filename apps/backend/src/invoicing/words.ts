/** An amount in words, as Indian invoices write it (Task 8.1): "Rupees One Lakh Twenty-Four Thousand Nine Hundred Ninety-Nine and Fifty Paise Only". */
import { assertPaise, MoneyError, type Paise } from "../lib/money"

const SMALL = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
] as const
const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
] as const

const belowHundred = (n: number): string => {
  const small = SMALL[n]
  if (small) return small
  const ones = n % 10
  return `${TENS[Math.floor(n / 10)]}${ones === 0 ? "" : `-${SMALL[ones]}`}`
}

/** Crore, lakh, thousand, hundred: each is said with a number of its own */
const STEPS = [
  [1_00_00_000, "Crore"],
  [1_00_000, "Lakh"],
  [1_000, "Thousand"],
  [100, "Hundred"],
] as const

function whole(n: number): string {
  if (n === 0) return SMALL[0]
  const words: string[] = []
  let left = n
  for (const [size, name] of STEPS) {
    const count = Math.floor(left / size)
    // Only crores can be a hundred or more: "One Hundred Twenty Crore"
    if (count > 0) words.push(`${count < 100 ? belowHundred(count) : whole(count)} ${name}`)
    left %= size
  }
  if (left > 0) words.push(belowHundred(left))
  return words.join(" ")
}

export function amountInWords(amount: Paise): string {
  if (assertPaise(amount) < 0) throw new MoneyError(`Not an amount for an invoice: ${amount}`)
  const paise = amount % 100
  const rupees = whole((amount - paise) / 100)
  return `Rupees ${rupees}${paise === 0 ? "" : ` and ${belowHundred(paise)} Paise`} Only`
}
