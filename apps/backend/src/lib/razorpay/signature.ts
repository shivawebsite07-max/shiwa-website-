import { createHmac, timingSafeEqual } from "node:crypto"

/** Compares in constant time, so the answer's speed says nothing about how much of a guess was right. */
export function hasSignature(text: string | Buffer, signature: string, secret: string): boolean {
  if (!secret || !/^[0-9a-f]{64}$/.test(signature)) return false
  const right = createHmac("sha256", secret).update(text).digest()
  return timingSafeEqual(right, Buffer.from(signature, "hex"))
}

/** What Razorpay's window gives the browser after a payment. The order id must come from our own table (ADR 0024, 3.1). */
export const isCallbackSignature = (
  { orderId, paymentId, signature }: { orderId: string; paymentId: string; signature: string },
  keySecret: string,
): boolean => hasSignature(`${orderId}|${paymentId}`, signature, keySecret)
