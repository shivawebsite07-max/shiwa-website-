"use client"

import { cancelOrder } from "@lib/data/orders"
import { Text } from "@modules/common/components/ui"
import { useActionState, useState } from "react"

const REASONS = {
  "": "I'd rather not say",
  changed_mind: "I changed my mind",
  wrong_order: "I ordered something wrong",
  too_slow: "The delivery takes too long",
  other: "Something else",
}

/** Until the order is packed (OP-04). Two presses, no persuading, and nobody has to give a reason. Design: Phase 13. */
export default function CancelOrder({ orderId, paid }: { orderId: string; paid: boolean }) {
  const [asked, ask] = useState(false)
  const [{ error }, cancel, pending] = useActionState(cancelOrder, { error: null })
  return (
    <div className="flex flex-col items-start gap-3" data-testid="cancel-order">
      {asked ? (
        <form action={cancel} className="flex flex-col items-start gap-3">
          <input type="hidden" name="order_id" value={orderId} />
          <Text>
            Cancel the whole order?{" "}
            {paid
              ? "You get your full payment back, usually within 5 to 7 working days."
              : "Nothing was paid, so there is nothing to refund."}
          </Text>
          <label className="flex flex-col gap-1">
            Reason (optional)
            <select name="reason" className="h-12 px-3 rounded-md border border-ui-border-base">
              {Object.entries(REASONS).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              className="h-12 px-6 rounded-md border border-ui-border-base disabled:opacity-50"
              disabled={pending}
            >
              Cancel order
            </button>
            <button
              type="button"
              className="h-12 px-6 rounded-md border border-ui-border-base"
              onClick={() => ask(false)}
            >
              Keep order
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="h-12 px-6 rounded-md border border-ui-border-base"
          onClick={() => ask(true)}
        >
          Cancel order
        </button>
      )}
      <p role="status" aria-live="polite" data-testid="cancel-answer">
        {error}
      </p>
    </div>
  )
}
