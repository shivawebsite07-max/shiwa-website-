/**
 * Messages about orders and payments (Tasks 6.5 to 6.8; PRD §14.14). The texts are drafts until the owner has read them; names and values
 * for WhatsApp follow docs/whatsapp-templates.md. Links to an order come with its page (TODO(Task 13.3): "View order").
 */
import { z } from "@medusajs/framework/zod"

import type { EmailMessage } from "../lib/email"
import { formatINR } from "../lib/money"
import type { TemplateComponents } from "../lib/whatsapp"

/** Customers type their names, so these texts are never pasted into HTML as they are. */
const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const LINK = /^https?:\/\/[\w.:-]+\/[\w/#-]+$/
/** On one line: WhatsApp refuses line breaks in values, and a subject may not have any */
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u)
const name = line(60)
const number = z.string().regex(/^SJ\d{1,10}$/)
const request = z.string().regex(/^SJ\d{1,10}-R\d{1,3}$/)
const paise = z.number().int().nonnegative()
/** For the WhatsApp texts, which have the sign themselves: "2,449" */
const plain = (amount: number): string => formatINR(amount).replace("₹", "")

type Text = { subject: string; lines: string[]; link?: { text: string; url: string } }

function orderMessage<Params extends object>(
  whatsappName: string,
  params: z.ZodType<Params>,
  text: (params: Params) => Text,
  values: (params: Params) => string[],
) {
  return {
    params,
    email: (given: Params): Omit<EmailMessage, "to"> => {
      const { subject, lines, link } = text(given)
      return {
        subject,
        text: [...lines, ...(link ? [`${link.text}: ${link.url}`] : [])].join("\n\n"),
        html: [
          ...lines.map((one) => `<p>${escapeHtml(one)}</p>`),
          // The address is checked by `params`
          ...(link ? [`<p><a href="${link.url}">${escapeHtml(link.text)}</a></p>`] : []),
        ].join("\n"),
      }
    },
    whatsapp: (given: Params): { name: string; components: TemplateComponents } => ({
      name: whatsappName,
      components: { body: values(given) },
    }),
  }
}

export const ORDER_TEMPLATES = {
  order_confirmed: orderMessage(
    "sj_order_confirmed",
    z.object({ name, number, amount_paise: paise, delivery: line(40) }).strict(),
    ({ name, number, amount_paise, delivery }) => ({
      subject: `Your order ${number} is confirmed`,
      lines: [
        `Hi ${name}, thank you for your order ${number} with Shiva Jewel.`,
        `Amount paid: ${formatINR(amount_paise)}. Expected delivery: ${delivery}.`,
        "We will send you a message when your order is shipped. If you have a question, please tell us your order number.",
      ],
    }),
    ({ name, number, amount_paise, delivery }) => [name, number, plain(amount_paise), delivery],
  ),
  /** The WhatsApp message has the buttons to confirm and cancel (Task 10.2). */
  cod_placed: orderMessage(
    "sj_cod_confirm",
    z.object({ name, number, amount_paise: paise, delivery: line(40) }).strict(),
    ({ name, number, amount_paise, delivery }) => ({
      subject: `We have received your order ${number}`,
      lines: [
        `Hi ${name}, you placed a cash on delivery order ${number} for ${formatINR(amount_paise)} with Shiva Jewel.`,
        "We will ask you to confirm it before we pack it. Orders that nobody confirms are cancelled.",
        `Expected delivery: ${delivery}. Please keep ${formatINR(amount_paise)} ready.`,
        "If you did not place this order, please tell us.",
      ],
    }),
    ({ name, number, amount_paise }) => [name, number, plain(amount_paise)],
  ),
  /** Once, when a payment wasn't finished and all pieces can still be had (CO-10) */
  payment_pending: orderMessage(
    "sj_payment_pending",
    z.object({ name, amount_paise: paise, until: line(20), link: z.string().regex(LINK) }).strict(),
    ({ name, amount_paise, until, link }) => ({
      subject: "Your payment to Shiva Jewel was not completed",
      lines: [
        `Hi ${name}, your payment of ${formatINR(amount_paise)} was not completed, so there is no order yet.`,
        `Your pieces are still available right now. You can complete the payment until ${until}.`,
        "If money was deducted, it will be refunded automatically. If you don't want the pieces any more, you don't need to do anything.",
      ],
      link: { text: "Complete your payment", url: link },
    }),
    ({ name, amount_paise, until }) => [name, plain(amount_paise), until],
  ),
  /** Money that goes back without an order: paid twice, too late for a piece that is sold (T30, T32) or a coupon that is used up (T35), or started after the order had closed */
  payment_returned: orderMessage(
    "sj_payment_returned",
    z
      .object({
        name,
        amount_paise: paise,
        why: z.enum(["duplicate", "sold_out", "too_late", "coupon_used", "credit_used"]),
        coupon: z
          .object({ code: z.string().regex(/^[A-Z0-9]{4,30}$/), value_paise: paise })
          .strict()
          .nullable(),
      })
      .strict(),
    ({ coupon, ...params }) => ({
      subject: "We are sending your money back",
      lines: [
        `Hi ${params.name}, ${returned(params)}`,
        "You don't need to do anything. It usually takes 5 to 7 working days until the money is in your account.",
        ...(coupon
          ? [
              `We are sorry. As an apology, the coupon ${coupon.code} takes ${formatINR(coupon.value_paise)} off your next order.`,
            ]
          : []),
      ],
    }),
    ({ coupon, ...params }) => [
      params.name,
      returned(params),
      coupon
        ? `As an apology, the coupon ${coupon.code} takes ${formatINR(coupon.value_paise)} off your next order.`
        : "We are sorry for the trouble.",
    ],
  ),
  /** The money has left the shop (PRD §11, step 4) */
  refund_processed: orderMessage(
    "sj_refund_processed",
    z
      .object({
        name,
        amount_paise: paise,
        /** Null: a payment that never became an order */
        number: number.nullable(),
        to: z.enum(["original", "store_credit", "upi", "bank"]),
        /** With this number the bank finds the money */
        reference: z.string().regex(/^[A-Za-z0-9_/-]{4,40}$/),
      })
      .strict(),
    (params) => ({
      subject:
        params.to === "store_credit" ? "Your store credit is ready" : "Your refund is on its way",
      lines: [
        `Hi ${params.name}, a refund of ${formatINR(params.amount_paise)}${
          params.number ? ` for your Shiva Jewel order ${params.number}` : ""
        } has been processed to your ${REFUND_TO[params.to]}.`,
        params.to === "store_credit"
          ? "You can use it right away for your next order: log in, and choose store credit at the checkout."
          : `Reference: ${params.reference}. It may take a few working days to appear in your account.`,
      ],
    }),
    (params) => [
      params.name,
      plain(params.amount_paise),
      params.number ?? "(not placed)",
      REFUND_TO[params.to],
      params.reference,
    ],
  ),
  /** The three messages of a return (Task 7.4; RX-04) */
  return_requested: orderMessage(
    "sj_return_request_received",
    z.object({ name, request, number }).strict(),
    ({ name, request, number }) => ({
      subject: `We have received your return request ${request}`,
      lines: [
        `Hi ${name}, we have received your return request ${request} for your Shiva Jewel order ${number}.`,
        "Our team will look at it within 24 hours. Please keep the piece with its numbered tag, and don't send it before you hear from us.",
      ],
    }),
    ({ name, request, number }) => [name, request, number],
  ),
  return_approved: orderMessage(
    "sj_return_approved",
    z.object({ name, request, number, pickup: line(60) }).strict(),
    ({ name, request, number, pickup }) => ({
      subject: `Your return ${request} is approved`,
      lines: [
        `Hi ${name}, your return request ${request} for order ${number} has been approved.`,
        `The courier will pick up the parcel on ${pickup}. Please pack the piece with the numbered Shiva Jewel tag attached: without it we can't accept the piece.`,
      ],
    }),
    ({ name, request, number, pickup }) => [name, request, number, pickup],
  ),
  return_result: orderMessage(
    "sj_return_result",
    z
      .object({
        name,
        request,
        number,
        result: line(400),
        next: line(400),
        link: z.string().regex(LINK).nullable(),
      })
      .strict(),
    ({ name, request, number, result, next, link }) => ({
      subject: `Your return ${request}`,
      lines: [
        `Hi ${name}, an update on your return request ${request} for order ${number}: ${result}.`,
        `Next step: ${next}.`,
      ],
      ...(link ? { link: { text: "Finish your order", url: link } } : {}),
    }),
    // The button of this message leads to the page of the return (Task 13.3), which has the same link
    ({ name, request, number, result, next }) => [name, request, number, result, next],
  ),
  order_cancelled: orderMessage(
    "sj_order_cancelled",
    z
      .object({
        name,
        number,
        reason: z.enum(["by_you", "not_confirmed", "by_shop"]),
        refund_paise: paise,
        /** The part that is store credit again (Task 7.3) */
        credit_paise: paise.default(0),
      })
      .strict(),
    (params) => ({
      subject: `Your order ${params.number} is cancelled`,
      lines: [
        `Hi ${params.name}, your Shiva Jewel order ${params.number} has been cancelled. Reason: ${REASONS[params.reason]}.`,
        refundText(params),
      ],
    }),
    (params) => [params.name, params.number, REASONS[params.reason], refundText(params)],
  ),
}

const REFUND_TO = {
  original: "original payment method",
  store_credit: "store credit with us, ready to use",
  upi: "UPI ID",
  bank: "bank account",
}
const REASONS = {
  by_you: "Cancelled at your request",
  not_confirmed: "The order was not confirmed in time",
  by_shop: "Cancelled by Shiva Jewel",
}
const refundText = ({
  refund_paise,
  credit_paise,
}: {
  refund_paise: number
  credit_paise: number
}): string => {
  const parts = [
    ...(refund_paise > 0
      ? [
          `Your refund of ${formatINR(refund_paise)} will reach your original payment method within 5 to 7 working days.`,
        ]
      : []),
    ...(credit_paise > 0
      ? [`${formatINR(credit_paise)} is back in your store credit, ready to use.`]
      : []),
  ]
  return parts.join(" ") || "No payment was taken."
}

const returned = ({
  amount_paise,
  why,
}: {
  amount_paise: number
  why: "duplicate" | "sold_out" | "too_late" | "coupon_used" | "credit_used"
}) =>
  ({
    duplicate: `we received ${formatINR(amount_paise)} from you a second time for the same order. We are sending this second payment back in full. Your order isn't affected.`,
    sold_out: `your payment of ${formatINR(amount_paise)} reached us after the time for paying was over, and by then the piece was sold. There is no order, and we are sending your money back in full.`,
    too_late: `you started your payment of ${formatINR(amount_paise)} after the time for paying was over, and the order was closed by then. There is no order, and we are sending your money back in full. If you still want the pieces, please order them again.`,
    coupon_used: `your payment of ${formatINR(amount_paise)} reached us after the time for paying was over, and by then its coupon had been used in another order. There is no order, and we are sending your money back in full. If you still want the pieces, please order them again.`,
    credit_used: `your payment of ${formatINR(amount_paise)} reached us after the time for paying was over, and by then its store credit had been used in another order. There is no order, and we are sending your money back in full. If you still want the pieces, please order them again.`,
  })[why]
