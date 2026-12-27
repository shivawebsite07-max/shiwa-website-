/// <reference types="jest" />
/** Review of Phase 8 (prompt C.5): what the other tests about invoices, credit notes and the monthly files don't try, and one test for each finding. R1 to
 * R16 are the names in docs/reviews/phase-8-review.md */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { chooseCredit } from "../../src/checkout/store-credit"
import { announceOrder } from "../../src/checkout/tell"
import { startPayment } from "../../src/checkout/start-payment"
import { computeCheckoutTotals } from "../../src/checkout/totals"
import { continueNumbersAfter } from "../../src/invoicing/continue-numbers"
import { writeCreditNotes } from "../../src/invoicing/credit-notes"
import { documentPdf, makeDocumentFiles } from "../../src/invoicing/files"
import { issueInvoice, writeMissingInvoices } from "../../src/invoicing/issue"
import { taxDocumentsOf } from "../../src/invoicing/read"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { documentFiles } from "../../src/lib/private-files"
import { cancelOrder, confirmCashOrder } from "../../src/orders/cancel"
import { checkRefunds, workOnRefunds } from "../../src/refunds/due"
import { workOnReturns } from "../../src/returns/settle"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { getSetting, SETTINGS, saveSetting } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { giveCredit } from "../helpers/credit"
import { payableCart, setStock } from "../helpers/holds"
import { copyOrder, documentsOf } from "../helpers/invoices"
import { newEmail, newIp, newPhone } from "../helpers/login"
import { deliver, moveTo, payFor } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { returnTools, type Person } from "../helpers/returns"
import { adminHeaders, eventually, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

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
    const JAIPUR = () => ({
      ...address(newPhone()),
      city: "Jaipur",
      postal_code: "302001",
      province: "Rajasthan",
    })
    type Who = { id?: string; email: string }
    const cartOf = (
      items: [string, number][],
      place: object = address(newPhone()),
      { id, email }: Who = { email: newEmail() },
    ) =>
      payableCart(getContainer(), shop(), items, place, {
        email,
        ...(id ? { customer_id: id } : {}),
      })
    async function other(code: string, pricePaise: number, stock = 50): Promise<string> {
      const wanted = sheetProduct(code, {
        pricePaise,
        mrpPaise: pricePaise,
        sizes: [{ size: "Free size", stock }],
      })
      const [id = ""] = await variantIds(getContainer(), await saveProduct(getContainer(), wanted))
      return id
    }
    const byStaff = { actor: { type: "user", id: "test" } } as const
    const cancel = (orderId: string) =>
      cancelOrder(getContainer(), orderId, { ...byStaff, code: "by_shop" })
    let keys = 0
    async function refund(order_id: string, body: object) {
      const asked = await send("POST /admin/refund-requests", owner, {
        key: `review-8-${(keys += 1)}`,
        order_id,
        type: "goodwill",
        note: "The clasp was loose",
        ...body,
      })
      expect([asked.status, asked.data.message]).toEqual([200, undefined])
      const { id } = asked.data.refund_request
      const approved = await send(`POST /admin/refund-requests/${id}/approve`, second, {})
      expect([approved.status, approved.data.message]).toEqual([200, undefined])
      await workOnRefunds(getContainer())
      return id as string
    }
    async function cash(cart: string): Promise<{ orderId: string; paise: number }> {
      const container = getContainer()
      const ip = newIp()
      const totals = await computeCheckoutTotals(container, cart, { paymentMethod: "cod", ip })
      const seen = totals?.version ?? ""
      const started = await startPayment(container, cart, { method: "cod", seen, ip })
      const orderId = started?.hold.orderId as string
      await confirmCashOrder(container, orderId, { actor: { type: "customer" }, reason: "Button" })
      return { orderId, paise: totals?.grand_total_paise as number }
    }
    const month = () =>
      new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)
    const paise = (text = "") => Math.round(Number(text) * 100)
    async function read(sheet: string, when = month()): Promise<string[][]> {
      const { status, data } = await send(
        `GET /admin/tax-documents/export?month=${when}&sheet=${sheet}`,
        owner,
      )
      expect(status).toBe(200)
      return (data as string)
        .replace(/^\uFEFF/, "")
        .trim()
        .split("\r\n")
        .map((line) => line.split(","))
    }
    /** Invoices, credit notes, refunds and the monthly files must all say the same */
    async function balanced(): Promise<void> {
      const container = getContainer()
      await writeMissingInvoices(container)
      await writeCreditNotes(container)
      expect(await writeCreditNotes(container)).toBe(0)
      const PARTS = ["quantity", "cgst_paise", "sgst_paise", "igst_paise", "total_paise"]
      const wrong = await sql(
        `select l.description, l.quantity, l.total_paise, c.* from invoice_line l join lateral (select ${PARTS.map((name) => `coalesce(sum(c.${name}), 0) as c_${name}`).join(", ")}
           from credit_note_line c where c.invoice_line_id = l.id) c on true
         where ${PARTS.map((name) => `c.c_${name} > l.${name}`).join(" or ")}
           or (c.c_total_paise = l.total_paise and l.total_paise > 0 and (${PARTS.map((name) => `c.c_${name} <> l.${name}`).join(" or ")}))`,
      )
      expect(wrong).toEqual([])
      const [money] = await sql(
        `select (select coalesce(sum(r.amount_paise), 0) from refund_request r join invoice i on i.order_id = r.order_id where r.status = 'completed'
             and r.reason in ('order_cancelled', 'returned', 'undelivered', 'goodwill'))::int
           + (select coalesce(sum(amount_paise), 0) from money_ledger where type = 'refund' and refund_id is null)::int
           - (select coalesce(sum(total_paise - goodwill_before_paise), 0) from credit_note where source like 'refund:%')::int as difference`,
      )
      expect(money).toEqual({ difference: 0 })
      for (const table of ["invoice", "credit_note"]) {
        expect(
          await sql(
            `select series from ${table} group by series having count(*) <> max(number) or min(number) <> 1`,
          ),
        ).toEqual([])
      }
      const last = async (sheet: string) => paise((await read(sheet)).at(-1)?.at(-1))
      const [lowers] = await sql<{ paise: number }>(
        "select coalesce(sum(total_paise), 0)::int as paise from credit_note where reduces_gst",
      )
      const net = (await last("invoices")) - (lowers?.paise ?? 0)
      expect([await last("sales-by-state-and-rate"), await last("hsn-summary")]).toEqual([net, net])
      expect(
        alerts().mock.calls.filter(([{ key }]) => /^(invoice|credit-note):/.test(key)),
      ).toEqual([])
    }
    const newest = async (orderId: string) =>
      (
        await sql<{ id: string }>(
          "select id from return_request where order_id = ? order by number desc limit 1",
          [orderId],
        )
      )[0]?.id as string
    async function sendBack(
      orderId: string,
      { headers }: Person,
      pieces: { line: number; quantity: number; reason: string; outcome: string }[],
    ) {
      const container = getContainer()
      const lines = await tools.packedLines(orderId)
      const files = pieces.some(({ reason }) => reason !== "not_liked")
        ? [await tools.customerPhoto(orderId, headers)]
        : []
      const asked = await tools.ask(orderId, headers, {
        pieces: pieces.map(({ line, ...piece }) => ({ order_line_id: lines[line]?.id, ...piece })),
        files,
      })
      expect([asked.status, asked.data.message]).toEqual([201, undefined])
      const id = await newest(orderId)
      await tools.arrived(id)
      // Every piece has its own tag, and the shop takes each tag back only once
      const seen = await sql<{ tag: string }>(
        "select tag_seen as tag from return_piece where order_id = ? and result = 'passed'",
        [orderId],
      )
      const used = new Set(seen.map(({ tag }) => tag))
      const back = await sql<{ line: string }>(
        "select order_line_id as line from return_piece where return_id = ? order by order_line_id, id",
        [id],
      )
      const checked = await tools.check(orderId, id, (one, at) => {
        const packed = lines.find((line) => line.id === back[at]?.line)?.tags
        const next = packed?.find(({ tag }) => !used.has(tag))
        if (next) used.add(next.tag)
        return { ...one, tag_number: next?.tag ?? null, weight_dg: next?.weight ?? null }
      })
      expect([checked.status, checked.data.message]).toEqual([200, undefined])
      expect(
        await sql("select 1 from return_piece where return_id = ? and result <> 'passed'", [id]),
      ).toEqual([])
      for (let round = 0; round < 3; round += 1) {
        await workOnRefunds(container)
        await workOnReturns(container)
      }
      return id
    }
    /** Money needs somebody's yes */
    async function approveAll() {
      const open = await sql<{ id: string }>(
        "select id from refund_request where status = 'requested' and part_of is null",
      )
      for (const { id } of open) {
        const { status, data } = await send(`POST /admin/refund-requests/${id}/approve`, owner, {})
        expect([status, data.message]).toEqual([200, undefined])
      }
      await workOnRefunds(getContainer())
      await workOnReturns(getContainer())
    }

    it("R1 AD-05: thirty real payments at once, each told twice: numbers 1 to 30, one invoice each", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 60)
      const started: { orderId: string; paymentId: string; paise: number }[] = []
      for (let at = 0; at < 30; at += 1) {
        const cart = await cartOf([[shop().variantId, 1]], at % 2 ? JAIPUR() : address(newPhone()))
        const ip = newIp()
        const totals = await computeCheckoutTotals(container, cart, { paymentMethod: "online", ip })
        const seen = totals?.version ?? ""
        const payment = await startPayment(container, cart, { method: "online", seen, ip })
        started.push({
          orderId: payment?.hold.orderId as string,
          paymentId: razorpayNow().pay(payment?.razorpay?.order_id ?? "").id,
          paise: totals?.grand_total_paise as number,
        })
      }
      const result = await runConcurrently(60, ({ index }) =>
        confirmOrderFromPayment(
          container,
          started[index % 30]?.paymentId as string,
          index < 30 ? "webhook" : "client_callback",
        ),
      )
      // Whoever was told "later" is finished by the minute job
      for (const { paymentId } of started) {
        await confirmOrderFromPayment(container, paymentId, "webhook")
      }
      const rows = await sql<{ order_id: string; paise: number }>(
        "select order_id, total_paise::int as paise from invoice order by number",
      )
      expect(rows).toHaveLength(30)
      expect(new Map(rows.map(({ order_id, paise: total }) => [order_id, total]))).toEqual(
        new Map(started.map(({ orderId, paise: total }) => [orderId, total])),
      )
      expect(result.fulfilled.length).toBeGreaterThan(0)
      await balanced()
    })

    it("R2: two minute jobs at once write the missing invoices without a false alarm", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 20)
      await sql("alter table invoice add constraint broken check (total_paise < 0)")
      for (let at = 0; at < 4; at += 1)
        await payFor(container, await cartOf([[shop().variantId, 1]]))
      await sql("alter table invoice drop constraint broken")
      expect(await sql("select 1 from invoice")).toEqual([])
      alerts().mockClear()
      const both = await runConcurrently(3, () => writeMissingInvoices(container))
      expect(both.rejected).toEqual([])
      expect(await sql("select 1 from invoice")).toHaveLength(4)
      expect(alerts().mock.calls.filter(([{ key }]) => key.startsWith("invoice:missing"))).toEqual(
        [],
      )
      await balanced()
    })

    it("R3 RX-03: an exchange: credit note for the old piece, own invoice for the new one", async () => {
      const person = await logIn()
      const orderId = await tools.paid(person)
      await tools.delivered(orderId)
      await sendBack(orderId, person, [
        { line: 0, quantity: 1, reason: "damaged", outcome: "exchange" },
      ])
      const [row] = await sql<{ order: string; status: string }>(
        `select order_id as "order", status from return_exchange`,
      )
      expect(row?.status).toBe("ordered")
      await balanced()
      const old = await documentsOf(getContainer(), orderId)
      const fresh = await documentsOf(getContainer(), row?.order as string)
      expect(old.notes).toHaveLength(1)
      expect(old.notes[0]?.lines.map(({ quantity }) => quantity)).toEqual([1])
      expect(fresh.invoice).toMatchObject({
        total_paise: old.notes[0]?.total_paise,
        store_credit_paise: old.notes[0]?.total_paise,
      })
      expect(fresh.notes).toEqual([])
    })

    it("R4 RX-05: a cash order that comes back: the note is written when the bank transfer is done, not before", async () => {
      const person = await logIn()
      const cart = await cartOf([[shop().variantId, 1]], address(newPhone()), person)
      const { orderId, paise: total } = await cash(cart)
      await deliver(getContainer(), orderId)
      await sendBack(orderId, person, [
        { line: 0, quantity: 1, reason: "damaged", outcome: "refund" },
      ])
      await approveAll()
      await writeCreditNotes(getContainer())
      expect((await documentsOf(getContainer(), orderId)).notes).toEqual([])
      const [open] = await sql<{ id: string }>("select id from refund_request")
      const chosen = await send(`POST /store/orders/${orderId}/money-back`, person.headers, {
        refund_id: open?.id,
        way: "upi",
        name: "Asha Kumari",
        upi_id: "asha@okaxis",
      })
      expect(chosen.status).toBe(200)
      const act = (what: string, body: object) =>
        send(`POST /admin/refund-requests/${open?.id}/${what}`, owner, body)
      await send(`GET /admin/refund-requests/${open?.id}/account`, owner)
      expect((await act("account/check", { matches: true })).status).toBe(200)
      expect((await act("paid-out", { utr: "UTR0012345678" })).status).toBe(200)
      await balanced()
      const { invoice, notes } = await documentsOf(getContainer(), orderId)
      expect(invoice?.total_paise).toBe(total)
      expect(notes).toMatchObject([
        { reason: "returned", total_paise: total, tax_paise: invoice?.tax_paise },
      ])
      expect((await read("refunds"))[1]).toEqual(
        expect.arrayContaining([notes[0]?.number_text, "UPI", "UTR0012345678"]),
      )
    })

    it("R5: three pieces sent back in two returns: every piece once, the kept pickup fee stays taxed", async () => {
      const person = await logIn()
      const orderId = await tools.paid(person, [[shop().variantId, 3]])
      await tools.delivered(orderId)
      await sendBack(orderId, person, [
        { line: 0, quantity: 1, reason: "not_liked", outcome: "store_credit" },
      ])
      await sendBack(orderId, person, [
        { line: 0, quantity: 2, reason: "damaged", outcome: "store_credit" },
      ])
      await approveAll()
      await balanced()
      const { invoice, notes } = await documentsOf(getContainer(), orderId)
      expect(notes.map(({ lines }) => lines[0]?.quantity)).toEqual([1, 2])
      const back = notes.reduce((sum, note) => sum + note.total_paise, 0)
      const charges = invoice?.lines.filter(({ kind }) => kind !== "product") ?? []
      expect((invoice?.total_paise ?? 0) - back).toBe(
        99_00 + charges.reduce((sum, line) => sum + line.total_paise, 0),
      )
    })

    it("R6: goodwill first, then the whole order comes back", async () => {
      const person = await logIn()
      const orderId = await tools.paid(person, [[shop().variantId, 1]])
      await refund(orderId, { amount_paise: 100_00 })
      await tools.delivered(orderId)
      await sendBack(orderId, person, [
        { line: 0, quantity: 1, reason: "damaged", outcome: "refund" },
      ])
      await approveAll()
      await balanced()
      const { invoice, notes } = await documentsOf(getContainer(), orderId)
      expect(notes.map(({ reason }) => reason)).toEqual(["goodwill", "returned"])
      // As a paper the second note is worth the whole invoice, as money the ₹100 less that went back before
      expect(notes[1]).toMatchObject({
        total_paise: invoice?.total_paise,
        goodwill_before_paise: 100_00,
        reduces_gst: true,
      })
      expect(notes[1]?.lines[0]?.quantity).toBe(1)
      // Nothing of this sale is left, so none of its GST should be
      expect(notes.reduce((sum, note) => sum + note.tax_paise, 0)).toBe(invoice?.tax_paise)
    })

    it("R7 AD-10: a refund from Razorpay's dashboard is in the accountant's list of refunds too", async () => {
      const { orderId, paymentId } = await payFor(
        getContainer(),
        await cartOf([[shop().variantId, 1]]),
      )
      razorpayNow().refund(paymentId, 33_00)
      await checkRefunds(getContainer())
      await balanced()
      const { notes } = await documentsOf(getContainer(), orderId)
      expect(notes).toHaveLength(1)
      const rows = await read("refunds")
      expect(rows[1]).toEqual(expect.arrayContaining(["made_in_dashboard", notes[0]?.number_text]))
      expect(rows.map((row) => row.at(-1))).toEqual(["Amount", "33.00", "33.00"])
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          key: expect.stringMatching(/^refund:foreign:/),
          details: expect.stringContaining("counts as goodwill"),
        }),
      )
    })

    it("R8 T20: paid online, nobody took the parcel; and cash with store credit, the same", async () => {
      const container = getContainer()
      const RETURNED = ["packed", "shipped", "delivery_failed", "rto", "rto_received"] as const
      const { orderId } = await payFor(container, await cartOf([[shop().variantId, 2]], JAIPUR()))
      await moveTo(container, orderId, RETURNED)
      await refund(orderId, { type: "partial", undelivered: true })
      const person = await logIn()
      await giveCredit(container, person.id, 200_00)
      const cart = await cartOf([[shop().variantId, 1]], address(newPhone()), person)
      await inTransaction(container, (tx) => chooseCredit(tx, cart, true))
      const part = await cash(cart)
      await moveTo(container, part.orderId, RETURNED)
      await refund(part.orderId, { type: "partial", undelivered: true })
      await balanced()
      for (const [id, count] of [
        [orderId, 1],
        [part.orderId, 2],
      ] as const) {
        const { invoice, notes } = await documentsOf(container, id)
        expect(notes.map(({ reason }) => reason)).toEqual(Array(count).fill("undelivered"))
        for (const name of ["total_paise", "tax_paise", "taxable_paise"] as const) {
          expect(notes.reduce((sum, note) => sum + note[name], 0)).toBe(invoice?.[name])
        }
      }
    })

    it("R9 CO-16: above ₹2 lakh the invoice says that a PAN is there, never which one; staff see that it needs an e-way bill", async () => {
      const container = getContainer()
      const costly = await other("SJ-NS-0950", 220_000_00)
      const cart = await cartOf([[costly, 1]])
      const PAN = "ABCPE1234F"
      const given = await send(
        `POST /store/carts/${cart}/tax-identity`,
        {},
        { kind: "pan", pan: PAN },
      )
      expect([given.status, given.data.message]).toEqual([200, undefined])
      const { orderId } = await payFor(container, cart)
      const { invoice } = await documentsOf(container, orderId)
      expect(invoice).toMatchObject({ tax_identity: "pan", needs_eway_bill: true })
      expect(JSON.stringify(invoice)).not.toContain(PAN)
      // On the order, in the list, before packing and by Telegram. A cash order too, which has no invoice yet
      const alone = await payFor(container, await cartOf([[shop().variantId, 1]]))
      await saveSetting(
        container,
        "order_checks",
        { ...(await getSetting(container, "order_checks")), eway_bill_threshold_paise: 100_00 },
        "test",
      )
      const later = await cash(await cartOf([[shop().variantId, 1]]))
      const needs = async (id: string) => [
        (await send(`GET /admin/order-ops/${id}`, owner)).data.order.needs_eway_bill,
        (await send(`GET /admin/order-ops/${id}/packing`, owner)).data.packing.needs_eway_bill,
        (await send(`GET /admin/orders/${id}/tax-documents`, owner)).data.needs_eway_bill,
      ]
      expect(await needs(orderId)).toEqual([true, true, true])
      expect(await needs(later.orderId)).toEqual([true, true, true])
      // Its invoice was written before the setting changed, and what an invoice says stays
      expect(await needs(alone.orderId)).toEqual([false, false, false])
      const { data } = await send("GET /admin/order-ops?limit=20", owner)
      expect(
        new Map(
          (data.orders as { order_id: string; needs_eway_bill: boolean }[]).map((one) => [
            one.order_id,
            one.needs_eway_bill,
          ]),
        ),
      ).toEqual(
        new Map([
          [orderId, true],
          [later.orderId, true],
          [alone.orderId, false],
        ]),
      )
      const [hold] = await sql<{ id: string }>("select id from checkout_hold where order_id = ?", [
        orderId,
      ])
      await sql("update checkout_hold set announced_at = null where id = ?", [hold?.id ?? ""])
      await announceOrder(container, hold?.id ?? "")
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ key: `order:eway:${orderId}` }),
      )
    })

    it("R10: staff can't move an order to another state behind the invoice's back", async () => {
      const cart = await cartOf([[shop().variantId, 1]])
      const { orderId } = await cash(cart)
      const { phone: _phone, ...place } = JAIPUR()
      for (const [route, body] of [
        [`/admin/orders/${orderId}`, { shipping_address: place }],
        [`/admin/orders/${orderId}/complete`, {}],
        [`/admin/order-edits`, { order_id: orderId }],
      ] as const) {
        const answer = await send(`POST ${route}`, owner, body)
        expect([route, answer.status]).toEqual([route, expect.any(Number)])
        expect(answer.status).toBeGreaterThanOrEqual(400)
      }
      const [row] = await sql<{ city: string }>(
        `select a.city from "order" o join order_address a on a.id = o.shipping_address_id where o.id = ?`,
        [orderId],
      )
      expect(row?.city).toBe("New Delhi")
    })

    it("R11: billed to another state than the parcel goes to: the delivery address decides the GST", async () => {
      const container = getContainer()
      const cart = await cartOf([[shop().variantId, 1]])
      const { phone, ...place } = JAIPUR()
      const changed = await send(
        `POST /store/carts/${cart}`,
        {},
        { billing_address: { ...place, phone, first_name: "Ravi", province: "RJ" } },
      )
      expect([changed.status, changed.data.message]).toEqual([200, undefined])
      const { orderId } = await payFor(container, cart)
      const { invoice } = await documentsOf(container, orderId)
      expect(invoice).toMatchObject({
        supply: "intra_state",
        place_of_supply: "07",
        buyer: { name: "Ravi Test", city: "Jaipur", state: "Rajasthan" },
        ship_to: { city: "New Delhi", state: "Delhi" },
      })
    })

    it("R12: cancelled and paid back before its invoice could be written: the invoice comes, then its note", async () => {
      const container = getContainer()
      await sql("alter table invoice add constraint broken check (total_paise < 0)")
      const { orderId } = await payFor(container, await cartOf([[shop().variantId, 1]]))
      await cancel(orderId)
      await workOnRefunds(container)
      expect(await writeCreditNotes(container)).toBe(0)
      await sql("alter table invoice drop constraint broken")
      await balanced()
      const { invoice, notes } = await documentsOf(container, orderId)
      expect(notes).toMatchObject([{ reason: "cancelled", total_paise: invoice?.total_paise }])
    })

    it("R13: the numbers follow the dates, also when two are confirmed around midnight at the end of a month", async () => {
      const container = getContainer()
      const { orderId } = await payFor(container, await cartOf([[shop().variantId, 1]]))
      const [first = "", second = ""] = await copyOrder(container, orderId, 2)
      let now = new Date("2027-01-31T18:29:59.900Z")
      let done: () => void = () => {}
      const isDone = new Promise<void>((resolve) => (done = resolve))
      let has: () => void = () => {}
      const hasNumber = new Promise<void>((resolve) => (has = resolve))
      const one = inTransaction(container, async (tx) => {
        await issueInvoice(tx, first, () => now)
        has()
        await isDone
      })
      await hasNumber
      // Began before midnight as well, but waits for its number until February
      const two = inTransaction(container, (tx) => issueInvoice(tx, second, () => now))
      await eventually(async () => {
        const waiting = await sql(
          "select 1 from pg_locks where locktype = 'advisory' and not granted",
        )
        expect(waiting).toHaveLength(1)
      })
      now = new Date("2027-01-31T18:30:00.100Z")
      done()
      await Promise.all([one, two])
      const [january, february] = [
        await read("documents-issued", "2027-01"),
        await read("documents-issued", "2027-02"),
      ]
      expect(january[1]).toEqual(["Invoice", expect.any(String), expect.any(String), "1", "0", "0"])
      expect(february[1]).toEqual([
        "Invoice",
        expect.any(String),
        expect.any(String),
        "1",
        "0",
        "0",
      ])
      expect((january[1]?.[2] ?? "") < (february[1]?.[1] ?? "")).toBe(true)
    })

    it("R14: many orders, and everything that can happen to them in any order: all papers agree with the money", async () => {
      const container = getContainer()
      const dear = await other("SJ-NS-0951", 3_333_33)
      const cheap = await other("SJ-NS-0952", 101_01)
      await setStock(container, shop().variantId, 100)
      let seed = 20261228
      const pick = (below: number) => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
        return Math.floor((seed / 2_147_483_648) * below)
      }
      const story: string[] = []
      for (let at = 0; at < 10; at += 1) {
        const items = ([shop().variantId, dear, cheap] as const)
          .map((id): [string, number] => [id, pick(3)])
          .filter(([, quantity]) => quantity > 0)
        if (items.length === 0) items.push([cheap, 3])
        const cart = await cartOf(items, pick(2) ? JAIPUR() : address(newPhone()))
        const { orderId, paymentId } = await payFor(container, cart)
        const lines = await tools.packedLines(orderId)
        const left = new Map(lines.map(({ id, quantity }) => [id, quantity]))
        for (let step = 0; step < 1 + pick(3); step += 1) {
          const what = pick(4)
          const [line, open = 0] = [...left].find(([, count]) => count > 0) ?? []
          if (what === 0 && line && open > 0) {
            const quantity = 1 + pick(open)
            await refund(orderId, { type: "partial", pieces: [{ order_line_id: line, quantity }] })
            left.set(line, open - quantity)
          } else if (what === 1) await refund(orderId, { amount_paise: 1 + pick(40_00) })
          else if (what === 2) {
            razorpayNow().refund(paymentId, 1 + pick(20_00))
            await checkRefunds(container)
          } else {
            await cancel(orderId)
            await workOnRefunds(container)
            story.push(`${at}: cancelled`)
            break
          }
          story.push(`${at}: ${["pieces", "goodwill", "dashboard"][what] ?? "?"}`)
          await balanced()
        }
      }
      expect(story.length).toBeGreaterThan(10)
      await balanced()
    })

    it("R15 T08, RX-05: coupon, gift wrap and store credit in one order, then two returns and goodwill; and the same as a refused cash parcel", async () => {
      const container = getContainer()
      const cheap = await other("SJ-NS-0953", 777_77)
      const wrap = { ...SETTINGS.gift_wrap.parse({}), gift_wrap_price_paise: 49_50 }
      await saveSetting(container, "gift_wrap", wrap as never, "test")
      await createCoupon(
        container,
        newCouponSchema.parse({
          code: "ODD7",
          title: "Offer ODD7",
          offer: { kind: "percent", value_bp: 700 },
        }),
        "test",
      )
      const person = await logIn()
      await giveCredit(container, person.id, 500_00)
      async function fullCart(place: object) {
        const cart = await cartOf(
          [
            [shop().variantId, 1],
            [cheap, 3],
          ],
          place,
          person,
        )
        const used = await send(`POST /store/carts/${cart}/coupon`, person.headers, {
          code: "ODD7",
        })
        expect([used.status, used.data.message]).toEqual([200, undefined])
        const wrapped = await send(`POST /store/carts/${cart}/gift-wrap`, person.headers, {
          message: "For you",
        })
        expect(wrapped.status).toBe(200)
        return cart
      }
      const cart = await fullCart(JAIPUR())
      await inTransaction(container, (tx) => chooseCredit(tx, cart, true))
      const { orderId } = await payFor(container, cart)
      const first = (await documentsOf(container, orderId)).invoice
      expect(first).toMatchObject({ supply: "inter_state", store_credit_paise: 500_00 })
      const kinds = first?.lines.map(({ kind }) => kind) ?? []
      expect(new Set(kinds).size).toBeGreaterThan(1)
      expect(first?.lines.reduce((sum, line) => sum + line.total_paise, 0)).toBe(first?.total_paise)
      await tools.delivered(orderId)
      const lines = await tools.packedLines(orderId)
      const three = lines.findIndex(({ quantity }) => quantity === 3)
      await sendBack(orderId, person, [
        { line: three, quantity: 1, reason: "not_liked", outcome: "store_credit" },
      ])
      await approveAll()
      await balanced()
      await sendBack(orderId, person, [
        { line: three, quantity: 2, reason: "damaged", outcome: "refund" },
        { line: 1 - three, quantity: 1, reason: "damaged", outcome: "refund" },
      ])
      await approveAll()
      await balanced()
      const { notes } = await documentsOf(container, orderId)
      expect(notes.length).toBeGreaterThanOrEqual(2)
      expect(
        notes.flatMap((note) => note.lines).reduce((sum, { quantity }) => sum + quantity, 0),
      ).toBeGreaterThanOrEqual(4)

      const refused = await cash(await fullCart(address(newPhone())))
      // Somebody with several orders on one day: held until a person has looked
      const [held] = await sql<{ status: string }>(
        "select status from order_ops where order_id = ?",
        [refused.orderId],
      )
      if (held?.status === "on_hold") {
        const released = await send(`POST /admin/order-ops/${refused.orderId}/release`, owner, {
          reason: "Known customer",
        })
        expect([released.status, released.data.message]).toEqual([200, undefined])
      }
      await moveTo(container, refused.orderId, [
        "packed",
        "shipped",
        "delivery_failed",
        "rto",
        "rto_received",
      ])
      await balanced()
      const parcel = await documentsOf(container, refused.orderId)
      expect(parcel.notes.reduce((sum, note) => sum + note.total_paise, 0)).toBe(
        parcel.invoice?.total_paise,
      )
      expect(parcel.notes.reduce((sum, note) => sum + note.tax_paise, 0)).toBe(
        parcel.invoice?.tax_paise,
      )
    })

    it("R16: three minute jobs at once write each credit note once, without a false alarm", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 20)
      for (let at = 0; at < 4; at += 1) {
        const { orderId } = await payFor(container, await cartOf([[shop().variantId, 1]]))
        await cancel(orderId)
      }
      await workOnRefunds(container)
      alerts().mockClear()
      const all = await runConcurrently(3, () => writeCreditNotes(container))
      expect(all.rejected).toEqual([])
      expect(await sql("select 1 from credit_note")).toHaveLength(4)
      await balanced()
    })

    it("R17: an invoice that fails again and again rests, and the others don't wait for it", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 20)
      await sql("alter table invoice add constraint broken check (total_paise < 0)")
      const { orderId } = await payFor(container, await cartOf([[shop().variantId, 1]]))
      alerts().mockClear()
      for (let run = 0; run < 6; run += 1) await writeMissingInvoices(container)
      const told = () =>
        alerts().mock.calls.filter(([{ key }]) => key === `invoice:missing:${orderId}`)
      expect(told()).toHaveLength(3)
      const next = await payFor(container, await cartOf([[shop().variantId, 1]]))
      await sql("alter table invoice drop constraint broken")
      expect(await writeMissingInvoices(container)).toBe(1)
      expect((await documentsOf(container, next.orderId)).invoice).not.toBeNull()
      expect((await documentsOf(container, orderId)).invoice).toBeNull()
      // Its rest is over
      const later = Date.now() + 61 * 60_000
      const clock = jest.spyOn(Date, "now").mockReturnValue(later)
      try {
        expect(await writeMissingInvoices(container, { stopAt: later + 10_000 })).toBe(1)
      } finally {
        clock.mockRestore()
      }
    })

    it("R18: after a backup the shop goes on after the last number that a customer has", async () => {
      const container = getContainer()
      await setStock(container, shop().variantId, 20)
      const { orderId } = await payFor(container, await cartOf([[shop().variantId, 1]]))
      const [, year = ""] =
        (await documentsOf(container, orderId)).invoice?.number_text.split("/") ?? []
      const go = (last: string) => inTransaction(container, (tx) => continueNumbersAfter(tx, last))
      expect(await go(`SJ/${year}/000005`)).toBe(4)
      expect(await go(`SJ/${year}/000003`)).toBe(0)
      expect(await go(`CN/${year}/000002`)).toBe(2)
      for (const wrong of ["SJ/20-21/000005", "5", `SJ/${year}/005000`, `XX/${year}/000009`]) {
        await expect(go(wrong)).rejects.toThrow()
      }
      const next = await payFor(container, await cartOf([[shop().variantId, 1]]))
      await cancel(next.orderId)
      await workOnRefunds(container)
      await writeCreditNotes(container)
      const { invoice, notes } = await documentsOf(container, next.orderId)
      expect([invoice?.number_text, notes[0]?.number_text]).toEqual([
        `SJ/${year}/000006`,
        `CN/${year}/000003`,
      ])
      expect((await read("documents-issued"))[1]?.slice(3)).toEqual(["2", "0", "4"])
      // Nobody else can turn the counter, now as before
      for (const table of ["invoice_series", "credit_note_series"]) {
        await expect(sql(`update ${table} set last_number = 99`)).rejects.toThrow("only counts")
      }
    })

    it("R19: the evidence for a bank has the PDF that the customer has, and a new one when the storage doesn't answer", async () => {
      const container = getContainer()
      const { orderId } = await payFor(container, await cartOf([[shop().variantId, 1]]))
      const [document] = await taxDocumentsOf(sqlFrom(container), orderId)
      if (!document) throw new Error("There is no invoice")
      const logger = container.resolve("logger")
      const pdf = () => documentPdf(sqlFrom(container), document, logger)
      expect((await pdf()).subarray(0, 5).toString()).toBe("%PDF-")
      await makeDocumentFiles(container)
      const [file] = await sql<{ key: string }>(
        "select object_key as key from tax_document_file where document_id = ?",
        [document.id],
      )
      const key = file?.key ?? ""
      await documentFiles().write(key, Buffer.from("what the customer has"), "application/pdf")
      expect((await pdf()).toString()).toBe("what the customer has")
      await documentFiles().remove(key)
      expect((await pdf()).subarray(0, 5).toString()).toBe("%PDF-")
    })
  },
})
