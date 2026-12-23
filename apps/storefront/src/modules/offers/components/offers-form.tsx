"use client"

import { answerOffers, type OffersState } from "@lib/data/offers"
import { useActionState, useSyncExternalStore } from "react"

const button = "h-12 px-6 rounded-md border border-ui-border-base disabled:opacity-50"
const readToken = () => window.location.hash.slice(1)
const onHashChange = (changed: () => void) => {
  window.addEventListener("hashchange", changed)
  return () => window.removeEventListener("hashchange", changed)
}
const start: OffersState = { saved: null, error: null }

/** Both answers look the same and take one press: no trick towards yes (PRD §16). */
export default function OffersForm() {
  // Known in the browser only
  const token = useSyncExternalStore(onHashChange, readToken, () => null)
  const [state, answer, pending] = useActionState(answerOffers, start)

  if (token === "") {
    return (
      <p data-testid="offers-no-link">Please open this page with the link in our email to you.</p>
    )
  }
  return (
    <form action={answer} className="flex flex-col gap-6">
      <p>
        May we send new arrivals and offers to your email address? You can change your answer here
        at any time. Messages about your orders are sent in any case.
      </p>
      <input type="hidden" name="token" value={token ?? ""} />
      <div className="flex flex-wrap gap-4">
        <button name="answer" value="yes" className={button} disabled={!token || pending}>
          Yes, send me offers
        </button>
        <button name="answer" value="no" className={button} disabled={!token || pending}>
          No, don&apos;t send offers
        </button>
      </div>
      <p role="status" aria-live="polite" data-testid="offers-answer">
        {state.error}
        {state.saved === "yes" && "Saved. We will send you new arrivals and offers."}
        {state.saved === "no" && "Saved. We won't send you offers."}
      </p>
    </form>
  )
}
