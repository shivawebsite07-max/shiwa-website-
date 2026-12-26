export const CART_UPDATED_EVENT = "medusa:cart-updated"

/** The shop itself can't be reached, for example without internet: a server action throws only then */
export const NOT_REACHED = { error: "Something went wrong. Please try again." }

/** Lets client-loaded cart UI refresh after a mutation on statically rendered pages. */
export const notifyCartUpdated = () => {
  window.dispatchEvent(new Event(CART_UPDATED_EVENT))
}
