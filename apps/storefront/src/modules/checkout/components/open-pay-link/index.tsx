"use client"

import { openPayLink } from "@lib/data/cart"
import { useLinkToken } from "@lib/hooks/use-link-token"
import { useActionState } from "react"

/** A press, not by itself: programs that look at links in messages would open carts otherwise. */
export default function OpenPayLink() {
  const token = useLinkToken()
  const [{ error }, open, pending] = useActionState(openPayLink, { error: null })

  if (token === "") {
    return <p data-testid="pay-no-link">Please open this page with the link in our message.</p>
  }
  return (
    <form action={open} className="flex flex-col items-start gap-6">
      <p>Your pieces, address and delivery are saved. You see the total again before you pay.</p>
      <input type="hidden" name="token" value={token ?? ""} />
      <button
        className="h-12 px-6 rounded-md border border-ui-border-base disabled:opacity-50"
        disabled={!token || pending}
      >
        Continue to payment
      </button>
      <p role="status" aria-live="polite" data-testid="pay-link-answer">
        {error}
      </p>
    </form>
  )
}
