import { describe, expect, it } from "vitest"

import { ORDER_TEMPLATES } from "../order-templates"

const order = { name: "Asha", number: "SJ10482", amount_paise: 244_900, delivery: "28 Dec 2026" }

describe("messages about orders", () => {
  it("names the order, amount and date, on WhatsApp in the order of docs/whatsapp-templates.md", () => {
    const { subject, text } = ORDER_TEMPLATES.order_confirmed.email(order)
    expect(subject).toBe("Your order SJ10482 is confirmed")
    expect(text).toContain("₹2,449")
    expect(text).toContain("28 Dec 2026")
    expect(ORDER_TEMPLATES.order_confirmed.whatsapp(order).components).toEqual({
      body: ["Asha", "SJ10482", "2,449", "28 Dec 2026"],
    })
  })

  it("a name is text, never HTML, and can't break a line", () => {
    const { html, text } = ORDER_TEMPLATES.order_confirmed.email({ ...order, name: "<b>A&B</b>" })
    expect(html).not.toContain("<b>")
    expect(html).toContain("&#60;b&#62;A&#38;B")
    expect(text).toContain("<b>A&B</b>")
    const { params } = ORDER_TEMPLATES.order_confirmed
    expect(params.safeParse({ ...order, name: "Asha\nBcc: x" }).success).toBe(false)
    expect(params.safeParse({ ...order, phone: "98" }).success).toBe(false)
  })

  it("the reminder has a link of ours, and refuses anything that isn't a plain address", () => {
    const params = { name: "Asha", amount_paise: 100, until: "4:15 pm" }
    const link = "https://shop.example/pay#abc-DEF_1"
    const { text, html } = ORDER_TEMPLATES.payment_pending.email({ ...params, link })
    expect(text).toContain(link)
    expect(html).toContain(`<a href="${link}">`)
    for (const wrong of ["javascript:alert(1)", 'https://shop.example/pay"><b>', "shop.example"]) {
      expect(
        ORDER_TEMPLATES.payment_pending.params.safeParse({ ...params, link: wrong }).success,
      ).toBe(false)
    }
  })

  it("T30, T32: money that goes back says why, and an apology only when the piece was sold", () => {
    const params = { name: "Asha", amount_paise: 145_000 }
    const twice = { ...params, why: "duplicate" as const, coupon: null }
    const late = {
      ...params,
      why: "sold_out" as const,
      coupon: { code: "SORRY2ABC", value_paise: 10_000 },
    }
    const { email, whatsapp } = ORDER_TEMPLATES.payment_returned
    expect(email(twice).text).toContain("a second time")
    expect(email(twice).text).not.toContain("coupon")
    expect(email(late).text).toMatch(/There is no order[^]+SORRY2ABC takes ₹100 off/)
    for (const values of [whatsapp(twice), whatsapp(late)]) {
      expect(values.components.body).toHaveLength(3)
      // WhatsApp refuses empty values and line breaks
      for (const value of values.components.body as string[]) expect(value).toMatch(/^[^\n]+$/)
    }
  })

  it("a refund that is on its way has the number for the bank, also without an order", () => {
    const { email, whatsapp } = ORDER_TEMPLATES.refund_processed
    const params = {
      name: "Asha",
      amount_paise: 244_900,
      number: "SJ10482",
      to: "original" as const,
      reference: "74332700001",
    }
    expect(email(params).text).toContain("₹2,449 for your Shiva Jewel order SJ10482")
    expect(email(params).text).toContain("Reference: 74332700001")
    expect(whatsapp(params).components.body).toEqual([
      "Asha",
      "2,449",
      "SJ10482",
      "original payment method",
      "74332700001",
    ])
    expect(email({ ...params, number: null }).text).not.toContain("order")
    for (const value of whatsapp({ ...params, number: null }).components.body as string[]) {
      expect(value).toMatch(/^[^\n]+$/)
    }
  })

  it("a cancelled order says whether money comes back", () => {
    const params = { name: "Asha", number: "SJ10482", reason: "by_you" as const }
    const { email } = ORDER_TEMPLATES.order_cancelled
    const none = { refund_paise: 0, credit_paise: 0 }
    expect(email({ ...params, ...none }).text).toContain("No payment was taken")
    expect(email({ ...params, ...none, refund_paise: 10_050 }).text).toContain("refund of ₹100.50")
    const both = email({ ...params, refund_paise: 10_050, credit_paise: 20_000 }).text
    expect(both).toMatch(/refund of ₹100\.50 .*₹200 is back in your store credit/)
  })
})
