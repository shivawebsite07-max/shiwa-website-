/// <reference types="jest" />
/** Disputes and the evidence pack (Task 7.5; PRD §11 "Chargebacks and payment disputes"; rules 4 and 5; docs/adr/0038). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { checkDisputes, remindOfDisputes, syncDispute } from "../../src/disputes/disputes"
import { LedgerService } from "../../src/ledger/service"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { razorpayFrom } from "../../src/lib/razorpay"
import { cancelOrder } from "../../src/orders/cancel"
import { ordersOf, personOf } from "../../src/privacy/person"
import { workOnRefunds } from "../../src/refunds/due"
import { sendRefund } from "../../src/refunds/send"
import { forgetOldFiles } from "../../src/returns/files"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart } from "../helpers/holds"
import { newEmail } from "../helpers/login"
import { moveTo, payFor } from "../helpers/orders"
import { razorpayNow, type FakeDispute } from "../helpers/razorpay"
import { HIDDEN, returnTools, video } from "../helpers/returns"
import { adminHeaders, refusal } from "../helpers/shop"
import { unzip } from "../helpers/unzip"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)
const DAY = 24 * 60 * 60 * 1000

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const visitors = shopVisitors(api, getContainer)
    const { send, sql, shop, alerts, address, logIn } = visitors
    let staff: Headers
    beforeEach(async () => {
      staff = (await adminHeaders(getContainer())).headers
    })
    const { packedLines, staffPhoto, customerPhoto, cleaned, ask, arrived, check } = returnTools(
      visitors,
      getContainer,
      () => staff,
    )

    type Buyer = { email?: string; customer_id?: string }
    async function paidOrder(who: Buyer = {}, where: object = {}) {
      const buyer = { email: newEmail(), ...who }
      const to = { ...address(), ...where }
      const cart = await payableCart(getContainer(), shop(), [[shop().variantId, 1]], to, buyer)
      const { orderId, paymentId } = await payFor(getContainer(), cart)
      const [paid] = await sql<{ paise: number }>(
        "select amount_paise::int as paise from gateway_payment where payment_id = ?",
        [paymentId],
      )
      return { orderId, paymentId, paise: paid?.paise as number }
    }
    const sync = ({ id }: FakeDispute) =>
      syncDispute(getContainer(), razorpayFrom(process.env)!, id)
    const keys = (start: string): string[] =>
      alerts()
        .mock.calls.map(([{ key }]) => key as string)
        .filter((key) => key.startsWith(start))
    const balance = async (paymentId: string) =>
      (
        await sql<Record<string, number>>(
          `select captured_paise::int as captured, refund_pending_paise::int as pending, refunded_paise::int as refunded, disputed_paise::int as disputed
           from payment_balance where payment_id = ?`,
          [paymentId],
        )
      )[0]
    const booked = () =>
      sql<{ type: string; reference: string; paise: number }>(
        `select type, reference, (case direction when '+' then amount_paise else -amount_paise end)::int as paise from money_ledger
         where type like 'dispute%' order by created_at, id`,
      )
    const refunds = () =>
      sql<{ status: string; error: string | null }>(
        "select status, last_error as error from refund_request order by created_at, id",
      )
    const sent = () => razorpayNow().calls.filter((call) => call.endsWith("/refund")).length
    const byShop = { actor: { type: "user", id: "asha" }, code: "by_shop" } as const
    const due = () =>
      sql("update refund_request set next_try_at = now() where status <> 'completed'")

    it("while a bank disputes a payment, no refund of it is sent; when we win, the refund goes on", async () => {
      const container = getContainer()
      const { orderId, paymentId, paise } = await paidOrder()
      const dispute = razorpayNow().dispute(paymentId, paise)
      const said = await runConcurrently(3, () => sync(dispute))
      expect(said.fulfilled).toEqual(Array(3).fill("dispute: open"))
      expect(await balance(paymentId)).toMatchObject({ disputed: paise, refunded: 0 })
      expect(keys("dispute:")).toEqual(expect.arrayContaining([`dispute:${dispute.id}:open`]))
      const first = alerts().mock.calls.find(([{ key }]) => key === `dispute:${dispute.id}:open`)
      expect(first?.[0]).toMatchObject({
        severity: "critical",
        details: expect.stringMatching(/Goods or services not received.*Answer before .* IST/),
      })
      alerts().mockClear()
      await sync(dispute)
      expect(keys("dispute:")).toEqual([])

      // Cancelled meanwhile: the refund is asked for and waits
      expect(await cancelOrder(container, orderId, byShop)).toBeTruthy()
      await workOnRefunds(container)
      await due()
      await workOnRefunds(container)
      expect(await refunds()).toEqual([
        { status: "approved", error: "The customer's bank disputes this payment" },
      ])
      expect(sent()).toBe(0)
      // The database refuses it too, whoever asks
      const past = inTransaction(container, (tx) =>
        LedgerService.holdRefund(tx, { paymentId, amountPaise: 100 }),
      )
      expect(await refusal(past)).toContain("More than was paid")

      dispute.status = "under_review"
      await sync(dispute)
      expect(keys("dispute:")).toEqual([])
      dispute.status = "won"
      await sync(dispute)
      expect(keys("dispute:")).toEqual([`dispute:${dispute.id}:won`])
      expect(await booked()).toEqual([])
      expect(await balance(paymentId)).toMatchObject({ disputed: 0 })
      await workOnRefunds(container)
      expect(await refunds()).toMatchObject([{ status: "completed" }])
      expect(sent()).toBe(1)
      expect(await balance(paymentId)).toMatchObject({ refunded: paise })

      // Asked again after everything went back: nothing is left to set aside, and the owner hears why
      const again = razorpayNow().dispute(paymentId, paise, { phase: "pre_arbitration" })
      await sync(again)
      expect(await balance(paymentId)).toMatchObject({ disputed: 0, refunded: paise })
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          key: `dispute:${again.id}:open`,
          details: expect.stringContaining("has gone back already"),
        }),
      )
    })

    it("lost: once in the ledger, and the money can't be refunded a second time", async () => {
      const container = getContainer()
      const { orderId, paymentId, paise } = await paidOrder()
      const dispute = razorpayNow().dispute(paymentId, paise)
      await sync(dispute)
      await cancelOrder(container, orderId, byShop)
      await workOnRefunds(container)
      Object.assign(dispute, { status: "lost", amount_deducted: paise })
      await runConcurrently(3, () => sync(dispute))
      await sync(dispute)
      expect(await booked()).toEqual([
        { type: "dispute_debit", reference: dispute.id, paise: -paise },
      ])
      await workOnRefunds(container)
      expect(await refunds()).toEqual([
        { status: "failed", error: "There is not enough left of this payment" },
      ])
      expect(sent()).toBe(0)
      expect(keys("dispute:")).toContain(`dispute:${dispute.id}:lost`)
      expect(keys("refund:too-much")).toHaveLength(1)

      const order = (await send(`GET /admin/order-ops/${orderId}`, staff)).data.order
      expect(order.disputes).toMatchObject([{ status: "lost", deducted_paise: paise }])
      expect(order.money.net_paise).toBe(0)
      expect((await send("GET /admin/disputes", staff)).data.disputes).toEqual([])
      expect((await send("GET /admin/disputes?state=decided", staff)).data.disputes).toMatchObject([
        { dispute_id: dispute.id, order_id: orderId, amount_paise: paise },
      ])
      // What the bank has taken can't be asked for either
      const { id: refundId } = (await sql<{ id: string }>("select id from refund_request"))[0]!
      await send(`POST /admin/refund-requests/${refundId}/reject`, staff, { reason: "Lost" })
      const more = await send("POST /admin/refund-requests", staff, {
        key: "goodwill-1",
        order_id: orderId,
        type: "goodwill",
        amount_paise: 100,
        note: "Sorry",
      })
      expect(more.status).toBe(400)

      // Razorpay gives it back after all, and takes it once more
      dispute.amount_deducted = 0
      await sync(dispute)
      dispute.amount_deducted = paise
      await sync(dispute)
      await sync(dispute)
      expect(await booked()).toEqual([
        { type: "dispute_debit", reference: dispute.id, paise: -paise },
        { type: "dispute_reversal", reference: dispute.id, paise },
        { type: "dispute_debit", reference: `${dispute.id}:2`, paise: -paise },
      ])
      expect(await balance(paymentId)).toMatchObject({ disputed: paise })
      expect(await refusal(sql("delete from payment_dispute"))).toContain("can not be deleted")
      expect(await refusal(sql("update payment_dispute set payment_id = 'pay_x'"))).toContain(
        "can not be changed",
      )
    })

    it("taken on the first day and won: it comes back. A bank that only asks doesn't stop a refund", async () => {
      const container = getContainer()
      const one = await paidOrder()
      const early = razorpayNow().dispute(one.paymentId, 100_00, { amount_deducted: 100_00 })
      await sync(early)
      expect(await balance(one.paymentId)).toMatchObject({ disputed: 100_00 })
      early.status = "won"
      await sync(early)
      expect((await booked()).map(({ type, paise }) => [type, paise])).toEqual([
        ["dispute_debit", -100_00],
        ["dispute_reversal", 100_00],
      ])
      expect(await balance(one.paymentId)).toMatchObject({ disputed: 0 })

      const two = await paidOrder()
      const asked = razorpayNow().dispute(two.paymentId, two.paise, { phase: "fraud" })
      await sync(asked)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({
          key: `dispute:${asked.id}:open`,
          details: expect.stringContaining("only asks so far"),
        }),
      )
      await cancelOrder(container, two.orderId, byShop)
      expect(await sendRefund(container)).toBe(true)
      expect(await refunds()).toMatchObject([{ status: "completed" }])
      asked.status = "closed"
      await sync(asked)
      expect(await balance(two.paymentId)).toMatchObject({ disputed: 0, refunded: two.paise })
    })

    it("a message that never came is made up for at night, and the owner is reminded before the last day", async () => {
      const container = getContainer()
      const me = await logIn()
      const { orderId, paymentId, paise } = await paidOrder({ email: me.email, customer_id: me.id })
      await moveTo(container, orderId, ["packed", "shipped", "out_for_delivery", "delivered"])
      const dispute = razorpayNow().dispute(paymentId, paise)
      const foreign = razorpayNow().dispute("pay_FakeForeign1", 500)
      const dollars = razorpayNow().dispute(paymentId, 500, { currency: "USD" })
      expect(await checkDisputes(container)).toMatchObject({ checked: 3, fixed: 3 })
      expect(await checkDisputes(container)).toEqual({ checked: 3, fixed: 0, mismatches: 0 })
      // Only our own payment, in rupees, is set aside
      expect(await balance(paymentId)).toMatchObject({ disputed: paise })
      expect(keys("dispute:")).toHaveLength(3)
      expect((await send("GET /admin/disputes", staff)).data.disputes).toHaveLength(3)

      const now = Date.now()
      expect(await remindOfDisputes(container, new Date(now + 5 * DAY))).toBe(0)
      alerts().mockClear()
      expect(await remindOfDisputes(container, new Date(now + 8 * DAY))).toBe(3)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining("Please answer the bank") }),
      )
      expect(await remindOfDisputes(container, new Date(now + 11 * DAY))).toBe(3)
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining("is over") }),
      )

      // The address and the photos are needed until the bank has decided
      const open = async () => {
        const who = await personOf(container, me.id)
        return who && (await ordersOf(container, who)).map((order) => order.open)
      }
      expect(await open()).toEqual([true])
      for (const one of [dispute, foreign, dollars]) one.status = "won"
      await checkDisputes(container)
      expect(await open()).toEqual([false])
      expect(await remindOfDisputes(container, new Date(now + 11 * DAY))).toBe(0)
    })

    it("a return for store credit is checked during a dispute, and the credit waits for the bank", async () => {
      const container = getContainer()
      const me = await logIn()
      const { orderId, paymentId, paise } = await paidOrder({ email: me.email, customer_id: me.id })
      await moveTo(container, orderId, ["packed", "shipped", "out_for_delivery", "delivered"])
      const [line] = await packedLines(orderId)
      const wish = {
        order_line_id: line?.id,
        quantity: 1,
        reason: "not_liked",
        outcome: "store_credit",
      }
      expect((await ask(orderId, me.headers, { pieces: [wish], files: [] })).status).toBe(201)
      const [asked] = await sql<{ id: string }>("select id from return_request")
      const returnId = asked?.id as string
      await arrived(returnId)
      const dispute = razorpayNow().dispute(paymentId, paise)
      await sync(dispute)
      // What was seen at the check is written down, whatever the bank says
      expect((await check(orderId, returnId, (one) => one)).status).toBe(200)
      expect(await refunds()).toMatchObject([{ status: "requested" }])
      const [{ id: refundId } = { id: "" }] = await sql<{ id: string }>(
        "select id from refund_request",
      )
      const approve = () => send(`POST /admin/refund-requests/${refundId}/approve`, staff, {})
      const no = await approve()
      expect([no.status, no.data.message]).toEqual([
        400,
        expect.stringContaining("wait until the bank has decided"),
      ])
      expect(await sql("select 1 from money_ledger where type = 'store_credit_issued'")).toEqual([])
      dispute.status = "won"
      await sync(dispute)
      expect((await approve()).status).toBe(200)
      expect(await refunds()).toMatchObject([{ status: "completed" }])
    })

    it("the evidence pack: the whole story of the order, with the photos of the parcel", async () => {
      const container = getContainer()
      const me = await logIn()
      const buyer = { email: me.email, customer_id: me.id }
      const { orderId, paymentId, paise } = await paidOrder(buyer, { first_name: "Asha & <b>" })
      const [line] = await packedLines(orderId)
      const files = [
        await staffPhoto(orderId, "packing"),
        await staffPhoto(orderId, "packing"),
        await staffPhoto(orderId, "packing", { type: "video/mp4", bytes: video() }),
      ]
      const packed = await send(`POST /admin/order-ops/${orderId}/packing`, staff, {
        pieces: [{ order_line_id: line?.id, tag_number: "SJ 104233", weight_dg: 253 }],
        files,
      })
      expect(packed.status).toBe(200)
      await moveTo(container, orderId, ["packed", "shipped", "out_for_delivery", "delivered"])
      const wish = { order_line_id: line?.id, quantity: 1, reason: "damaged", outcome: "refund" }
      const proof = [await customerPhoto(orderId, me.headers)]
      expect((await ask(orderId, me.headers, { pieces: [wish], files: proof })).status).toBe(201)
      await cleaned()
      const dispute = razorpayNow().dispute(paymentId, paise)
      await sync(dispute)

      const url = `/admin/order-ops/${orderId}/evidence`
      const answer = await api.get(url, { headers: staff, responseType: "arraybuffer" })
      expect(answer.headers["content-type"]).toBe("application/zip")
      expect(answer.headers["cache-control"]).toBe("no-store")
      const name = /filename="(evidence-[\w-]+\.zip)"/.exec(answer.headers["content-disposition"])
      expect(name).toBeTruthy()
      const inside = await unzip(Buffer.from(answer.data))
      const invoice = [...inside.keys()].find((file) => file.startsWith("invoice/")) ?? ""
      expect(invoice).toMatch(/^invoice\/Shiva-Jewel-SJ-\d\d-\d\d-000001\.pdf$/)
      expect(inside.get(invoice)?.subarray(0, 5).toString()).toBe("%PDF-")
      expect([...inside.keys()].sort()).toEqual([
        invoice,
        "order.html",
        "parcel/photo-1.jpg",
        "parcel/photo-2.jpg",
        "parcel/video-1.mp4",
        "return-by-customer/photo-1.jpg",
      ])
      expect(inside.get("parcel/photo-1.jpg")?.toString("latin1")).not.toContain(HIDDEN)
      expect(inside.get("parcel/video-1.mp4")).toEqual(video())
      const page = String(inside.get("order.html"))
      for (const text of [
        dispute.id,
        paymentId,
        "<td>Invoice</td>",
        "SJ104233",
        "25.3 g",
        "Asha &#38; &#60;b&#62;",
        String(address().postal_code),
        "Out for delivery",
        "WhatsApp",
        // What was taken off can't be read as something that was added
        "<td>-₹50</td>",
        "damaged → refund",
        'src="parcel/photo-2.jpg"',
      ]) {
        expect(page).toContain(text)
      }
      expect(page).not.toContain("<b>")
      expect(page).not.toContain("<script")

      // A photo that is gone doesn't spoil the rest
      await sql("update proof_file set id = 'proof_gone' where id = ?", [files[0] as string])
      const later = await api.get(url, { headers: staff, responseType: "arraybuffer" })
      const rest = await unzip(Buffer.from(later.data))
      expect(String(rest.get("missing.txt"))).toContain("parcel/photo")
      expect(rest.size).toBe(6)

      // Kept as long as the bank hasn't decided
      await sql("alter table order_ops disable trigger all")
      await sql("alter table return_request disable trigger all")
      await sql("update order_ops set updated_at = now() - interval '7 months', status = 'closed'")
      await sql(
        `update return_request set updated_at = now() - interval '7 months', status = 'rejected', decided_by = 'asha', decided_at = now(),
           refuse_reason = 'Worn'`,
      )
      await sql("alter table order_ops enable trigger all")
      await sql("alter table return_request enable trigger all")
      expect(await forgetOldFiles(sqlFrom(container))).toBe(0)
      dispute.status = "won"
      await sync(dispute)
      expect(await forgetOldFiles(sqlFrom(container))).toBe(4)

      expect((await send("GET /admin/order-ops/order_unknown/evidence", staff)).status).toBe(404)
      expect((await send(`GET ${url}`, me.headers)).status).toBe(401)
      expect((await send(`GET ${url}`)).status).toBe(401)
    })
  },
})
