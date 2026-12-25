/** Something the customer can't do now, with the answer for their browser. Not an error of the shop. `src/api/middlewares.ts` sends it. */
export class Refusal extends Error {
  override name = "Refusal"
  constructor(
    readonly status: 400 | 404 | 409 | 429 | 503,
    readonly body: { type: string; message: string } & Record<string, unknown>,
  ) {
    super(body.message)
  }
}

/** Somebody else was faster to the lock. Never "sold out" (ADR 0024, 2.3). */
export const tryAgain = (): Refusal =>
  new Refusal(409, {
    type: "busy",
    message: "Many people are buying right now. Nothing was charged. Please try again.",
  })

/** The cart is being changed in another tab, or a payment for it is just starting. */
export const cartBusy = (): Refusal =>
  new Refusal(409, {
    type: "busy",
    message: "Your cart was being changed at this moment. Please try again.",
  })
