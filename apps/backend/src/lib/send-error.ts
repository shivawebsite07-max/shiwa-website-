/**
 * Why a message was not sent (Task 4.1). Every channel turns its own errors into one of these, so the queue knows
 * what to do. The text never holds the receiver, the content or the server's answer (rule 10).
 *
 * "unknown" means the connection broke after we may already have handed the message over. It is never tried
 * again, because the customer could get it twice.
 */
export const SEND_FAILURES = [
  "invalid_recipient",
  "rejected",
  "not_set_up",
  "rate_limited",
  "temporary",
  "unknown",
] as const
export type SendFailure = (typeof SEND_FAILURES)[number]

export class SendError extends Error {
  override name = "SendError"
  constructor(readonly failure: SendFailure) {
    super(`The message was not sent (${failure})`)
  }

  /** Only when the message certainly did not go out and a later try can work. */
  get canRetry(): boolean {
    return this.failure === "temporary" || this.failure === "rate_limited"
  }
}
