import { expect, it } from "vitest"

import { amountInWords } from "../words"

it("OP-03: amounts in words, in lakh and crore", () => {
  const cases: [number, string][] = [
    [0, "Rupees Zero Only"],
    [1, "Rupees Zero and One Paise Only"],
    [100, "Rupees One Only"],
    [21_50, "Rupees Twenty-One and Fifty Paise Only"],
    [100_00, "Rupees One Hundred Only"],
    [999_99, "Rupees Nine Hundred Ninety-Nine and Ninety-Nine Paise Only"],
    [1_000_00, "Rupees One Thousand Only"],
    [10_019_00, "Rupees Ten Thousand Nineteen Only"],
    [99_999_00, "Rupees Ninety-Nine Thousand Nine Hundred Ninety-Nine Only"],
    [1_00_000_00, "Rupees One Lakh Only"],
    [
      1_24_999_05,
      "Rupees One Lakh Twenty-Four Thousand Nine Hundred Ninety-Nine and Five Paise Only",
    ],
    [20_00_300_00, "Rupees Twenty Lakh Three Hundred Only"],
    [1_00_00_000_00, "Rupees One Crore Only"],
    [
      123_45_67_890_00,
      "Rupees One Hundred Twenty-Three Crore Forty-Five Lakh Sixty-Seven Thousand Eight Hundred Ninety Only",
    ],
  ]
  for (const [paise, words] of cases) expect(amountInWords(paise)).toBe(words)
  expect(() => amountInWords(-1)).toThrow()
  expect(() => amountInWords(1.5)).toThrow()
})
