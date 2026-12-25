import { describe, expect, it } from "vitest"

import { errorNote } from "../error-note"

/** As the driver of the database makes them: the statement with its values, then what the database said */
const databaseError = (said: string, more: object) =>
  Object.assign(
    new Error(
      `insert into "order_address" ("first_name", "address_1") values ('Asha - Rani', '12, Test Road') returning "id" - ${said}`,
    ),
    more,
  )

describe("errorNote (rule 10)", () => {
  it("never repeats a statement with the values of a customer", () => {
    const text = 'duplicate key value violates unique constraint "order_address_pkey"'
    const note = errorNote(
      databaseError(text, {
        code: "23505",
        table: "order_address",
        constraint: "order_address_pkey",
      }),
    )
    expect(note).toBe("Error of the database (23505, order_address, order_address_pkey)")
  })

  it("keeps the sentence of one of our own triggers", () => {
    const text = "a checkout_hold that is paid can not be closed"
    expect(errorNote(databaseError(text, { code: "P0001" }))).toBe(
      "Error of the database (P0001): a checkout_hold that is paid can not be closed",
    )
  })

  it("notices a statement also without a code, and other wordings of it", () => {
    for (const text of [
      "insert into x values ('Asha')",
      `update "cart" set "email" = 'asha@example.com' where id = 1 - boom`,
      `select "first_name"\n from "cart_address" where "phone" = 'Asha' - boom`,
      `delete from cart_address where first_name = 'Asha'`,
      "syntax error in: values ('Asha')",
    ]) {
      expect(errorNote(new Error(text))).toBe("Error of the database (no code)")
      expect(errorNote({ message: text })).toBe("Error of the database (no code)")
      expect(errorNote(text)).toBe("Error of the database (no code)")
    }
  })

  it("a value that looks like a code or a table can't bring text in", () => {
    const odd = { code: "12, Test Road", table: "x' y", constraint: 5 }
    expect(errorNote(databaseError("boom", odd))).toBe("Error of the database (no code)")
    expect(errorNote(databaseError("select 'Asha' from x", { code: "P0001" }))).not.toContain(
      "Asha",
    )
  })

  it("keeps our own words and hides what looks like a person's", () => {
    expect(errorNote(new Error("Hold hold_x is closed, but it was paid"))).toBe(
      "Error: Hold hold_x is closed, but it was paid",
    )
    class LockBusy extends Error {
      override name = "LockBusy"
    }
    expect(errorNote(new LockBusy("No lock on item"))).toBe("LockBusy: No lock on item")
    expect(errorNote(new Error("asha@example.com and 9876543210"))).not.toMatch(/asha@|9876543210/)
    expect(errorNote("the power went out")).toBe("Error: the power went out")
    expect(errorNote(null)).toBe("Error")
    expect(errorNote(new Error("x".repeat(900))).length).toBeLessThanOrEqual(300)
  })
})
