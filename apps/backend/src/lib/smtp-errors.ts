import { SendError } from "./send-error"

/** The fields nodemailer 10.6.7 puts on its errors (dist/esm/errors.js and smtp-connection/index.js). */
type SmtpError = {
  code?: string
  /** The system's own code, when nodemailer replaced it, e.g. ECONNREFUSED */
  originalCode?: string
  responseCode?: number
  command?: string
  timeoutType?: string
}

/** Problems from before the connection was ready, so nothing can have been sent. */
const NEVER_CONNECTED = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "ENOTFOUND"])
const TOO_EARLY = new Set(["CONNECT_TIMEOUT", "GREETING_TIMEOUT", "UPGRADE_TIMEOUT"])

/** Turns an error from the mail server or the connection into a SendError. Never keeps the server's text. */
export function smtpSendError(error: unknown): SendError {
  const { code, originalCode, responseCode, command, timeoutType } = (error ?? {}) as SmtpError
  // The server answered "no", so the message certainly did not go out
  if (responseCode) {
    if (responseCode < 500) return new SendError("temporary")
    if (code === "EAUTH") return new SendError("not_set_up")
    return new SendError(command === "RCPT TO" ? "invalid_recipient" : "rejected")
  }
  if (code === "EAUTH") return new SendError("not_set_up")
  if (code === "EENVELOPE") return new SendError("invalid_recipient")
  if (
    code === "EDNS" ||
    NEVER_CONNECTED.has(originalCode ?? "") ||
    TOO_EARLY.has(timeoutType ?? "")
  ) {
    return new SendError("temporary")
  }
  return new SendError("unknown")
}
