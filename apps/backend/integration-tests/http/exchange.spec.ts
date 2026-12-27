/// <reference types="jest" />
/** The replacement for a returned piece (Task 7.4; RX-03; the owner's answers of 27 Dec 2026; docs/adr/0037). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { TEMPLATES } from "../../src/messaging/templates"
import { removeLostReplacements } from "../../src/privacy/old-carts"
import { workOnRefunds } from "../../src/refunds/due"
import { workOnReturns } from "../../src/returns/settle"
import { setStock } from "../helpers/holds"
import { razorpayNow } from "../helpers/razorpay"
import { returnTools, statusOf } from "../helpers/returns"
import { adminHeaders, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const visitors = shopVisitors(api, getContainer)
    const { send, sql, alerts, shop, logIn, pay, startPaying } = visitors
    let staff: Headers
    let results: jest.SpyInstance
    beforeEach(async () => {
      staff = (await adminHeaders(getContainer())).headers
      results = jest.spyOn(TEMPLATES.return_result.params, "safeParse")
    })
    const tools = returnTools(visitors, getContainer, () => staff)
    const { paid, delivered, ask, arrived, check, customerPhoto, packedLines } = tools

    async function other(code: string, pricePaise: number): Promise<string> {
      const wanted = sheetProduct(code, { pricePaise, mrpPaise: pricePaise })
      const [variant = ""] = await variantIds(
        getContainer(),
        await saveProduct(getContainer(), wanted),
      )
      return variant
    }
    /** Delivered, sent back and arrived in the shop, but not checked yet */
    async function sentBack(change: object) {
      const person = await logIn()
      const orderId = await paid(person)
      await delivered(orderId)
      const [line] = await packedLines(orderId)
      const piece = { order_line_id: line?.id, quantity: 1, outcome: "exchange", ...change }
      const files = [await customerPhoto(orderId, person.headers)]
      const answer = await ask(orderId, person.headers, { pieces: [piece], files })
      if (answer.status !== 201) throw new Error(answer.data.message)
      const [made] = await sql<{ id: string; value: number }>(
        "select r.id, p.value_paise as value from return_request r join return_piece p on p.return_id = r.id where r.order_id = ?",
        [orderId],
      )
      const id = made?.id as string
      await arrived(id)
      return { person, orderId, id, value: made?.value as number }
    }
    /** The credit is written, and the exchange goes on */
    const work = async () => {
      await workOnRefunds(getContainer())
      await workOnReturns(getContainer())
      await workOnReturns(getContainer())
    }
    const passed = async (orderId: string, id: string) => {
      const { status, data } = await check(orderId, id, (one) => one)
      if (status !== 200) throw new Error(data.message)
      await work()
    }
    const exchange = async () =>
      (
        await sql<{ status: string; cart: string; order: string | null; credit: number }>(
          `select status, cart_id as cart, order_id as "order", credit_paise as credit from return_exchange order by round desc`,
        )
      )[0]!
    const balance = async (headers: Headers) =>
      (await send("GET /store/customers/me/store-credit", headers)).data.store_credit
        .balance_paise as number
    const orders = async () =>
      (await sql<{ id: string }>(`select id from "order" order by display_id`)).map(({ id }) => id)
    const totals = async (cart: string, headers: Headers) =>
      (await send(`GET /store/carts/${cart}/totals?payment=online`, headers)).data.totals

    it("the same piece again for a damaged one: ordered by the shop, free, also when it costs more today", async () => {
      const { person, orderId, id, value } = await sentBack({ reason: "damaged" })
      await saveProduct(getContainer(), sheetProduct("SJ-NS-0901", { pricePaise: 190_000 }))
      const before = razorpayNow().payments.length
      await passed(orderId, id)
      const [, replacement] = await orders()
      expect(await exchange()).toMatchObject({
        status: "ordered",
        order: replacement,
        credit: value,
      })
      expect(razorpayNow().payments.length).toBe(before)
      expect(await balance(person.headers)).toBe(0)
      expect(await statusOf(getContainer(), orderId)).toBe("exchanged")
      expect(await statusOf(getContainer(), replacement as string)).toBe("paid")
      const { summary } = (await send(`GET /store/orders/${replacement}/summary`, person.headers))
        .data
      expect(summary).toMatchObject({
        grand_total_paise: value,
        shipping_paise: 0,
        store_credit_paise: value,
        to_pay_paise: 0,
      })
      const [shown] = (await send(`GET /store/orders/${orderId}/returns`, person.headers)).data
        .returns
      expect(shown).toMatchObject({ exchange: { status: "ordered", order_number: summary.number } })
      expect(results.mock.calls.map(([params]) => params)).toContainEqual(
        expect.objectContaining({ next: expect.stringContaining(summary.number), link: null }),
      )
      // Again and again: one replacement
      await work()
      expect(await orders()).toHaveLength(2)
    })

    it("a dearer piece: the customer pays the difference, in a cart that nobody can change", async () => {
      const dearer = await other("SJ-NS-0911", 240_000)
      const { person, orderId, id, value } = await sentBack({
        reason: "not_liked",
        exchange_variant_id: dearer,
      })
      await passed(orderId, id)
      const { cart, status, credit } = await exchange()
      // The nightly clean-up only takes carts that no return knows
      await sql("update cart set created_at = now() - interval '2 days'")
      const [made] = await sql<{ metadata: object }>("select metadata from cart where id = ?", [
        cart,
      ])
      expect(made?.metadata).toEqual({ exchange_id: expect.any(String) })
      expect(await removeLostReplacements(getContainer())).toBe(0)
      // ₹99 for the pickup comes off
      expect([status, credit]).toEqual(["open", value - 99_00])
      expect(await balance(person.headers)).toBe(credit)
      const [params] = results.mock.calls.at(-1) as [{ link: string; next: string }]
      expect(params.link).toContain("/pay#")
      expect(await statusOf(getContainer(), orderId)).toBe("qc_passed")

      const seen = await totals(cart, person.headers)
      expect(seen).toMatchObject({
        is_exchange: true,
        shipping_paise: 0,
        store_credit: { chosen: true, used_paise: credit },
        to_pay_paise: seen.grand_total_paise - credit,
      })
      expect(seen.to_pay_paise).toBeGreaterThan(0)
      const [line] = await sql<{ id: string }>("select id from cart_line_item where cart_id = ?", [
        cart,
      ])
      for (const [route, body] of [
        [`/line-items`, { variant_id: shop().variantId, quantity: 1 }],
        [`/line-items/${line?.id}`, { quantity: 3 }],
        [`/store-credit`, { use: false }],
        [`/coupon`, { code: "SAVE10" }],
        [``, { email: "somebody@example.com" }],
      ] as const) {
        const answer = await send(`POST /store/carts/${cart}${route}`, person.headers, body)
        expect([route, answer.status, answer.data.type]).toEqual([route, 409, "exchange"])
      }
      expect((await send(`GET /store/carts/${cart}/totals?payment=online`, {})).status).toBe(404)
      const cash = await startPaying(cart, person.headers, "cod")
      expect([cash.status, await orders()]).toEqual([expect.any(Number), [orderId]])
      expect(cash.status).toBeGreaterThanOrEqual(400)

      const done = await pay(cart, person.headers)
      expect([done.status, done.data.message]).toEqual([200, undefined])
      expect(razorpayNow().payments.at(-1)?.amount).toBe(seen.to_pay_paise)
      await work()
      expect(await exchange()).toMatchObject({ status: "ordered", order: (await orders())[1] })
      expect(await statusOf(getContainer(), orderId)).toBe("exchanged")
      expect(await balance(person.headers)).toBe(0)
    })

    it("a cheaper piece: ordered at once, and the rest stays store credit", async () => {
      const cheaper = await other("SJ-NS-0912", 60_000)
      const { person, orderId, id, value } = await sentBack({
        reason: "wrong_item",
        exchange_variant_id: cheaper,
      })
      await passed(orderId, id)
      const [, replacement] = await orders()
      const [paidWith] = await sql<{ paise: number }>(
        "select amount_paise::int as paise from money_ledger where type = 'store_credit_used'",
      )
      expect(await exchange()).toMatchObject({ status: "ordered", order: replacement })
      expect(paidWith?.paise).toBeLessThanOrEqual(600_00)
      expect(await balance(person.headers)).toBe(value - (paidWith?.paise as number))
    })

    it("not paid in time: the cart is closed, and the value stays store credit for anything", async () => {
      const dearer = await other("SJ-NS-0913", 240_000)
      const { person, orderId, id } = await sentBack({
        reason: "not_liked",
        exchange_variant_id: dearer,
      })
      await passed(orderId, id)
      const { cart, credit } = await exchange()
      // While a payment runs it isn't closed
      expect((await startPaying(cart, person.headers)).status).toBe(200)
      await sql("update return_exchange set expires_at = now() - interval '1 minute'")
      await work()
      expect(await exchange()).toMatchObject({ status: "open" })
      await sql("update checkout_hold set status = 'expired' where cart_id = ?", [cart])
      await work()
      expect(await exchange()).toMatchObject({ status: "ended" })
      expect(await statusOf(getContainer(), orderId)).toBe("store_credit")
      expect(await balance(person.headers)).toBe(credit)
      expect((await startPaying(cart, person.headers)).status).toBe(404)
      expect(results.mock.calls.at(-1)?.[0]).toMatchObject({
        result: "the time for your exchange is over",
      })
    })

    it("sold out in the meantime: the staff choose with the customer; a refused refund too", async () => {
      const { person, orderId, id, value } = await sentBack({ reason: "damaged" })
      await setStock(getContainer(), shop().variantId, 0)
      await passed(orderId, id)
      const { data } = await send(`GET /admin/return-requests/${id}`, staff)
      expect(data.return).toMatchObject({ status: "checked", problem: "sold_out", refunds: [] })
      expect(alerts()).toHaveBeenCalledWith(
        expect.objectContaining({ title: "A return needs a decision" }),
      )
      expect(await balance(person.headers)).toBe(0)
      const [piece] = data.return.pieces
      const change = (body: object) =>
        send(`POST /admin/return-requests/${id}/outcome`, staff, {
          pieces: [{ id: piece.id, ...body }],
        })
      const money = await change({ outcome: "refund" })
      expect(money.data.return).toMatchObject({ problem: null, round: 2 })
      const [refund] = await sql<{ id: string; status: string }>(
        "select id, status from refund_request",
      )
      expect(refund?.status).toBe("requested")
      // Asked for already
      expect((await change({ outcome: "store_credit" })).status).toBe(400)

      await send(`POST /admin/refund-requests/${refund?.id}/reject`, staff, {
        reason: "They want store credit",
      })
      await workOnReturns(getContainer())
      const stuck = (await send(`GET /admin/return-requests/${id}`, staff)).data.return
      expect(stuck.problem).toBe("refund_refused")
      expect((await change({ outcome: "store_credit" })).status).toBe(200)
      await work()
      expect(await balance(person.headers)).toBeGreaterThanOrEqual(value)
      expect(await statusOf(getContainer(), orderId)).toBe("store_credit")
    })
  },
})
