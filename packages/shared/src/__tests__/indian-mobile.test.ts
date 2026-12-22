import { expect, it } from "vitest"

import { parseIndianMobile } from "../phone"

it.each([
  "9812345610",
  "98123 45610",
  "+91 98123-45610",
  "+919812345610",
  "919812345610",
  "09812345610",
  "00919812345610",
  " (+91) 98123.45610 ",
])("reads %s", (typed) => expect(parseIndianMobile(typed)).toBe("+919812345610"))

it.each([
  ["a landline", "01123456789"],
  ["starts with 5", "5812345610"],
  ["9 digits", "981234561"],
  ["11 digits", "98123456101"],
  ["an American number", "+1 981 234 5610"],
  ["a British number", "+44 7911 123456"],
  ["a Pakistani number", "+92 301 2345678"],
  ["letters", "98123abc45610"],
  ["other digits", "९८१२३४५६१०"],
  ["two numbers", "9812345610,9812345611"],
  ["nothing", ""],
])("refuses %s", (_what, typed) => expect(parseIndianMobile(typed)).toBeNull())
