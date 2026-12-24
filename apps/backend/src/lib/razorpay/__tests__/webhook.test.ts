/** Reading Razorpay's webhooks, their ids and their secret (Task 6.3; ADR 0026). */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import orderPaid from "../../../../tests/fixtures/razorpay/event-order-paid.docs.json"
import captured from "../../../../tests/fixtures/razorpay/event-payment-captured.docs.json"
import dispute from "../../../../tests/fixtures/razorpay/event-payment-dispute-created.docs.json"
import refund from "../../../../tests/fixtures/razorpay/event-refund-processed.docs.json"
import {
  assertPaymentSettings,
  bodyHash,
  eventIdOf,
  RAZORPAY_EVENTS,
  readWebhook,
  UNREADABLE,
  webhookSecrets,
} from "../index"

describe("what is read from a message", () => {
  it("the ids, the amount and the time of each kind of event", () => {
    const payment = captured.payload.payment.entity
    expect(readWebhook(captured)).toEqual({
      type: "payment.captured",
      paymentId: payment.id,
      gatewayOrderId: payment.order_id,
      refundId: null,
      disputeId: null,
      amountPaise: payment.amount,
      createdAt: new Date(captured.created_at * 1000),
    })
    expect(readWebhook(orderPaid)).toMatchObject({
      type: "order.paid",
      paymentId: orderPaid.payload.payment.entity.id,
      gatewayOrderId: orderPaid.payload.order.entity.id,
    })
    // The amount of the refund, not of the whole payment
    expect(readWebhook(refund)).toMatchObject({
      type: "refund.processed",
      paymentId: "pay_FPoJKWQQ8lK13n",
      refundId: "rfnd_FS8TWyPrCsa0OB",
      amountPaise: 50_000,
    })
    expect(readWebhook(dispute)).toMatchObject({
      type: "payment.dispute.created",
      paymentId: dispute.payload.payment.entity.id,
      disputeId: dispute.payload.dispute.entity.id,
    })
  })

  it("never the customer's email, phone or UPI id", () => {
    for (const message of [captured, orderPaid, refund, dispute]) {
      expect(JSON.stringify(readWebhook(message))).not.toMatch(/@|\+91|\d{12}/)
    }
  })

  it("an odd field is left out, and the rest is still read", () => {
    const odd = structuredClone(captured) as unknown as {
      created_at: unknown
      payload: { payment: { entity: Record<string, unknown> } }
    }
    odd.created_at = "yesterday"
    Object.assign(odd.payload.payment.entity, { order_id: "../orders", amount: 1.5 })
    expect(readWebhook(odd)).toMatchObject({
      type: "payment.captured",
      paymentId: captured.payload.payment.entity.id,
      gatewayOrderId: null,
      amountPaise: null,
      createdAt: null,
    })
    Object.assign(odd.payload.payment.entity, { amount: 100, currency: "USD" })
    expect(readWebhook(odd).amountPaise).toBeNull()
    expect(readWebhook({ event: "invoice.paid" })).toMatchObject({
      type: "invoice.paid",
      paymentId: null,
    })
  })

  it("a message without a type is kept as unreadable", () => {
    for (const body of [undefined, null, {}, [], "text", { event: 1 }, { event: "DROP TABLE" }]) {
      expect(readWebhook(body).type).toBe(UNREADABLE)
    }
  })

  it("the event's id comes from Razorpay, or from the message itself", () => {
    const hash = bodyHash(Buffer.from("{}"))
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(eventIdOf("Fake00000EventId", hash)).toBe("Fake00000EventId")
    for (const header of [undefined, "", "a b", "x".repeat(101), ["Fake00000EventId"]]) {
      expect(eventIdOf(header, hash)).toBe(`sha256:${hash}`)
    }
  })
})

describe("the webhook's secret", () => {
  const NOW = "aNewSecretOfTheWebhook1"
  const BEFORE = "theSecretFromBefore0001"

  it("none, one, or two while it is being changed", () => {
    expect(webhookSecrets({})).toEqual([])
    expect(webhookSecrets({ RAZORPAY_WEBHOOK_SECRET: ` ${NOW} ` })).toEqual([NOW])
    expect(
      webhookSecrets({ RAZORPAY_WEBHOOK_SECRET: NOW, RAZORPAY_WEBHOOK_SECRET_OLD: BEFORE }),
    ).toEqual([NOW, BEFORE])
  })

  it("refuses a weak one, without showing it", () => {
    for (const weak of ["short-secret", "has a space in the middle", "rzp_test_FakeFakeFake12"]) {
      const read = () => assertPaymentSettings({ RAZORPAY_WEBHOOK_SECRET: weak })
      expect(read).toThrow("RAZORPAY_WEBHOOK_SECRET must have")
      expect(read).not.toThrow(weak)
    }
  })

  it("the live shop doesn't start without a real one", () => {
    const live = {
      APP_ENV: "production",
      RAZORPAY_KEY_ID: `rzp_${"live"}_AbCdEf123456`,
      RAZORPAY_KEY_SECRET: "realLookingSecret0001",
    }
    expect(() => assertPaymentSettings(live)).toThrow("RAZORPAY_WEBHOOK_SECRET")
    const placeholder = { ...live, RAZORPAY_WEBHOOK_SECRET: "fakeFakeFakeFakeWebhook12" }
    expect(() => assertPaymentSettings(placeholder)).toThrow("RAZORPAY_WEBHOOK_SECRET")
    expect(() => assertPaymentSettings({ ...live, RAZORPAY_WEBHOOK_SECRET: NOW })).not.toThrow()
  })
})

it("the owner's guide names exactly the events that we handle", () => {
  const guide = readFileSync(
    path.join(import.meta.dirname, "../../../../../../docs/owner-setup.md"),
    "utf8",
  )
  const step = guide.slice(guide.indexOf("## Step 7"))
  const named = [...step.matchAll(/`((?:payment|order|refund)\.[a-z_.]+)`/g)].map(
    ([, name]) => name,
  )
  expect([...new Set(named)].sort()).toEqual([...RAZORPAY_EVENTS].sort())
})
