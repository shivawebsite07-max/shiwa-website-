/**
 * Encrypts what waits in the queue (Task 4.1). A queued message holds a phone number or email and, for a login, the
 * code itself; Redis saves its data to disk. AES-256-GCM: a changed or swapped text can't be opened.
 *
 * The key is derived from COOKIE_SECRET, so there is no extra secret to keep. Changing that secret only makes the
 * messages waiting at that moment unreadable. What must stay readable for years uses DATA_ENCRYPTION_KEY instead
 * (src/checkout/tax-identity.ts).
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto"

const IV_BYTES = 12
const TAG_BYTES = 16

/** Each purpose has its own key, so a text sealed for one can't be opened for another. */
const keyFrom = (secret: string, purpose: string): Buffer =>
  Buffer.from(hkdfSync("sha256", secret, "", `shiva-jewel/${purpose}/v1`, 32))

/** `belongsTo` (the message's id) is needed again to open it, so one message's text can't be used for another. */
export function seal(
  value: unknown,
  belongsTo: string,
  secret: string,
  purpose = "message-queue",
): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret, purpose), iv)
  cipher.setAAD(Buffer.from(belongsTo))
  const text = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64url")
}

/** Throws when the text was changed, belongs to another message or was sealed with another secret. */
export function unseal(
  sealed: string,
  belongsTo: string,
  secret: string,
  purpose = "message-queue",
): unknown {
  const bytes = Buffer.from(sealed, "base64url")
  // Decoding skips characters that don't belong there, so a text with something added could still open
  if (bytes.toString("base64url") !== sealed) throw new Error("The sealed text was changed")
  if (bytes.length <= IV_BYTES + TAG_BYTES) throw new Error("The sealed text is too short")
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyFrom(secret, purpose),
    bytes.subarray(0, IV_BYTES),
    {
      authTagLength: TAG_BYTES,
    },
  )
  decipher.setAAD(Buffer.from(belongsTo))
  decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
  const text = Buffer.concat([
    decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
    decipher.final(),
  ])
  return JSON.parse(text.toString("utf8"))
}
