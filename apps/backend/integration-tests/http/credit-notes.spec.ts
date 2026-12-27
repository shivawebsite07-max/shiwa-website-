/// <reference types="jest" />
/** A credit note for everything that goes back (Task 8.1; AD-05, T20; PRD §20; rule 5; docs/adr/0040). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { chooseCredit } from "../../src/checkout/store-credit"
import { startPayment } from "../../src/checkout/start-payment"
import { computeCheckoutTotals } from "../../src/checkout/totals"
import { writeCreditNotes } from "../../src/invoicing/credit-notes"
import { writeMissingInvoices } from "../../src/invoicing/issue"
import type { CreditNote, Invoice } from "../../src/invoicing/read"
import { inTransaction } from "../../src/lib/db"
import { cancelOrder, confirmCashOrder } from "../../src/orders/cancel"
import { checkRefunds, workOnRefunds } from "../../src/refunds/due"
import { workOnReturns } from "../../src/returns/settle"
import { getSetting, saveSetting } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { giveCredit } from "../helpers/credit"
import { payableCart } from "../helpers/holds"
import { documentsOf } from "../helpers/invoices"
import { newEmail, newIp } from "../helpers/login"
import { moveTo, payFor } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { returnTools } from "../helpers/returns"
import { adminHeaders, refusal } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

const AMOUNTS = [
  "taxable_paise",
  "cgst_paise",
  "sgst_paise",
  "igst_paise",
  "tax_paise",
  "total_paise",
] as const
type Amounts = Record<(typeof AMOUNTS)[number], number>
const added = (all: readonly Amounts[]): Amounts =>
  Object.fromEntries(
    AMOUNTS.map((name) => [name, all.reduce((sum, one) => sum + one[name], 0)]),
  ) as Amounts
const amountsOf = (one: Amounts): Amounts => added([one])

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const visitors = shopVisitors(api, getContainer)
    const { send, sql, address, shop, logIn, alerts } = visitors
    let owner: Headers
    let second: Headers
    beforeEach(async () => {
      owner = (await adminHeaders(getContainer())).headers
      second = (await adminHeaders(getContainer())).headers
    })
    const tools = returnTools(visitors, getContainer, () => second)

    type Who = { id?: string; email: string }
    const cartOf = (quantity: number, { id, email }: Who = { email: newEmail() }) =>
      payableCart(getContainer(), shop(), [[shop().variantId, quantity]], address(), {
        email,
        ...(id ? { customer_id: id } : {}),
      })
    const online = async (quantity = 1, who?: Who) =>
      payFor(getContainer(), await cartOf(quantity, who))
    const byStaff = { actor: { type: "user", id: "test" } } as const
    const cancel = (orderId: string) =>
      cancelOrder(getContainer(), orderId, { ...byStaff, code: "by_shop" })
    let keys = 0
    async function refund(order_id: string, body: object) {
      const asked = await send("POST /admin/refund-requests", owner, {
        key: `credit-note-${(keys += 1)}`,
        order_id,
        type: "goodwill",
        note: "The clasp was loose",
        ...body,
      })
      expect([asked.status, asked.data.message]).toEqual([200, undefined])
      const { id } = asked.data.refund_request
      expect((await send(`POST /admin/refund-requests/${id}/approve`, second, {})).status).toBe(200)
      await workOnRefunds(getContainer())
      return id as string
    }
    /** What the minute job does. A second run writes nothing */
    async function notesOf(orderId: string): Promise<{ invoice: Invoice; notes: CreditNote[] }> {
      await writeMissingInvoices(getContainer())
      await writeCreditNotes(getContainer())
      expect(await writeCreditNotes(getContainer())).toBe(0)
      const { invoice, notes } = await documentsOf(getContainer(), orderId)
      if (!invoice) throw new Error("No invoice")
      for (const note of notes) {
        expect(amountsOf(note)).toEqual(added(note.lines))
        expect(note.total_in_words).toMatch(/^Rupees .+ Only$/)
      }
      return { invoice, notes }
    }
    const pieces = (note: CreditNote | undefined) =>
      note?.lines.map(({ description, quantity, total_paise }) => [
        description.startsWith("Delivery") ? "delivery" : "piece",
        quantity,
        total_paise,
      ])

    it("AD-05: a cancelled order keeps its invoice and gets a credit note with the same amounts, once", async () => {
      const container = getContainer()
      const { orderId } = await online(3)
      await cancel(orderId)
      // Only when the money is on its way
      expect((await notesOf(orderId)).notes).toEqual([])
      await workOnRefunds(container)
      const written = await runConcurrently(4, () => writeCreditNotes(container))
      expect(written.rejected).toEqual([])
      expect(written.fulfilled.reduce((sum, one) => sum + one, 0)).toBe(1)
      const { invoice, notes } = await notesOf(orderId)
      expect(notes).toMatchObject([
        {
          reason: "cancelled",
          reduces_gst: true,
          number_text: expect.stringMatching(/^CN\/\d\d-\d\d\/000001$/),
          invoice: { number_text: invoice.number_text, issued_at: invoice.issued_at },
        },
      ])
      expect(amountsOf(notes[0] as CreditNote)).toEqual(amountsOf(invoice))
      expect(
        notes[0]?.lines.map((l) => [l.description, l.hsn_sac, l.quantity, amountsOf(l)]),
      ).toEqual(invoice.lines.map((l) => [l.description, l.hsn_sac, l.quantity, amountsOf(l)]))
      const { data } = await send(`GET /admin/order-ops/${orderId}`, owner)
      expect(data.order.tax_documents.map(({ kind }: { kind: string }) => kind)).toEqual([
        "invoice",
        "credit_note",
      ])
    })

    it("rule 5: nobody changes a credit note, gives back more than the invoice, or leaves a gap in the numbers", async () => {
      const { orderId } = await online()
      await cancel(orderId)
      await workOnRefunds(getContainer())
      await notesOf(orderId)
      for (const change of [
        "update credit_note set total_paise = 1",
        "delete from credit_note",
        "update credit_note_line set quantity = 9",
        "delete from credit_note_line",
      ]) {
        expect(await refusal(sql(change))).toContain("can not be changed or deleted")
      }
      expect(await refusal(sql("update credit_note_series set last_number = 9"))).toContain(
        "credit_note_series",
      )
      const more = sql(
        `insert into credit_note select (jsonb_populate_record(c, '{"id": "crn_x", "source": "refund:x"}')).* from credit_note c`,
      )
      expect(await refusal(more)).toContain("more than")
      // The refused one has used no number
      const next = await online()
      await cancel(next.orderId)
      await workOnRefunds(getContainer())
      expect((await notesOf(next.orderId)).notes[0]?.number_text).toMatch(/000002$/)
    })

    it("one piece of three, then the rest: together exactly the invoice", async () => {
      const { orderId } = await online(3)
      const [line] = await tools.packedLines(orderId)
      const order_line_id = line?.id as string
      const back = (quantity: number) => ({
        type: "partial",
        pieces: [{ order_line_id, quantity }],
      })
      await refund(orderId, back(1))
      const first = await notesOf(orderId)
      expect(first.notes).toMatchObject([{ reason: "refund", reduces_gst: true }])
      expect(pieces(first.notes[0])).toEqual([["piece", 1, first.notes[0]?.total_paise]])
      expect(first.notes[0]?.tax_paise).toBeGreaterThan(0)

      await cancel(orderId)
      await workOnRefunds(getContainer())
      const { invoice, notes } = await notesOf(orderId)
      expect(notes.map(({ reason }) => reason)).toEqual(["refund", "cancelled"])
      expect(added(notes)).toEqual(amountsOf(invoice))
      expect(pieces(notes[1])?.map(([what, count]) => [what, count])).toEqual([
        ["piece", 2],
        ...(invoice.lines.length > 1 ? [["delivery", 1]] : []),
      ])
    })

    it("goodwill gets a credit note but leaves the GST alone, until the owner changes that", async () => {
      const { orderId } = await online()
      await refund(orderId, { amount_paise: 50_00 })
      const { notes } = await notesOf(orderId)
      expect(notes).toMatchObject([
        {
          reason: "goodwill",
          reduces_gst: false,
          total_paise: 50_00,
          taxable_paise: 0,
          tax_paise: 0,
          lines: [{ invoice_line_id: null, hsn_sac: null, quantity: 0, total_paise: 50_00 }],
        },
      ])
      const old = await getSetting(getContainer(), "invoice")
      await saveSetting(getContainer(), "invoice", { ...old, goodwill_reduces_gst: true }, "test")
      await refund(orderId, { amount_paise: 60_00 })
      expect((await notesOf(orderId)).notes[1]).toMatchObject({
        reason: "goodwill",
        reduces_gst: true,
        total_paise: 60_00,
        taxable_paise: 58_25,
        tax_paise: 1_75,
      })
      // Everything else goes back too. The last note takes in the ₹50 that left the GST alone (ADR 0043, 2)
      await cancel(orderId)
      await workOnRefunds(getContainer())
      const { invoice, notes: all } = await notesOf(orderId)
      expect(all.map((note) => note.goodwill_before_paise)).toEqual([0, 0, 50_00])
      // As money: never more than the invoice, each rupee once
      expect(added(all).total_paise - 50_00).toBe(invoice.total_paise)
      // For the GST: exactly the invoice, nothing of its tax stays declared
      const forGst = added(all.filter((note) => note.reduces_gst))
      expect([forGst.total_paise, forGst.tax_paise]).toEqual([
        invoice.total_paise,
        invoice.tax_paise,
      ])
    })

    it("RX-03, T20: a piece that wasn't liked: what goes back, without the pickup fee", async () => {
      const container = getContainer()
      const person = await logIn()
      const orderId = await tools.paid(person, [[shop().variantId, 2]])
      await tools.delivered(orderId)
      const [line] = await tools.packedLines(orderId)
      const asked = await tools.ask(orderId, person.headers, {
        pieces: [
          {
            order_line_id: line?.id,
            quantity: 1,
            reason: "not_liked",
            outcome: "store_credit",
          },
        ],
        files: [],
      })
      expect([asked.status, asked.data.message]).toEqual([201, undefined])
      const value = asked.data.returns[0].pieces[0].value_paise as number
      const [made] = await sql<{ id: string }>("select id from return_request")
      await tools.arrived(made?.id as string)
      expect((await tools.check(orderId, made?.id as string, (one) => one)).status).toBe(200)
      await workOnRefunds(container)
      await workOnReturns(container)
      const { notes } = await notesOf(orderId)
      expect(notes).toMatchObject([{ reason: "returned", total_paise: value - 99_00 }])
      expect(pieces(notes[0])).toEqual([["piece", 1, value - 99_00]])
    })

    it("paid in two ways and cancelled: two notes, together the invoice, every piece once", async () => {
      const container = getContainer()
      const person = await logIn()
      await giveCredit(container, person.id, 200_00)
      const cart = await cartOf(2, person)
      await inTransaction(container, (tx) => chooseCredit(tx, cart, true))
      const { orderId } = await payFor(container, cart)
      await cancel(orderId)
      await workOnRefunds(container)
      const { invoice, notes } = await notesOf(orderId)
      expect(invoice.store_credit_paise).toBe(200_00)
      expect(notes.map(({ total_paise }) => total_paise).sort((a, b) => a - b)).toEqual([
        200_00,
        invoice.total_paise - 200_00,
      ])
      expect(added(notes)).toEqual(amountsOf(invoice))
      for (const line of invoice.lines) {
        const credited = notes
          .flatMap((note) => note.lines)
          .filter(({ description }) => description === line.description)
        expect(credited.reduce((sum, { quantity }) => sum + quantity, 0)).toBe(line.quantity)
      }
    })

    it("a cash parcel that nobody took: the whole sale is taken back, though nothing was paid", async () => {
      const container = getContainer()
      const cart = await cartOf(1)
      const ip = newIp()
      const totals = await computeCheckoutTotals(container, cart, { paymentMethod: "cod", ip })
      const started = await startPayment(container, cart, {
        method: "cod",
        seen: totals?.version ?? "",
        ip,
      })
      const orderId = started?.hold.orderId as string
      await confirmCashOrder(container, orderId, { actor: { type: "customer" }, reason: "Button" })
      await moveTo(container, orderId, ["packed", "shipped", "delivery_failed", "rto"])
      expect((await notesOf(orderId)).notes).toEqual([])
      await moveTo(container, orderId, ["rto_received"])
      const { invoice, notes } = await notesOf(orderId)
      expect(notes).toMatchObject([{ reason: "undelivered", reduces_gst: true }])
      expect(amountsOf(notes[0] as CreditNote)).toEqual(amountsOf(invoice))
      expect(await sql("select 1 from money_ledger")).toEqual([])
    })

    it("a refund that was made in Razorpay's dashboard gets its note too", async () => {
      const { orderId, paymentId } = await online()
      razorpayNow().refund(paymentId, 33_00)
      await checkRefunds(getContainer())
      expect((await notesOf(orderId)).notes).toMatchObject([
        { reason: "goodwill", total_paise: 33_00, reduces_gst: false },
      ])
    })

    it("a note that can't be written is told to the owner, and comes when it can", async () => {
      const container = getContainer()
      const { orderId } = await online()
      await cancel(orderId)
      await workOnRefunds(container)
      await sql("alter table credit_note add constraint broken check (total_paise < 0) not valid")
      expect(await writeCreditNotes(container)).toBe(0)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: "critical",
          key: expect.stringMatching(/^credit-note:missing:refund:/),
        }),
      )
      await sql("alter table credit_note drop constraint broken")
      expect((await notesOf(orderId)).notes).toMatchObject([
        { number_text: expect.stringMatching(/000001$/) },
      ])
    })
  },
})
