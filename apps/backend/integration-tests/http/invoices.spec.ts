/// <reference types="jest" />
/** GST invoices (Task 8.1; AD-05, OP-03; PRD §20; T15; rule 5; docs/adr/0040). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import type { Snapshot } from "../../src/checkout/snapshot"
import { issueInvoice, writeMissingInvoices } from "../../src/invoicing/issue"
import { inTransaction } from "../../src/lib/db"
import { formatIstDate } from "../../src/lib/time"
import { confirmCashOrder } from "../../src/orders/cancel"
import { reserveInvoiceNumber } from "../../src/orders/books"
import { getSetting, saveSetting } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { copyOrder, countAsPaid, documentsOf } from "../helpers/invoices"
import { payableCart } from "../helpers/holds"
import { newEmail } from "../helpers/login"
import { payFor } from "../helpers/orders"
import { returnTools } from "../helpers/returns"
import { adminHeaders, refusal } from "../helpers/shop"
import { MARKER, shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const visitors = shopVisitors(api, getContainer)
    const { send, sql, address, shop, startPaying, alerts } = visitors
    let staff: Headers
    beforeEach(async () => {
      staff = (await adminHeaders(getContainer())).headers
    })
    const { packedLines, staffPhoto } = returnTools(visitors, getContainer, () => staff)

    const cartTo = (place: object, quantity = 1) =>
      payableCart(getContainer(), shop(), [[shop().variantId, quantity]], place, {
        email: newEmail(),
      })
    const JAIPUR = () => ({
      ...address(),
      city: "Jaipur",
      postal_code: "302001",
      province: "Rajasthan",
    })
    const bought = async (place: object = address(), quantity = 1) =>
      (await payFor(getContainer(), await cartTo(place, quantity))).orderId
    const snapshotOf = async (orderId: string) =>
      (
        await sql<{ snapshot: Snapshot }>(
          "select a.snapshot from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ?",
          [orderId],
        )
      )[0]?.snapshot as Snapshot
    async function pack(orderId: string, tag = "SJ5001") {
      const files = [await staffPhoto(orderId, "packing"), await staffPhoto(orderId, "packing")]
      const pieces = (await packedLines(orderId)).flatMap(({ id, quantity }) =>
        Array.from({ length: quantity }, (_, i) => ({
          order_line_id: id,
          tag_number: `${tag}${i}`,
          weight_dg: 500,
        })),
      )
      return send(`POST /admin/order-ops/${orderId}/packing`, staff, { pieces, files })
    }

    it("T15, OP-03: Delhi gets CGST and SGST, Jaipur gets IGST, with the amounts of the order", async () => {
      const delhi = await bought(address(), 2)
      const jaipur = await bought(JAIPUR())
      const first = (await documentsOf(getContainer(), delhi)).invoice
      const second = (await documentsOf(getContainer(), jaipur)).invoice
      if (!first || !second) throw new Error("Both orders need an invoice")
      const { gst, grand_total_paise } = await snapshotOf(delhi)
      expect(first).toMatchObject({
        ...gst.totals,
        total_paise: grand_total_paise,
        supply: "intra_state",
        place_of_supply: "07",
        igst_paise: 0,
        payment_method: "online",
        seller: { gstin: "07AHFPM2872A1ZM", name: "Shiva Jewel's" },
        buyer: { name: `${MARKER} Test`, state: "Delhi", postal_code: "110043" },
        ship_to: null,
        buyer_gstin: null,
        tax_identity: null,
        needs_eway_bill: false,
        total_in_words: expect.stringMatching(/^Rupees .+ Only$/),
        order_number: expect.stringMatching(/^SJ\d+$/),
      })
      expect(first.cgst_paise + first.sgst_paise).toBe(gst.totals.tax_paise)
      expect(first.lines[0]).toMatchObject({
        kind: "product",
        quantity: 2,
        hsn_sac: "7117",
        gst_rate_bp: 300,
        product_code: expect.stringContaining("SJ-NS-0901"),
      })
      expect(second).toMatchObject({
        supply: "inter_state",
        place_of_supply: "08",
        cgst_paise: 0,
        sgst_paise: 0,
        buyer: { state: "Rajasthan", city: "Jaipur" },
      })
      expect(second.igst_paise).toBe(second.tax_paise)
      expect([first.number_text, second.number_text]).toEqual([
        expect.stringMatching(/^SJ\/\d\d-\d\d\/000001$/),
        expect.stringMatching(/^SJ\/\d\d-\d\d\/000002$/),
      ])
      const { data } = await send(`GET /admin/order-ops/${delhi}`, staff)
      expect(data.order).toMatchObject({
        invoice_number: first.number_text,
        tax_documents: [{ kind: "invoice", total_paise: grand_total_paise }],
      })
    })

    it("AD-05: 100 confirmations at once give 1 to 100, without a gap or a double, also when some fail", async () => {
      const container = getContainer()
      const [real = ""] = [await bought()]
      const orders = await copyOrder(container, real, 104)
      const failing = new Set(orders.slice(0, 5))
      const result = await runConcurrently(orders.length, async ({ index }) => {
        const id = orders[index] as string
        if (!failing.has(id)) return countAsPaid(container, id)
        // The number was taken, and then the server stops
        return inTransaction(container, async (tx) => {
          await issueInvoice(tx, id, new Date())
          throw new Error("The power went out")
        })
      })
      expect([result.fulfilled.length, result.rejected.length]).toEqual([99, 5])
      const numbers = await sql<{ number: number }>(
        "select number::int from invoice order by number",
      )
      // With the real one
      expect(numbers.map(({ number }) => number)).toEqual(
        Array.from({ length: 100 }, (_, i) => i + 1),
      )
      expect(
        await sql(
          "select 1 from invoice_number n left join invoice i on i.order_id = n.order_id and i.number = n.number where i.id is null",
        ),
      ).toEqual([])
      // Twice for the same order: the one it has
      const [again] = orders.slice(-1) as [string]
      const ids = await runConcurrently(4, () =>
        inTransaction(container, (tx) => issueInvoice(tx, again, new Date())),
      )
      expect(new Set(ids.fulfilled).size).toBe(1)
    })

    it("AD-05: a new financial year begins at midnight in India on 1 April", async () => {
      const container = getContainer()
      const orders = await copyOrder(container, await bought(), 4)
      const [a = "", b = "", c = "", d = ""] = orders
      const before = new Date("2027-03-31T18:29:59.999Z")
      const after = new Date("2027-03-31T18:30:00Z")
      await countAsPaid(container, a, new Date("2027-03-01T00:00:00Z"))
      await countAsPaid(container, b, before)
      await countAsPaid(container, c, after)
      await countAsPaid(container, d, after)
      const shown = []
      for (const id of orders) {
        const { invoice } = await documentsOf(container, id)
        shown.push([invoice?.number_text, invoice && formatIstDate(invoice.issued_at)])
      }
      expect(shown.slice(1)).toEqual([
        [expect.stringMatching(/^SJ\/26-27\/00000\d$/), "31 Mar 2027"],
        ["SJ/27-28/000001", "1 Apr 2027"],
        ["SJ/27-28/000002", "1 Apr 2027"],
      ])
    })

    it("rule 5: nobody changes or deletes an invoice, invents one, or takes a number without one", async () => {
      const container = getContainer()
      const orderId = await bought()
      for (const change of [
        "update invoice set total_paise = 1",
        "update invoice set buyer = '{}'",
        "delete from invoice",
        "update invoice_line set quantity = 9",
        "delete from invoice_line",
      ]) {
        expect(await refusal(sql(change))).toContain("can not be changed or deleted")
      }
      const [copy = ""] = await copyOrder(container, orderId, 1)
      const alone = inTransaction(container, (tx) => reserveInvoiceNumber(tx, copy, new Date()))
      expect(await refusal(alone)).toContain("has no invoice")
      const insert = (change: string) =>
        sql(
          `insert into invoice select (jsonb_populate_record(i, jsonb_build_object('id', 'inv_x', 'order_id', '${copy}') || '${change}'::jsonb)).* from invoice i`,
        )
      expect(await refusal(insert("{}"))).toContain("does not have the number of its order")
      // A line that makes the invoice worth more
      const more = sql(
        `insert into invoice_line select (jsonb_populate_record(l, '{"id": "invl_x", "position": 99, "kind": "shipping", "order_line_id": null}')).* from invoice_line l where position = 1`,
      )
      expect(await refusal(more)).toContain("is not the sum of its lines")
      expect(await sql("select 1 from invoice")).toHaveLength(1)
    })

    it("OP-03: a cash order gets its invoice when it is packed, not before, and keeps it", async () => {
      const container = getContainer()
      const cart = await cartTo(address())
      const { data } = await startPaying(cart, {}, "cod")
      const { id } = data.payment.order
      await confirmCashOrder(container, id, { actor: { type: "customer" }, reason: "Button" })
      expect(await writeMissingInvoices(container)).toBe(0)
      expect((await documentsOf(container, id)).invoice).toBeNull()

      const packed = await pack(id)
      expect([packed.status, packed.data.message]).toEqual([200, undefined])
      const { invoice } = await documentsOf(container, id)
      expect(invoice).toMatchObject({ payment_method: "cod" })
      expect(invoice?.lines.map(({ kind }) => kind)).toContain("cod_fee")
      // Corrected afterwards, and new details in the settings: the invoice stays as it was
      const old = await getSetting(container, "invoice")
      await saveSetting(container, "invoice", { ...old, legal_name: "Another Name" }, "test")
      expect((await pack(id, "SJ6001")).status).toBe(200)
      expect((await documentsOf(container, id)).invoice).toEqual(invoice)
      // The next one has the new name
      const next = await documentsOf(container, await bought())
      expect(next.invoice?.seller.name).toBe("Another Name")
    })

    it("whoever has paid gets the order, also when its invoice can't be written; it comes later, and nothing is packed before", async () => {
      const container = getContainer()
      // The database refuses it: the order and the money are saved all the same, and no number is lost
      await sql("alter table invoice add constraint broken check (total_paise < 0)")
      const orderId = await bought()
      await sql("alter table invoice drop constraint broken")
      expect((await documentsOf(container, orderId)).invoice).toBeNull()
      expect(await sql("select 1 from invoice_number")).toEqual([])
      expect(await sql("select 1 from money_ledger")).toHaveLength(1)

      const name = (first: string, last: string) =>
        sql("update order_address set first_name = ?, last_name = ?", [first, last])
      await name("", "")
      const packed = await pack(orderId)
      expect([packed.status, packed.data.message]).toEqual([
        400,
        expect.stringContaining("has no invoice"),
      ])
      expect(await writeMissingInvoices(container)).toBe(0)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ severity: "critical", key: `invoice:missing:${orderId}` }),
      )
      await name(MARKER, "Test")
      expect(await writeMissingInvoices(container)).toBe(1)
      expect(await writeMissingInvoices(container)).toBe(0)
      const { invoice } = await documentsOf(container, orderId)
      expect(invoice?.number_text).toMatch(/000001$/)
      expect((await pack(orderId, "SJ7001")).status).toBe(200)
    })

    it("AD-05: nobody pays while the state of the address isn't known", async () => {
      const cart = await cartTo({ ...address(), postal_code: "999999", province: "Nowhere" })
      for (const method of ["online", "cod"] as const) {
        const { status, data } = await startPaying(cart, {}, method)
        expect([status, data.type]).toEqual([409, "address_needed"])
        expect(data.message).toContain("state of your delivery address")
      }
      expect(await sql("select 1 from order_ops")).toEqual([])
    })

    it("the shop's own GSTIN is checked before it is printed", async () => {
      const container = getContainer()
      const old = await getSetting(container, "invoice")
      for (const wrong of [
        { gstin: "07AHFPM2872A1ZN" },
        { gstin: "27AAPFU0939F1ZV" },
        { send_monthly_files: true },
      ]) {
        const saved = saveSetting(container, "invoice", { ...old, ...wrong }, "test")
        await expect(saved).rejects.toThrow()
      }
      expect(await getSetting(container, "invoice")).toEqual(old)
    })
  },
})
